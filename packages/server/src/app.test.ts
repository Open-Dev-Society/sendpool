import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { type AppDeps, createApp } from "./app.ts";
import { openD1 } from "./d1.ts";
import { type Db, statements } from "./db.ts";
import { PRICING, SCHEMA } from "./schema.ts";
import { seedMockProviders } from "./seed.ts";
import { openSqlite } from "./sqlite.ts";
import { Store } from "./store.ts";

const API_KEY = "test-key-123";
const SECRET = "test-secret-value";

describe("sendpool http", () => {
  let store: Store;
  let calls: { url: string; body: string; signature: string | null }[];

  beforeEach(async () => {
    store = new Store(openSqlite(":memory:"), SECRET);
    await store.migrate();
    await seedMockProviders(store);
    calls = [];
  });

  it("keeps the D1 migrations in sync with the runtime schema", () => {
    const file = (name: string) =>
      readFileSync(resolve("packages/server/migrations", name), "utf8").trim();
    expect(file("0001_init.sql")).toBe(SCHEMA.trim());
    expect(file("0002_pricing.sql")).toBe(PRICING.trim());
  });

  it("upgrades a version-1 database that has data, even if interrupted", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sendpool-"));
    const steps = statements(PRICING).length;
    try {
      // Stop before each statement in turn, then start again.
      for (let stopAt = 0; stopAt <= steps; stopAt++) {
        const path = join(dir, `${stopAt}.sqlite`);
        const old = new DatabaseSync(path);
        old.exec(SCHEMA);
        old.exec(`
          INSERT INTO schema_migrations VALUES (1, '2026-11-01');
          INSERT INTO providers (id, kind, name, secrets_enc, priority, cost_per_thousand, created_at, updated_at)
            VALUES ('old', 'mock', 'Old', 'x', 1, 0.35, '2026-11-01', '2026-11-01'),
                   ('zero', 'mock', 'Zero', 'x', 2, 0, '2026-11-01', '2026-11-01');
          INSERT INTO quota_counters VALUES ('old', 'month:2026-12', 7);
          INSERT INTO sends (id, status, provider_id, from_addr, to_json, cc_json, subject, created_at, updated_at)
            VALUES ('em_old', 'sent', 'old', 'a@b.c', '["\\"X, Y\\" <x@b.c>","y@b.c"]', '["z@b.c"]', 'Hi', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z');`);
        old.close();

        const db = openSqlite(path);
        let ran = 0;
        const flaky: Db = {
          ...db,
          async exec(sql) {
            if (sql !== PRICING) return db.exec(sql);
            for (const statement of statements(sql)) {
              if (ran++ === stopAt) throw new Error("connection lost");
              await db.exec(statement);
            }
          },
        };
        if (stopAt < steps)
          await expect(new Store(flaky, SECRET).migrate()).rejects.toThrow();
        const upgraded = new Store(db, SECRET);
        await upgraded.migrate();
        const added = await upgraded.createProvider({
          kind: "mock",
          name: "New",
        });
        expect(added.costPerThousand).toBeNull();
        // A second start, and wrangler applying the file afterwards.
        await upgraded.migrate();
        await db.exec(PRICING);

        const now = new Date("2026-12-22T12:00:00.000Z");
        expect(await upgraded.listProviders(now)).toMatchObject([
          {
            id: "old",
            costPerThousand: 0.35,
            includedMonthly: null,
            monthlyUsed: 7,
          },
          { id: "zero", costPerThousand: 0 },
          { id: "new", costPerThousand: null },
        ]);
        expect(
          await upgraded.savings(new Date("2026-12-01T00:00:00.000Z"), now),
        ).toMatchObject({
          emails: 3,
          unpricedEmails: 3,
          spent: 0,
          baseline: 0,
        });
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("migrates D1 one statement at a time", async () => {
    const database = new DatabaseSync(":memory:");
    const d1 = openD1({
      prepare: (sql) => ({
        bind: (...values) => {
          const query = database.prepare(sql);
          const params = values as never[];
          return {
            first: async <T>() => (query.get(...params) as T) ?? null,
            all: async <T>() => ({ results: query.all(...params) as T[] }),
            run: async () => query.run(...params),
          };
        },
      }),
    });
    const onD1 = new Store(d1, SECRET);
    await onD1.migrate();
    await seedMockProviders(onD1);
    expect(await onD1.listProviders()).toHaveLength(2);
    expect(await onD1.countSuppressions()).toBe(0);
  });

  it("requires the API key and reports health", async () => {
    const app = testApp();
    const health = await app.request("/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });
    const denied = await app.request("/emails", { method: "POST", body: "{}" });
    expect(denied.status).toBe(401);
  });

  it("fails over from the rate-limited mock to the backup and replays the idempotency key", async () => {
    const app = testApp();
    const first = await send(
      app,
      { to: ["person@example.com"] },
      { "idempotency-key": "demo-1" },
    );
    expect(first.status).toBe(200);
    const body = (await first.json()) as {
      id: string;
      provider: string;
      attempts: { provider: string; status: string }[];
    };
    expect(body.provider).toBe("mock-backup");
    expect(body.attempts.map((attempt) => attempt.provider)).toEqual([
      "mock-primary",
      "mock-backup",
    ]);
    expect(body.attempts[0]?.status).toBe("failed");
    expect(body.attempts[1]?.status).toBe("sent");

    const replay = await send(
      app,
      { to: ["person@example.com"] },
      { "idempotency-key": "demo-1" },
    );
    const again = (await replay.json()) as { id: string };
    expect(again.id).toBe(body.id);
    const overview = await authed(app, "/v1/overview");
    const providers = (await overview.json()) as {
      providers: { id: string; dailyUsed: number }[];
    };
    expect(
      providers.providers.find((provider) => provider.id === "mock-backup")
        ?.dailyUsed,
    ).toBe(1);
  });

  it("honours a preferred provider, a quota ceiling, and a suppression", async () => {
    const app = testApp();
    const direct = await send(
      app,
      { to: ["bounce@example.com"] },
      { "x-sendpool-provider": "mock-backup" },
    );
    expect(direct.status).toBe(200);
    const detail = await authed(
      app,
      `/emails/${((await direct.clone().json()) as { id: string }).id}`,
    );
    const events = (await detail.json()) as { events: { type: string }[] };
    expect(events.events.map((event) => event.type)).toContain("bounced");

    const blocked = await send(
      app,
      { to: ["bounce@example.com"] },
      { "x-sendpool-provider": "mock-backup" },
    );
    expect(blocked.status).toBe(422);

    await authed(app, "/v1/providers/mock-backup", {
      method: "PATCH",
      body: JSON.stringify({
        dailyLimit: 0,
        kind: "mock",
        name: "Mock backup",
      }),
    });
    const capped = await send(app, { to: ["other@example.com"] });
    expect(capped.status).toBe(503);
  });

  it("stores provider keys encrypted and fans out a normalised bounce", async () => {
    const app = testApp();
    const created = await authed(app, "/v1/providers", {
      method: "POST",
      body: JSON.stringify({
        id: "postmark-main",
        kind: "postmark",
        name: "Postmark",
        secrets: { apiKey: "super-secret-value" },
      }),
    });
    expect(created.status).toBe(201);
    const updated = await authed(app, "/v1/providers/postmark-main", {
      method: "PATCH",
      body: JSON.stringify({ priority: 5 }),
    });
    for (const response of [created, updated])
      expect(await response.text()).not.toContain("super-secret-value");
    const tooBig = await authed(app, "/v1/providers/postmark-main", {
      method: "PATCH",
      body: JSON.stringify({ monthlyLimit: 1e20 }),
    });
    expect(tooBig.status).toBe(422);
    const listed = await authed(app, "/v1/providers");
    expect(JSON.stringify(await listed.json())).not.toContain(
      "super-secret-value",
    );

    const hook = await authed(app, "/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({ url: "https://example.com/hooks/sendpool" }),
    });
    expect(hook.status).toBe(201);
    const inbound = await app.request("/hooks/providers/postmark-main", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        RecordType: "Bounce",
        Type: "HardBounce",
        MessageID: "pm_1",
        Email: "gone@example.com",
        Description: "unknown user",
      }),
    });
    expect(inbound.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://example.com/hooks/sendpool");
    expect(calls[0]?.signature).toMatch(/^t=\d+,v1=[0-9a-f]+$/);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({
      type: "email.bounced",
      data: { to: "gone@example.com" },
    });

    const suppressed = await send(
      app,
      { to: ["gone@example.com"] },
      { "x-sendpool-provider": "mock-backup" },
    );
    expect(suppressed.status).toBe(422);
  });

  it("replays a sent idempotency key after the recipient is suppressed", async () => {
    const app = testApp();
    const headers = {
      "idempotency-key": "bounced-1",
      "x-sendpool-provider": "mock-backup",
    };
    const first = await send(app, { to: ["bounce@example.com"] }, headers);
    expect(first.status).toBe(200);
    const replay = await send(app, { to: ["bounce@example.com"] }, headers);
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as { id: string }).id).toBe(
      ((await first.json()) as { id: string }).id,
    );
  });

  it("holds a ceiling under simultaneous sends and gives quota back on failure", async () => {
    let fail = false;
    const app = createApp({
      store,
      apiKey: API_KEY,
      fetch: async () => {
        await new Promise((done) => setTimeout(done, 5));
        return fail
          ? new Response("{}", { status: 422 })
          : Response.json({ id: `re_${Math.random()}` });
      },
    });
    await authed(app, "/v1/providers", {
      method: "POST",
      body: JSON.stringify({
        id: "resend-main",
        kind: "resend",
        name: "Resend",
        secrets: { apiKey: "re_test" },
        dailyLimit: 10,
        monthlyLimit: 3,
      }),
    });
    const only = { "x-sendpool-provider": "resend-main" };
    const usage = () => store.getProvider("resend-main");

    fail = true;
    expect((await send(app, {}, only)).status).toBe(422);
    expect(await usage()).toMatchObject({ dailyUsed: 0, monthlyUsed: 0 });

    fail = false;
    const results = await Promise.all(
      Array.from({ length: 8 }, () => send(app, {}, only)),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    const refused = results.find((r) => r.status === 503);
    expect(await refused?.json()).toMatchObject({
      attempts: [],
      skipped: [{ id: "resend-main", reason: "monthly ceiling reached" }],
    });
    expect(await usage()).toMatchObject({
      dailyUsed: 3,
      monthlyUsed: 3,
      cooldownUntil: null,
      lastError: null,
    });
  });

  it("reports daily totals per provider", async () => {
    const app = testApp();
    await send(app, { to: ["bounce@example.com"] });
    const stats = await authed(app, "/v1/stats?days=7");
    const { data } = (await stats.json()) as { data: { provider: string }[] };
    const today = new Date().toISOString().slice(0, 10);
    const zero = { date: today, sent: 0, failed: 0, delivered: 0, bounced: 0 };
    expect(data).toHaveLength(2);
    expect(data).toContainEqual({
      ...zero,
      provider: "mock-primary",
      failed: 1,
    });
    expect(data).toContainEqual({
      ...zero,
      provider: "mock-backup",
      sent: 1,
      bounced: 1,
    });
  });

  it("counts a rescued and then bounced email once, and lists it as bounced", async () => {
    const app = testApp();
    const events = async (id: string, types: string[]) => {
      const provider = "mock-backup";
      for (const type of types)
        await store.addEvent({
          sendId: id,
          type,
          providerId: provider,
          providerMessageId: null,
          email: null,
          reason: null,
          now: new Date(),
        });
    };
    const idOf = async (to: string) =>
      ((await (await send(app, { to: [to] })).json()) as { id: string }).id;
    const plain = await idOf("a@example.com");
    const delivered = await idOf("b@example.com");
    await events(delivered, ["opened", "delivered"]);
    const bounced = await idOf("c@example.com");
    await events(bounced, ["bounced", "delivered"]);

    const list = (await (await authed(app, "/emails")).json()) as {
      data: { id: string; status: string; last_event: string | null }[];
    };
    const eventOf = (id: string) =>
      list.data.find((item) => item.id === id)?.last_event;
    expect([plain, delivered, bounced].map(eventOf)).toEqual([
      null,
      "opened",
      "bounced",
    ]);
    const one = await authed(app, `/emails/${bounced}`);
    expect(await one.json()).toMatchObject({
      status: "sent",
      last_event: "bounced",
    });

    // The first mock turned the first email away, so the second one rescued it.
    const days = async () =>
      (
        (await (await authed(app, "/v1/stats?days=7")).json()) as {
          days: unknown[];
        }
      ).days;
    const day = { sent: 3, delivered: 1, failed: 0 };
    expect(await days()).toMatchObject([{ ...day, rescued: 1, bounced: 1 }]);
    await events(plain, ["bounced"]);
    expect(await days()).toMatchObject([{ ...day, rescued: 0, bounced: 2 }]);
  });

  it("freezes the price of each send and reports savings", async () => {
    let now = new Date("2026-11-30T10:00:00.000Z");
    store = new Store(openSqlite(":memory:"), SECRET);
    await store.migrate();
    const app = createApp({ store, apiKey: API_KEY, now: () => now });
    const savings = async (days: number) =>
      (await authed(app, `/v1/savings?days=${days}`)).json();
    const add = async (body: Record<string, unknown>) => {
      const created = await authed(app, "/v1/providers", {
        method: "POST",
        body: JSON.stringify({ kind: "mock", name: "Mock", ...body }),
      });
      expect(created.status).toBe(201);
      return created.json();
    };
    const patch = async (id: string, body: Record<string, unknown>) =>
      (
        await authed(app, `/v1/providers/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        })
      ).json();
    const via = async (provider: string, count: number) => {
      const to = Array.from({ length: count }, (_, i) => `p${i}@example.com`);
      const sent = await send(app, { to }, { "x-sendpool-provider": provider });
      expect(sent.status).toBe(200);
      const { id } = (await sent.json()) as { id: string };
      return async () =>
        (
          (await (await authed(app, `/emails/${id}`)).json()) as {
            cost: unknown;
          }
        ).cost;
    };
    const none = { emails: 0, freeEmails: 0, unpricedEmails: 0, spent: 0 };
    expect(await savings(30)).toEqual({
      currency: "USD",
      ...none,
      baseline: null,
      baselineProvider: null,
      saved: null,
    });

    expect(
      await add({
        id: "main",
        priority: 1,
        costPerThousand: 1,
        includedMonthly: 4,
      }),
    ).toMatchObject({ costPerThousand: 1, includedMonthly: 4 });
    await add({ id: "cheap", priority: 2, costPerThousand: 0.1 });
    expect(await add({ id: "unknown", priority: 3 })).toMatchObject({
      costPerThousand: null,
      includedMonthly: null,
    });
    const bad = await authed(app, "/v1/providers/main", {
      method: "PATCH",
      body: JSON.stringify({ includedMonthly: 1.5 }),
    });
    expect(bad.status).toBe(422);

    // November: 3 free, then 2 that straddle the 4 included. December starts again.
    const free = await via("main", 3);
    const partly = await via("main", 2);
    now = new Date("2026-12-01T10:00:00.000Z");
    const cheap = await via("cheap", 10);
    const unknown = await via("unknown", 2);
    expect(await free()).toBe(0);
    expect(await partly()).toBe(0.001);
    expect(await cheap()).toBe(0.001);
    expect(await unknown()).toBeNull();
    const report = {
      currency: "USD",
      emails: 17,
      freeEmails: 4,
      unpricedEmails: 2,
      spent: 0.002,
      // November 5 - 4 included, December 10 - 4 included, at $1 per 1,000.
      baseline: 0.007,
      baselineProvider: "main",
      saved: 0.005,
    };
    expect(await savings(30)).toEqual(report);

    // A price edit moves the baseline, never what was already spent.
    expect(await patch("cheap", { costPerThousand: 50 })).toMatchObject({
      costPerThousand: 50,
      includedMonthly: null,
    });
    expect(await savings(30)).toEqual(report);
    expect(await cheap()).toBe(0.001);
    await patch("main", { costPerThousand: 0.1 });
    expect(await savings(30)).toMatchObject({
      spent: 0.002,
      baseline: 0.0007,
      saved: -0.0013,
    });
    expect(await patch("main", { costPerThousand: null })).toMatchObject({
      costPerThousand: null,
      includedMonthly: 4,
    });
    expect(await savings(30)).toMatchObject({
      spent: 0.002,
      baseline: null,
      baselineProvider: "main",
      saved: null,
    });

    // A window that opens mid-month knows the included volume was already used.
    await patch("main", { costPerThousand: 1 });
    now = new Date("2026-12-02T10:00:00.000Z");
    await via("cheap", 1);
    expect(await savings(1)).toMatchObject({
      emails: 1,
      spent: 0.05,
      baseline: 0.001,
      saved: -0.049,
    });
  });

  it("prices simultaneous sends past the included volume only once each", async () => {
    await store.createProvider({
      id: "edge",
      kind: "mock",
      name: "Edge",
      costPerThousand: 1,
      includedMonthly: 3,
    });
    const app = testApp();
    const only = { "x-sendpool-provider": "edge" };
    await Promise.all(Array.from({ length: 8 }, () => send(app, {}, only)));
    const report = await authed(app, "/v1/savings");
    expect(await report.json()).toMatchObject({
      emails: 8,
      freeEmails: 3,
      spent: 0.005,
    });
  });

  it("refuses SMTP settings that cannot work, on create and on edit", async () => {
    const app = testApp();
    const call = async (method: string, path: string, body: unknown) => {
      const response = await app.request(path, {
        method,
        headers: {
          authorization: `Bearer ${API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as { message?: string };
      return [response.status, json.message] as const;
    };
    const secrets = { apiKey: "ada", apiSecret: "good" };
    const config = { host: "mail.example.com", port: "587" };
    const base = { id: "relay", kind: "smtp", name: "Relay", secrets, config };
    for (const [change, message] of [
      [{ secrets: {} }, /username/],
      [{ secrets: { apiKey: "ada" } }, /password/],
      [{ secrets: { apiKey: "ada", apiSecret: "  " } }, /password/],
      [{ config: {} }, /host/],
      [{ config: { host: "https://mail.example.com" } }, /host/],
      [{ config: { ...config, port: "99999" } }, /port/],
      [{ config: { ...config, security: "none" } }, /security/],
      [{ config: { service: "nope" } }, /Unknown SMTP service/],
      [{ config: { service: "mailcow" } }, /mailcow needs a host/],
    ] as const) {
      const [status, text] = await call("POST", "/v1/providers", {
        ...base,
        ...change,
      });
      expect(status).toBe(422);
      expect(text).toMatch(message);
    }
    expect(await store.getProvider("relay")).toBeUndefined();
    expect((await call("POST", "/v1/providers", base))[0]).toBe(201);

    const patch = (body: unknown) => call("PATCH", "/v1/providers/relay", body);
    expect((await patch({ config: { port: "0" } }))[1]).toMatch(/port/);
    expect((await patch({ config: { host: "" } }))[1]).toMatch(/host/);
    expect((await patch({ config: { port: "465" } }))[0]).toBe(200);
    expect(
      (await patch({ config: { host: "", port: "", service: "gmail" } }))[0],
    ).toBe(200);
    expect(await store.getProvider("relay")).toMatchObject({
      secrets,
      config: { service: "gmail" },
    });

    // One saved before this check existed can still be switched off.
    await store.createProvider({ id: "old", kind: "smtp", name: "Old" });
    const old = (body: unknown) => call("PATCH", "/v1/providers/old", body);
    expect((await old({ enabled: false, config: {} }))[0]).toBe(200);
    expect((await old({ config }))[1]).toMatch(/username/);
  });

  it("checks a key without saving it or repeating what the service said", async () => {
    let answer = () => new Response("{}");
    const app = createApp({
      store,
      apiKey: API_KEY,
      fetch: async () => answer(),
    });
    const check = async (body: unknown) => {
      const response = await authed(app, "/v1/providers/check", {
        method: "POST",
        body: JSON.stringify(body),
      });
      return [response.status, await response.json()] as const;
    };
    const before = await store.listProviders();
    const body = { kind: "resend", secrets: { apiKey: "re_secret" } };

    answer = () =>
      Response.json({ data: [{ name: "example.com", status: "verified" }] });
    const ok = [200, { status: "ok", domains: ["example.com"] }];
    expect(await check(body)).toEqual(ok);

    answer = () =>
      Response.json({ data: [] }, { headers: { "x-resend-daily-quota": "0" } });
    expect(await check(body)).toEqual([
      200,
      { status: "ok", domains: [], plan: { free: true } },
    ]);

    answer = () =>
      Response.json(
        { message: "API key is invalid re_secret" },
        { status: 400 },
      );
    expect(await check(body)).toEqual([
      422,
      {
        statusCode: 422,
        name: "validation_error",
        message: "Resend says this API key is wrong.",
      },
    ]);

    const unknown = [200, { status: "unknown", domains: [] }];
    answer = () => new Response("restricted", { status: 401 });
    expect(await check(body)).toEqual(unknown);
    answer = () => {
      throw new Error("offline");
    };
    expect(await check(body)).toEqual(unknown);
    expect(await check({ kind: "mock" })).toEqual(unknown);
    expect(await store.listProviders()).toEqual(before);

    // The same rules as saving.
    expect((await check({ kind: "resend" }))[0]).toBe(422);
    expect((await check({ kind: "nope" }))[0]).toBe(422);
    expect((await check(null))[0]).toBe(422);
    const smtp = { apiKey: "ada", apiSecret: "good" };
    expect(
      await check({ kind: "smtp", secrets: smtp, config: { host: "a b" } }),
    ).toMatchObject([422, { message: expect.stringMatching(/host/) }]);

    // A saved service, with its stored key.
    await store.createProvider({ ...body, id: "mine", name: "Mine" });
    answer = () => Response.json({ data: [] });
    expect(await check({ id: "mine" })).toEqual([
      200,
      { status: "ok", domains: [] },
    ]);
    expect((await check({ id: "gone" }))[0]).toBe(404);
    const anonymous = await app.request("/v1/providers/check", {
      method: "POST",
      body: "{}",
    });
    expect(anonymous.status).toBe(401);
  });

  it("adds a domain, a sender and the webhook at the service, only when asked", async () => {
    let answers: Record<string, [number, unknown]> = {};
    const asked: { call: string; body: unknown }[] = [];
    const deps: AppDeps = {
      store,
      apiKey: API_KEY,
      publicUrl: "https://pool.example.net/",
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const call = `${init?.method} ${url.pathname}`;
        asked.push({ call, body: init?.body && JSON.parse(String(init.body)) });
        const [status, body] = answers[call] ?? [500, {}];
        return new Response(status === 204 ? null : JSON.stringify(body), {
          status,
        });
      },
    };
    const app = createApp(deps);
    const call = async (path: string, body?: unknown, on = app) => {
      const response = await authed(on, `/v1/providers/${path}`, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
      });
      return [response.status, await response.json()] as const;
    };
    const saved = { secrets: { apiKey: "key-1234" } };
    await store.createProvider({
      ...saved,
      id: "re",
      kind: "resend",
      name: "R",
    });
    await store.createProvider({
      ...saved,
      id: "bv",
      kind: "brevo",
      name: "B",
    });
    await store.createProvider({ ...saved, id: "sm", kind: "smtp", name: "S" });
    expect(asked).toEqual([]);

    const domain = {
      id: "d1",
      name: "example.com",
      status: "pending",
      records: [
        {
          record: "SPF",
          name: "send",
          type: "MX",
          value: "feedback-smtp.us-east-1.amazonses.com",
          priority: 10,
          status: "pending",
        },
      ],
    };
    const shown = {
      name: "example.com",
      verified: false,
      records: [
        {
          type: "MX",
          name: "send.example.com",
          value: "feedback-smtp.us-east-1.amazonses.com",
          priority: 10,
          ok: false,
        },
      ],
    };
    answers = {
      "GET /domains": [200, { data: [domain] }],
      "GET /domains/d1": [200, domain],
      "POST /domains/d1/verify": [200, { id: "d1" }],
    };
    expect(await call("re/domains")).toEqual([
      200,
      { supported: true, senders: false, addresses: [], data: [shown] },
    ]);
    const one = [200, { supported: true, domain: shown }];
    expect(await call("re/domains", { name: "Example.com" })).toEqual(one);
    expect(await call("re/domains/example.com/verify", {})).toEqual(one);
    expect(await call("re/domains/other.com/verify", {})).toMatchObject([
      404,
      { name: "not_found" },
    ]);
    expect(await call("re/senders", { email: "a@example.com" })).toEqual([
      200,
      { supported: false },
    ]);

    // Refused before anything leaves Sendpool.
    asked.length = 0;
    for (const name of ["../user", "gmail.com", "yahoo.co.in", "", 5])
      expect((await call("re/domains", { name }))[0]).toBe(422);
    expect((await call("bv/senders", { email: "nobody" }))[0]).toBe(422);
    expect(
      (await call("bv/senders/a@example.com/confirm", { code: "abc" }))[0],
    ).toBe(422);
    for (const publicUrl of [undefined, "http://localhost:8787"])
      expect(
        await call("re/webhook", {}, createApp({ ...deps, publicUrl })),
      ).toMatchObject([
        422,
        { message: expect.stringContaining("SENDPOOL_PUBLIC_URL") },
      ]);
    for (const path of ["sm/domains", "sm/webhook"])
      expect(await call(path, path.endsWith("k") ? {} : undefined)).toEqual([
        200,
        { supported: false },
      ]);
    expect((await call("gone/domains"))[0]).toBe(404);
    expect(asked).toEqual([]);

    answers = {
      "GET /domains": [
        401,
        { message: "This API key is restricted to only send emails." },
      ],
    };
    expect(await call("re/domains")).toEqual([
      422,
      {
        statusCode: 422,
        name: "no_permission",
        message:
          "This Resend key can only send. Use a full access key to do this here.",
      },
    ]);
    const brevoSays = async (answer: [number, unknown]) => {
      answers = {
        "GET /v3/senders/domains": [200, { domains: [] }],
        "GET /v3/senders": answer,
      };
      return (await call("bv/domains"))[1];
    };
    expect(
      await brevoSays([
        200,
        {
          senders: [
            { id: 1, email: "new@example.com", active: false },
            { id: 2, email: "me@example.com", active: true },
          ],
        },
      ]),
    ).toMatchObject({ senders: true, addresses: ["me@example.com"], data: [] });
    // Not knowing is not the same as having none.
    expect(await brevoSays([500, {}])).toMatchObject({ addresses: null });
    answers = {
      "GET /v3/senders/domains": [401, { message: "Key not found" }],
    };
    expect(await call("bv/domains")).toMatchObject([
      422,
      { name: "wrong_key", message: "Brevo says this API key is wrong." },
    ]);

    // An address of any mailbox service is fine: its owner only has to read the mail.
    const senders = [{ id: 3, email: "ada@gmail.com", active: false }];
    answers = {
      "GET /v3/senders": [200, { senders }],
      "PUT /v3/senders/3/validate": [204, null],
    };
    const sender = { email: "ada@gmail.com", verified: false, confirm: "code" };
    expect(await call("bv/senders", { email: "Ada@gmail.com" })).toEqual([
      200,
      { supported: true, sender },
    ]);
    expect(
      await call("bv/senders/ada%40gmail.com/confirm", { code: "123456" }),
    ).toEqual([
      200,
      { supported: true, sender: { ...sender, verified: true } },
    ]);

    answers = {
      "GET /webhooks": [200, { data: [] }],
      "POST /webhooks": [201, { id: "w1", signing_secret: "whsec_c2VjcmV0" }],
    };
    asked.length = 0;
    const url = "https://pool.example.net/hooks/providers/re";
    expect(await call("re/webhook", {})).toEqual([
      200,
      { supported: true, url, existing: false },
    ]);
    expect(asked[1]?.body).toMatchObject({ endpoint: url });
    const after = await store.getProvider("re");
    expect(after?.name).toBe("R");
    expect(after?.secrets).toMatchObject({
      apiKey: "key-1234",
      webhookSecret: "whsec_c2VjcmV0",
    });
    expect(JSON.stringify(await store.listProviders())).not.toContain("whsec_");
    // From now on an unsigned event is turned away.
    const forged = await app.request("/hooks/providers/re", {
      method: "POST",
      body: "{}",
    });
    expect(forged.status).toBe(401);
    expect(forged.headers.get("www-authenticate")).toMatch(/^Basic /);
    expect((await app.request("/v1/providers/re/domains")).status).toBe(401);

    // Elastic Email reports with a GET that carries the secret in its address.
    await store.createProvider({
      secrets: { apiKey: "k", webhookSecret: "tok" },
      id: "el",
      kind: "elasticemail",
      name: "E",
    });
    const hook = "/hooks/providers/el?status=Unsubscribed&to=a@example.com";
    expect((await app.request(hook)).status).toBe(401);
    const taken = await app.request(`${hook}&token=tok`);
    expect(await taken.json()).toEqual({ received: 1 });
  });

  it("never calls the global fetch as a method, which Workers refuse", async () => {
    const real = globalThis.fetch;
    let self: unknown = "not called";
    globalThis.fetch = async function (this: unknown) {
      self = this;
      return Response.json({ data: [] });
    } as typeof fetch;
    try {
      await authed(
        createApp({ store, apiKey: API_KEY }),
        "/v1/providers/check",
        {
          method: "POST",
          body: JSON.stringify({ kind: "resend", secrets: { apiKey: "re_x" } }),
        },
      );
    } finally {
      globalThis.fetch = real;
    }
    expect(self).toBeUndefined();
  });

  it("sends a batch as independent messages", async () => {
    const app = testApp();
    const response = await authed(app, "/emails/batch", {
      method: "POST",
      headers: { "x-sendpool-provider": "mock-backup" },
      body: JSON.stringify([
        {
          from: "app@example.com",
          to: ["a@example.com"],
          subject: "A",
          text: "A",
        },
        {
          from: "app@example.com",
          to: ["b@example.com"],
          subject: "B",
          text: "B",
        },
      ]),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string }[] };
    expect(body.data).toHaveLength(2);
    expect(body.data[0]?.id).not.toBe(body.data[1]?.id);
  });

  function testApp() {
    const deps: AppDeps = {
      store,
      apiKey: API_KEY,
      fetch: async (input, init) => {
        calls.push({
          url: String(input),
          body: typeof init?.body === "string" ? init.body : "",
          signature: new Headers(init?.headers).get("x-sendpool-signature"),
        });
        return new Response("ok", { status: 204 });
      },
    };
    return createApp(deps);
  }
});

function authed(
  app: ReturnType<typeof createApp>,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${API_KEY}`);
  if (init.body && !headers.has("content-type"))
    headers.set("content-type", "application/json");
  return Promise.resolve(app.request(path, { ...init, headers }));
}

function send(
  app: ReturnType<typeof createApp>,
  overrides: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  return authed(app, "/emails", {
    method: "POST",
    headers: extraHeaders,
    body: JSON.stringify({
      from: "Demo <demo@example.com>",
      to: ["person@example.com"],
      subject: "Hello",
      text: "Hello from Sendpool",
      ...overrides,
    }),
  });
}
