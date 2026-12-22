import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { type AppDeps, createApp } from "./app.ts";
import { openD1 } from "./d1.ts";
import { SCHEMA } from "./schema.ts";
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

  it("keeps the D1 migration in sync with the runtime schema", () => {
    const file = readFileSync(
      resolve("packages/server/migrations/0001_init.sql"),
      "utf8",
    ).trim();
    expect(file).toBe(SCHEMA.trim());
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
