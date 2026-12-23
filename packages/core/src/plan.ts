import { marginalPrice } from "./price.ts";
import type {
  ProviderSnapshot,
  RoutePlan,
  RoutePlanInput,
  Strategy,
} from "./types.ts";

function headroom(provider: ProviderSnapshot): number {
  const daily =
    provider.dailyLimit == null
      ? Number.POSITIVE_INFINITY
      : provider.dailyLimit - provider.dailyUsed;
  const monthly =
    provider.monthlyLimit == null
      ? Number.POSITIVE_INFINITY
      : provider.monthlyLimit - provider.monthlyUsed;
  return Math.min(daily, monthly);
}

function blockReason(
  provider: ProviderSnapshot,
  recipientCount: number,
  now: Date,
): string | undefined {
  if (!provider.enabled) return "disabled";
  if (
    provider.cooldownUntil &&
    new Date(provider.cooldownUntil).getTime() > now.getTime()
  ) {
    return "cooling down after a provider error";
  }
  if (
    provider.dailyLimit != null &&
    provider.dailyUsed + recipientCount > provider.dailyLimit
  ) {
    return "daily ceiling reached";
  }
  if (
    provider.monthlyLimit != null &&
    provider.monthlyUsed + recipientCount > provider.monthlyLimit
  ) {
    return "monthly ceiling reached";
  }
  return undefined;
}

function byPriority(a: ProviderSnapshot, b: ProviderSnapshot): number {
  return a.priority - b.priority || a.id.localeCompare(b.id);
}

/** Share of today's allowance already used. Without one, nothing resets tonight, so it ranks last. */
function dailyShare(provider: ProviderSnapshot): number {
  return provider.dailyLimit ? provider.dailyUsed / provider.dailyLimit : 1;
}

function sortPool(
  strategy: Strategy,
  pool: ProviderSnapshot[],
  recipientCount: number,
): ProviderSnapshot[] {
  const next = [...pool];
  if (strategy === "quota") {
    next.sort((a, b) => headroom(b) - headroom(a) || byPriority(a, b));
  } else if (strategy === "cost") {
    const price = (provider: ProviderSnapshot) =>
      marginalPrice(provider, recipientCount).micros ??
      Number.POSITIVE_INFINITY;
    next.sort((a, b) => {
      const [left, right] = [price(a), price(b)];
      if (left !== right) return left < right ? -1 : 1;
      const daily = left === 0 ? dailyShare(a) - dailyShare(b) : 0;
      return daily || byPriority(a, b);
    });
  } else {
    next.sort(byPriority);
  }
  return next;
}

/**
 * Choose the order to try. Quota, health, and explicit preference are applied
 * here. Failover *after* an HTTP error happens in executeRoute.
 */
export function planRoute(input: RoutePlanInput): RoutePlan {
  const skipped: RoutePlan["skipped"] = [];
  const eligible: ProviderSnapshot[] = [];
  const explicit = unique(
    [input.preferred, ...(input.fallbacks ?? [])].filter((id): id is string =>
      Boolean(id),
    ),
  );
  // Resting makes room for another provider. When only one is asked for there is no other,
  // and it is how someone tests a key they just fixed.
  const only = explicit.length === 1 ? explicit[0] : undefined;
  for (const provider of input.providers) {
    const reason = blockReason(
      provider.id === only ? { ...provider, cooldownUntil: null } : provider,
      input.recipientCount,
      input.now,
    );
    if (reason) skipped.push({ id: provider.id, reason });
    else eligible.push(provider);
  }

  if (explicit.length > 0) {
    const order: string[] = [];
    for (const id of explicit) {
      if (!input.providers.some((provider) => provider.id === id)) {
        skipped.push({ id, reason: "unknown provider" });
        continue;
      }
      if (eligible.some((provider) => provider.id === id)) order.push(id);
    }
    return { order, skipped };
  }

  // A mock accepts email and delivers none. Next to a real provider, even a full or
  // resting one, it would report lost email as sent, so it only runs when asked for by id.
  if (input.providers.some(({ kind, enabled }) => enabled && kind !== "mock")) {
    for (let i = eligible.length - 1; i >= 0; i--) {
      if (eligible[i]?.kind !== "mock") continue;
      skipped.push({
        id: eligible[i]?.id ?? "",
        reason: "test provider, real ones are connected",
      });
      eligible.splice(i, 1);
    }
  }

  if (input.strategy === "round-robin") {
    const ordered = sortPool("failover", eligible, input.recipientCount);
    if (ordered.length === 0)
      return { order: [], skipped, nextCursor: input.roundRobinCursor ?? 0 };
    const start = (input.roundRobinCursor ?? 0) % ordered.length;
    const rotated = [...ordered.slice(start), ...ordered.slice(0, start)];
    return {
      order: rotated.map((provider) => provider.id),
      skipped,
      nextCursor: (input.roundRobinCursor ?? 0) + 1,
    };
  }

  return {
    order: sortPool(input.strategy, eligible, input.recipientCount).map(
      (provider) => provider.id,
    ),
    skipped,
  };
}

function unique(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
