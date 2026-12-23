import { describe, expect, it } from "vitest";
import { planRoute } from "./plan.ts";
import { marginalPrice } from "./price.ts";
import type { ProviderSnapshot } from "./types.ts";

const now = new Date("2026-11-16T12:00:00.000Z");

function provider(
  overrides: Partial<ProviderSnapshot> & Pick<ProviderSnapshot, "id">,
): ProviderSnapshot {
  return {
    kind: "mock",
    enabled: true,
    priority: 100,
    costPerThousand: 0,
    includedMonthly: null,
    dailyLimit: null,
    dailyUsed: 0,
    monthlyLimit: null,
    monthlyUsed: 0,
    cooldownUntil: null,
    ...overrides,
  };
}

describe("planRoute", () => {
  it("orders failover by priority", () => {
    const plan = planRoute({
      strategy: "failover",
      providers: [
        provider({ id: "b", priority: 20 }),
        provider({ id: "a", priority: 10 }),
      ],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual(["a", "b"]);
  });

  it("skips disabled, cooling, and exhausted providers", () => {
    const plan = planRoute({
      strategy: "failover",
      providers: [
        provider({ id: "off", enabled: false, priority: 1 }),
        provider({
          id: "hot",
          priority: 2,
          cooldownUntil: "2026-11-16T13:00:00.000Z",
        }),
        provider({ id: "day", priority: 3, dailyLimit: 1, dailyUsed: 1 }),
        provider({ id: "month", priority: 4, monthlyLimit: 2, monthlyUsed: 2 }),
        provider({ id: "ok", priority: 5 }),
      ],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual(["ok"]);
    expect(plan.skipped.map((skip) => skip.id)).toEqual([
      "off",
      "hot",
      "day",
      "month",
    ]);
  });

  it("never lets a mock take email meant for real providers", () => {
    const mock = provider({ id: "mock", priority: 1 });
    const real = provider({ id: "real", kind: "resend", dailyLimit: 1 });
    const order = (
      providers: ProviderSnapshot[],
      extra: Partial<Parameters<typeof planRoute>[0]> = {},
    ) =>
      planRoute({
        strategy: "failover",
        providers,
        recipientCount: 1,
        now,
        ...extra,
      }).order;
    for (const strategy of [
      "failover",
      "cost",
      "quota",
      "round-robin",
    ] as const)
      expect(order([mock, real], { strategy })).toEqual(["real"]);
    // Not even when the real one is full: a failed send is better than a lost one.
    expect(order([mock, { ...real, dailyUsed: 1 }])).toEqual([]);
    // Asked for by name, or alone, it still works for trying things out.
    expect(order([mock, real], { preferred: "mock" })).toEqual(["mock"]);
    expect(order([mock])).toEqual(["mock"]);
    expect(order([mock, { ...real, enabled: false }])).toEqual(["mock"]);
  });

  it("does not start a send that would cross a ceiling", () => {
    const plan = planRoute({
      strategy: "failover",
      providers: [provider({ id: "tight", dailyLimit: 2, dailyUsed: 1 })],
      recipientCount: 2,
      now,
    });
    expect(plan.order).toEqual([]);
  });

  it("prefers the provider with the most remaining quota", () => {
    const plan = planRoute({
      strategy: "quota",
      providers: [
        provider({
          id: "small",
          priority: 1,
          monthlyLimit: 100,
          monthlyUsed: 90,
        }),
        provider({
          id: "large",
          priority: 5,
          monthlyLimit: 1000,
          monthlyUsed: 10,
        }),
      ],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual(["large", "small"]);
  });

  it("prefers the cheaper provider and breaks ties with priority", () => {
    const plan = planRoute({
      strategy: "cost",
      providers: [
        provider({ id: "pricey", costPerThousand: 1.2, priority: 1 }),
        provider({ id: "second", costPerThousand: 0.1, priority: 20 }),
        provider({ id: "first", costPerThousand: 0.1, priority: 10 }),
      ],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual(["first", "second", "pricey"]);
  });

  const costOrder = (recipientCount: number, providers: ProviderSnapshot[]) =>
    planRoute({ strategy: "cost", providers, recipientCount, now }).order;

  it("uses included volume first and puts an unknown price last", () => {
    const included = { costPerThousand: 9, includedMonthly: 100 };
    const providers = [
      provider({ id: "unknown", costPerThousand: null, priority: 1 }),
      provider({ id: "cheap", costPerThousand: 0.1, priority: 2 }),
      provider({ id: "included", ...included, monthlyUsed: 99, priority: 3 }),
    ];
    expect(costOrder(1, providers)).toEqual(["included", "cheap", "unknown"]);
    // One more recipient and only half of it is free, which is dearer than cheap.
    expect(costOrder(2, providers)).toEqual(["cheap", "included", "unknown"]);
    // An unknown price is still free inside its included volume.
    const free = provider({
      id: "free",
      costPerThousand: null,
      includedMonthly: 5,
    });
    expect(costOrder(1, [...providers.slice(0, 2), free])[0]).toBe("free");
  });

  it("prices only the part of a message past the included volume", () => {
    const plan = { costPerThousand: 1, includedMonthly: 100, monthlyUsed: 98 };
    expect(marginalPrice(plan, 2)).toEqual({ micros: 0, free: 2 });
    expect(marginalPrice(plan, 5)).toEqual({ micros: 3000, free: 2 });
    expect(marginalPrice({ ...plan, monthlyUsed: 500 }, 5)).toEqual({
      micros: 5000,
      free: 0,
    });
    expect(marginalPrice({ ...plan, costPerThousand: null }, 5)).toEqual({
      micros: null,
      free: 0,
    });
    const straddles = provider({ id: "straddles", ...plan });
    const flat = (costPerThousand: number) =>
      provider({ id: "flat", costPerThousand, priority: 1 });
    expect(costOrder(5, [flat(0.7), straddles])[0]).toBe("straddles");
    expect(costOrder(5, [flat(0.5), straddles])[0]).toBe("flat");
  });

  it("among free providers prefers the least used daily allowance, then priority", () => {
    expect(
      costOrder(1, [
        provider({ id: "no-daily", priority: 1 }),
        provider({ id: "half", priority: 2, dailyLimit: 100, dailyUsed: 50 }),
        provider({ id: "third", priority: 4, dailyLimit: 300, dailyUsed: 100 }),
        provider({
          id: "also-third",
          priority: 3,
          dailyLimit: 3,
          dailyUsed: 1,
        }),
      ]),
    ).toEqual(["also-third", "third", "half", "no-daily"]);
  });

  it("rotates round-robin and advances the cursor", () => {
    const providers = [
      provider({ id: "a", priority: 1 }),
      provider({ id: "b", priority: 2 }),
      provider({ id: "c", priority: 3 }),
    ];
    const first = planRoute({
      strategy: "round-robin",
      providers,
      recipientCount: 1,
      now,
      roundRobinCursor: 0,
    });
    const second = planRoute({
      strategy: "round-robin",
      providers,
      recipientCount: 1,
      now,
      roundRobinCursor: first.nextCursor,
    });
    expect(first.order).toEqual(["a", "b", "c"]);
    expect(second.order).toEqual(["b", "c", "a"]);
    expect(second.nextCursor).toBe(2);
  });

  it("uses an explicit provider and fallbacks and ignores the rest of the pool", () => {
    const plan = planRoute({
      strategy: "cost",
      preferred: "preferred",
      fallbacks: ["backup"],
      providers: [
        provider({ id: "cheap", costPerThousand: 0, priority: 1 }),
        provider({
          id: "preferred",
          costPerThousand: 9,
          dailyLimit: 1,
          dailyUsed: 1,
        }),
        provider({ id: "backup", costPerThousand: 9 }),
      ],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual(["backup"]);
    expect(plan.skipped.some((skip) => skip.id === "preferred")).toBe(true);
    expect(plan.order).not.toContain("cheap");
  });

  it("tries a resting provider when it is the only one asked for", () => {
    const resting = provider({
      id: "fixed",
      cooldownUntil: new Date(now.getTime() + 60_000).toISOString(),
    });
    const plan = (preferred?: string, fallbacks?: string[]) =>
      planRoute({
        strategy: "failover",
        preferred,
        fallbacks,
        providers: [resting, provider({ id: "backup" })],
        recipientCount: 1,
        now,
      }).order;
    expect(plan("fixed")).toEqual(["fixed"]);
    expect(plan("fixed", ["backup"])).toEqual(["backup"]);
    expect(plan()).toEqual(["backup"]);
  });

  it("reports an unknown preferred provider", () => {
    const plan = planRoute({
      strategy: "failover",
      preferred: "missing",
      providers: [provider({ id: "a" })],
      recipientCount: 1,
      now,
    });
    expect(plan.order).toEqual([]);
    expect(plan.skipped).toEqual([
      { id: "missing", reason: "unknown provider" },
    ]);
  });
});
