import {
  type ProviderCallContext,
  ProviderSendError,
  type SendOptions,
  type Strategy,
  isStrategy,
  newId,
  normalizeBatch,
  normalizeEmail,
  timingSafeEqualString,
} from "@opendevsociety/sendpool-core";
import {
  catalog,
  catalogEntry,
  getAdapter,
  smtpTarget,
} from "@opendevsociety/sendpool-providers";
import {
  type ServiceSetup,
  SetupError,
  getSetup,
  isMailboxDomain,
  parseDomain,
  parseEmail,
} from "@opendevsociety/sendpool-providers/setup";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { type Runtime, deliver, ingestEvents, sendBody } from "./send.ts";
import { type ProviderDraft, type Store, mostTelling } from "./store.ts";
import { VERSION } from "./version.ts";

type Variables = { requestId: string };

export type AppDeps = {
  store: Store;
  apiKey: string;
  fetch?: typeof fetch;
  now?: () => Date;
  corsOrigin?: string;
  publicUrl?: string;
  serveDashboard?: (urlPath: string) => Promise<Response | null>;
};

const STRATEGIES: { id: Strategy; summary: string }[] = [
  {
    id: "failover",
    summary:
      "Try providers in priority order. Lower priority numbers go first. Skip anyone at a ceiling or cooling down.",
  },
  {
    id: "quota",
    summary:
      "Prefer the provider with the most room under the ceiling you set.",
  },
  {
    id: "cost",
    summary:
      "Prefer whoever sends this message for the least: included volume first, then the cost per thousand you entered. Unknown prices go last.",
  },
  {
    id: "round-robin",
    summary:
      "Rotate the starting provider across sends. Later providers are still fallbacks.",
  },
];

export function createApp(deps: AppDeps): Hono<{ Variables: Variables }> {
  const app = new Hono<{ Variables: Variables }>();
  const runtime = (): Runtime => ({
    store: deps.store,
    // Wrapped because Workers refuse a fetch that is called as another object's method.
    fetch: deps.fetch ?? ((...args) => fetch(...args)),
    now: deps.now ?? (() => new Date()),
  });

  app.use("*", cors({ origin: deps.corsOrigin ?? "*" }));
  app.use("*", async (c, next) => {
    const requestId = c.req.header("x-request-id") || newId("req");
    c.set("requestId", requestId);
    await next();
    c.header("x-request-id", requestId);
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "no-referrer");
  });

  app.get("/health", async (c) => {
    try {
      await deps.store.ping();
      return c.json({ ok: true, version: VERSION });
    } catch {
      return c.json(
        { ok: false, version: VERSION, error: "database unavailable" },
        503,
      );
    }
  });

  app.use("/emails", (c, next) => authenticate(c, next, deps.apiKey));
  app.use("/emails/*", (c, next) => authenticate(c, next, deps.apiKey));
  app.use("/v1/*", (c, next) => authenticate(c, next, deps.apiKey));

  app.post("/emails/batch", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const batch = normalizeBatch(body.value);
    if (!batch.ok) return error(c, 422, "validation_error", batch.message);
    const header = readRoutingHeaders(c);
    if (!header.ok) return error(c, 422, "validation_error", header.message);
    const key = idempotencyKey(c);
    const data: Record<string, unknown>[] = [];
    let failures = 0;
    for (let index = 0; index < batch.messages.length; index++) {
      const message = batch.messages[index];
      if (!message) continue;
      const outcome = await deliver(runtime(), {
        email: message.email,
        options: mergeOptions(message.options, header.options),
        idempotencyKey: key ? `${key}:${index}` : null,
        requestId: c.get("requestId"),
      });
      if (outcome.status === 200) data.push(outcome.body);
      else {
        failures += 1;
        data.push({ error: outcome.body });
      }
    }
    const status = failures === 0 ? 200 : 207;
    return c.json({ data }, status);
  });

  app.post("/emails", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const normalized = normalizeEmail(body.value);
    if (!normalized.ok)
      return error(c, 422, "validation_error", normalized.message);
    const header = readRoutingHeaders(c);
    if (!header.ok) return error(c, 422, "validation_error", header.message);
    const outcome = await deliver(runtime(), {
      email: normalized.email,
      options: mergeOptions(normalized.options, header.options),
      idempotencyKey: idempotencyKey(c),
      requestId: c.get("requestId"),
    });
    return c.json(outcome.body, outcome.status);
  });

  app.get("/emails", async (c) => {
    const limit = clampLimit(c.req.query("limit"), 25);
    const sends = await deps.store.listSends(limit);
    return c.json({ data: sends.map(listed) });
  });

  app.get("/emails/:id", async (c) => {
    const send = await deps.store.getSend(c.req.param("id"));
    if (!send) return error(c, 404, "not_found", "Email not found.");
    const [events, cost] = await Promise.all([
      deps.store.listEvents(send.id),
      deps.store.costOf(send.id),
    ]);
    const last_event = mostTelling(events.map((event) => event.type));
    return c.json({ ...sendBody(send), last_event, events, cost });
  });

  app.get("/v1/meta", (c) => {
    return c.json({
      version: VERSION,
      publicUrl: deps.publicUrl ?? null,
      strategies: STRATEGIES,
      providers: catalog,
      webhookPath: "/hooks/providers/:id",
    });
  });

  app.get("/v1/overview", async (c) => {
    const [providers, sends, suppressionCount, routes, webhooks] =
      await Promise.all([
        deps.store.listProviders(runtime().now()),
        deps.store.listSends(8),
        deps.store.countSuppressions(),
        deps.store.listRoutes(),
        deps.store.listWebhooks(),
      ]);
    return c.json({
      providers,
      sends: sends.map(listed),
      suppressionCount,
      routes,
      webhooks: webhooks.map(maskWebhook),
      version: VERSION,
    });
  });

  app.get("/v1/stats", async (c) => {
    const since = sinceDays(c.req.query("days"), runtime().now());
    const [data, days] = await Promise.all([
      deps.store.stats(since),
      deps.store.days(since),
    ]);
    return c.json({ data, days });
  });

  app.get("/v1/savings", async (c) => {
    const now = runtime().now();
    const since = sinceDays(c.req.query("days"), now);
    return c.json(await deps.store.savings(since, now));
  });

  app.get("/v1/providers", async (c) =>
    c.json({ data: await deps.store.listProviders(runtime().now()) }),
  );

  app.post("/v1/providers", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const parsed = parseProvider(body.value, false);
    if (!parsed.ok) return error(c, 422, "validation_error", parsed.message);
    const problem = smtpProblem(parsed.draft);
    if (problem) return error(c, 422, "validation_error", problem);
    if (parsed.draft.id && (await deps.store.getProvider(parsed.draft.id))) {
      return error(
        c,
        409,
        "conflict",
        "A provider with that id already exists.",
      );
    }
    try {
      const created = await deps.store.createProvider(
        parsed.draft,
        runtime().now(),
      );
      return c.json(created, 201);
    } catch (err) {
      if (unique(err))
        return error(
          c,
          409,
          "conflict",
          "A provider with that id already exists.",
        );
      throw err;
    }
  });

  // Reads from the service at most, saves nothing, and never repeats what the service said:
  // an error page or a relay's reply can hold anything.
  app.post("/v1/providers/check", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    let target: Pick<ProviderDraft, "kind" | "secrets" | "config">;
    const savedId = onlyId(body.value);
    if (savedId) {
      const saved = await deps.store.getProvider(savedId);
      if (!saved) return error(c, 404, "not_found", "Provider not found.");
      target = saved;
    } else {
      // Someone checking a key may not have named the service yet.
      const parsed = parseProvider(
        { ...(body.value as object), name: "check" },
        false,
      );
      if (!parsed.ok) return error(c, 422, "validation_error", parsed.message);
      target = parsed.draft;
    }
    const problem = smtpProblem(target);
    if (problem) return error(c, 422, "validation_error", problem);
    const { kind, secrets = {}, config = {} } = target;
    const unknown = { status: "unknown", domains: [] };
    const adapter = getAdapter(kind);
    if (!adapter.check) return c.json(unknown);
    try {
      const { domains = [], plan } = await adapter.check({
        providerId: savedId ?? kind,
        secrets: { ...secrets, apiKey: secrets.apiKey ?? "" },
        config,
        fetch: runtime().fetch,
        now: runtime().now(),
      });
      return c.json({ status: "ok", domains: [...new Set(domains)], plan });
    } catch (err) {
      if (err instanceof ProviderSendError && err.kind === "auth")
        return error(c, 422, "validation_error", rejection(kind, config));
      return c.json(unknown);
    }
  });

  app.patch("/v1/providers/:id", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const current = await deps.store.getProvider(c.req.param("id"));
    if (!current) return error(c, 404, "not_found", "Provider not found.");
    const parsed = parseProvider(
      { ...(body.value as object), kind: current.kind },
      true,
    );
    if (!parsed.ok) return error(c, 422, "validation_error", parsed.message);
    const problem = smtpProblem(parsed.draft, current);
    if (problem) return error(c, 422, "validation_error", problem);
    const updated = await deps.store.updateProvider(
      current.id,
      { ...parsed.draft, id: current.id },
      runtime().now(),
    );
    return c.json(updated);
  });

  app.delete("/v1/providers/:id", async (c) => {
    const removed = await deps.store.deleteProvider(c.req.param("id"));
    if (!removed) return error(c, 404, "not_found", "Provider not found.");
    return c.json({ deleted: true });
  });

  // These act on the user's account at the service, so nothing else in Sendpool calls them.
  const atService = async (
    c: Parameters<typeof error>[0],
    id: string,
    run: (
      setup: ServiceSetup,
      ctx: ProviderCallContext,
    ) => Promise<object> | undefined,
  ): Promise<Response> => {
    const provider = await deps.store.getProvider(id);
    if (!provider) return error(c, 404, "not_found", "Provider not found.");
    try {
      const done = await run(getSetup(provider.kind), {
        providerId: provider.id,
        secrets: provider.secrets,
        config: provider.config,
        fetch: runtime().fetch,
        now: runtime().now(),
      });
      return c.json(
        done ? { supported: true, ...done } : { supported: false },
        200,
      );
    } catch (err) {
      if (!(err instanceof SetupError)) throw err;
      const status =
        err.reason === "unavailable"
          ? 503
          : err.reason === "not_found"
            ? 404
            : 422;
      return error(
        c,
        status,
        err.reason,
        err.reason === "wrong_key"
          ? rejection(provider.kind, provider.config)
          : err.message,
      );
    }
  };
  const field = async (
    c: { req: { json(): Promise<unknown> } },
    name: string,
  ): Promise<unknown> => {
    const body = await readJson(c);
    return body.ok && body.value && typeof body.value === "object"
      ? (body.value as Record<string, unknown>)[name]
      : undefined;
  };
  const NOT_A_DOMAIN = "Enter a domain name, such as example.com.";
  const NOT_AN_ADDRESS = "Enter one email address, such as you@example.com.";

  app.get("/v1/providers/:id/domains", (c) =>
    atService(
      c,
      c.req.param("id"),
      (setup, ctx) =>
        setup.domains &&
        Promise.all([
          setup.domains(ctx),
          // Null means the service didn't say, which is not the same as none.
          setup.senders?.(ctx).catch(() => null) ?? [],
        ]).then(([data, addresses]) => ({
          senders: Boolean(setup.addSender),
          addresses,
          data,
        })),
    ),
  );

  app.post("/v1/providers/:id/domains", async (c) => {
    const name = parseDomain(await field(c, "name"));
    if (!name) return error(c, 422, "validation_error", NOT_A_DOMAIN);
    if (isMailboxDomain(name))
      return error(
        c,
        422,
        "validation_error",
        `Only ${name} itself can add DNS records there. Use a domain you own.`,
      );
    return atService(c, c.req.param("id"), (setup, ctx) =>
      setup.addDomain?.(ctx, name).then((domain) => ({ domain })),
    );
  });

  app.post("/v1/providers/:id/domains/:name/verify", (c) => {
    const name = parseDomain(c.req.param("name"));
    if (!name) return error(c, 422, "validation_error", NOT_A_DOMAIN);
    return atService(c, c.req.param("id"), (setup, ctx) =>
      setup.verifyDomain?.(ctx, name).then((domain) => ({ domain })),
    );
  });

  app.post("/v1/providers/:id/senders", async (c) => {
    const email = parseEmail(await field(c, "email"));
    if (!email) return error(c, 422, "validation_error", NOT_AN_ADDRESS);
    return atService(c, c.req.param("id"), (setup, ctx) =>
      setup.addSender?.(ctx, email).then((sender) => ({ sender })),
    );
  });

  app.post("/v1/providers/:id/senders/:email/confirm", async (c) => {
    const email = parseEmail(c.req.param("email"));
    if (!email) return error(c, 422, "validation_error", NOT_AN_ADDRESS);
    const code = String((await field(c, "code")) ?? "").trim();
    if (!/^\d{4,10}$/.test(code))
      return error(c, 422, "validation_error", "Enter the code in that email.");
    return atService(c, c.req.param("id"), (setup, ctx) =>
      setup.confirmSender?.(ctx, email, code).then((sender) => ({ sender })),
    );
  });

  app.post("/v1/providers/:id/webhook", (c) => {
    const id = c.req.param("id");
    return atService(c, id, (setup, ctx) => {
      if (!setup.addWebhook) return undefined;
      const base = deps.publicUrl?.trim().replace(/\/+$/, "");
      if (!base || !URL.canParse(base) || !base.startsWith("https://"))
        throw new SetupError(
          "refused",
          base
            ? "Services only report to an https address. Set SENDPOOL_PUBLIC_URL to Sendpool's own https address."
            : "Set SENDPOOL_PUBLIC_URL to Sendpool's own https address, so services know where to report.",
        );
      const url = `${base}/hooks/providers/${encodeURIComponent(id)}`;
      return setup.addWebhook(ctx, url).then(async (made) => {
        const { secret, config, existing, problem } = made;
        if (secret || config)
          await deps.store.updateProvider(
            id,
            {
              id,
              kind: "",
              name: "",
              secrets: { webhookSecret: secret },
              config,
            },
            runtime().now(),
          );
        return { url, existing, ...(problem ? { problem } : {}) };
      });
    });
  });

  app.get("/v1/routes", async (c) =>
    c.json({ data: await deps.store.listRoutes() }),
  );

  app.post("/v1/routes", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const parsed = parseRoute(body.value);
    if (!parsed.ok) return error(c, 422, "validation_error", parsed.message);
    return c.json(
      await deps.store.createRoute(parsed.route, runtime().now()),
      201,
    );
  });

  app.patch("/v1/routes/:id", async (c) => {
    const body = await readJson(c);
    if (!body.ok)
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const parsed = parseRoute(body.value);
    if (!parsed.ok) return error(c, 422, "validation_error", parsed.message);
    const updated = await deps.store.updateRoute(
      c.req.param("id"),
      parsed.route,
      runtime().now(),
    );
    if (!updated) return error(c, 404, "not_found", "Route not found.");
    return c.json(updated);
  });

  app.delete("/v1/routes/:id", async (c) => {
    const removed = await deps.store.deleteRoute(c.req.param("id"));
    if (!removed) return error(c, 404, "not_found", "Route not found.");
    return c.json({ deleted: true });
  });

  app.get("/v1/suppressions", async (c) =>
    c.json({
      data: await deps.store.listSuppressions(
        clampLimit(c.req.query("limit"), 200),
      ),
    }),
  );

  app.post("/v1/suppressions", async (c) => {
    const body = await readJson(c);
    if (!body.ok || !body.value || typeof body.value !== "object")
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const record = body.value as Record<string, unknown>;
    const email =
      typeof record.email === "string" ? record.email.trim().toLowerCase() : "";
    if (!email.includes("@"))
      return error(
        c,
        422,
        "validation_error",
        "email must be an email address.",
      );
    const reason =
      typeof record.reason === "string" && record.reason.trim()
        ? record.reason.trim()
        : "manual";
    await deps.store.suppress(
      email,
      reason,
      null,
      typeof record.detail === "string" ? record.detail : null,
      runtime().now(),
    );
    return c.json({ email, reason }, 201);
  });

  app.delete("/v1/suppressions/:email", async (c) => {
    const removed = await deps.store.unsuppress(
      decodeURIComponent(c.req.param("email")),
    );
    if (!removed) return error(c, 404, "not_found", "Suppression not found.");
    return c.json({ deleted: true });
  });

  app.get("/v1/webhooks", async (c) =>
    c.json({ data: (await deps.store.listWebhooks()).map(maskWebhook) }),
  );

  app.post("/v1/webhooks", async (c) => {
    const body = await readJson(c);
    if (!body.ok || !body.value || typeof body.value !== "object")
      return error(c, 422, "validation_error", "Request body must be JSON.");
    const url = (body.value as Record<string, unknown>).url;
    if (typeof url !== "string" || !/^https?:\/\//.test(url))
      return error(c, 422, "validation_error", "url must be an http(s) URL.");
    const created = await deps.store.createWebhook(url, runtime().now());
    return c.json(created, 201);
  });

  app.delete("/v1/webhooks/:id", async (c) => {
    const removed = await deps.store.deleteWebhook(c.req.param("id"));
    if (!removed) return error(c, 404, "not_found", "Webhook not found.");
    return c.json({ deleted: true });
  });

  // Elastic Email reports with a GET, and signs the address together with the body.
  app.on(["GET", "POST"], "/hooks/providers/:id", async (c) => {
    const provider = await deps.store.getProvider(
      c.req.param("id"),
      runtime().now(),
    );
    if (!provider) return error(c, 404, "not_found", "Provider not found.");
    const rawBody = await c.req.text();
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    let adapter: ReturnType<typeof getAdapter>;
    try {
      adapter = getAdapter(provider.kind);
    } catch {
      return error(c, 422, "validation_error", "This provider has no adapter.");
    }
    const { pathname, search } = new URL(c.req.url);
    const input = {
      rawBody,
      headers,
      method: c.req.method,
      url: pathname + search,
    };
    const call = {
      providerId: provider.id,
      secrets: provider.secrets,
      config: provider.config,
      fetch: runtime().fetch,
      now: runtime().now(),
    };
    if (adapter.verifyWebhook && !(await adapter.verifyWebhook(input, call))) {
      // Amazon SNS only sends the login in its URL after being asked for it.
      c.header("www-authenticate", 'Basic realm="sendpool"');
      return error(
        c,
        401,
        "authentication_error",
        "Webhook signature was rejected.",
      );
    }
    const events = await adapter.parseWebhook(input, call);
    const stored = await ingestEvents(runtime(), provider.id, events);
    return c.json({ received: stored.length });
  });

  app.all("*", async (c) => {
    const path = c.req.path;
    const api =
      path === "/health" ||
      path.startsWith("/emails") ||
      path.startsWith("/v1/") ||
      path.startsWith("/hooks/");
    if (
      !api &&
      deps.serveDashboard &&
      (c.req.method === "GET" || c.req.method === "HEAD")
    ) {
      const response = await deps.serveDashboard(path);
      if (response) return response;
    }
    return error(c, 404, "not_found", "Not found.");
  });

  return app;
}

async function authenticate(
  c: {
    req: { header(name: string): string | undefined };
    json: (body: unknown, status: number) => Response;
  },
  next: () => Promise<void>,
  apiKey: string,
): Promise<Response | undefined> {
  const header = c.req.header("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
  if (!token || !timingSafeEqualString(token, apiKey)) {
    return error(c, 401, "authentication_error", "Invalid API key.");
  }
  await next();
}

async function readJson(c: { req: { json(): Promise<unknown> } }): Promise<
  { ok: true; value: unknown } | { ok: false }
> {
  try {
    return { ok: true, value: await c.req.json() };
  } catch {
    return { ok: false };
  }
}

function error(
  c: { json: (body: unknown, status: number) => Response },
  status: 401 | 404 | 409 | 422 | 503,
  name: string,
  message: string,
): Response {
  return c.json({ statusCode: status, name, message }, status);
}

function idempotencyKey(c: {
  req: { header(name: string): string | undefined };
}): string | null {
  const key = c.req.header("idempotency-key")?.trim();
  if (!key) return null;
  return key.slice(0, 200);
}

function readRoutingHeaders(c: {
  req: { header(name: string): string | undefined };
}): { ok: true; options: SendOptions } | { ok: false; message: string } {
  const strategyHeader = c.req.header("x-sendpool-strategy");
  let strategy: Strategy | undefined;
  if (strategyHeader) {
    if (!isStrategy(strategyHeader))
      return {
        ok: false,
        message: "X-Sendpool-Strategy is not a known strategy.",
      };
    strategy = strategyHeader;
  }
  const provider = c.req.header("x-sendpool-provider")?.trim() || undefined;
  const fallback = (c.req.header("x-sendpool-fallback") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return { ok: true, options: { strategy, provider, fallback } };
}

function mergeOptions(body: SendOptions, header: SendOptions): SendOptions {
  return {
    strategy: body.strategy ?? header.strategy,
    provider: body.provider ?? header.provider,
    fallback: body.fallback.length > 0 ? body.fallback : header.fallback,
  };
}

function clampLimit(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(200, Math.floor(parsed));
}

/** Midnight UTC that starts a window of this many days, today included. */
/** A send with the most telling thing that is known about it since. */
const listed = (send: Awaited<ReturnType<Store["listSends"]>>[number]) => ({
  ...sendBody(send),
  last_event: send.lastEvent,
});

function sinceDays(value: string | undefined, now: Date): Date {
  const days = clampLimit(value, 30);
  const since = new Date(now.getTime() - (days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  return since;
}

/**
 * What is wrong with an SMTP provider as it would be saved, if anything. An edit is judged
 * together with what is stored, the way updateProvider merges it: a blank secret keeps the
 * saved one, a blank setting removes it.
 */
function smtpProblem(
  draft: Pick<ProviderDraft, "kind" | "secrets" | "config">,
  current?: {
    secrets: { apiKey?: string; apiSecret?: string };
    config: Record<string, string>;
  },
): string | undefined {
  if (draft.kind !== "smtp") return undefined;
  const { secrets = {}, config = {} } = draft;
  // Renaming or disabling must work even for a provider that was saved broken.
  if (current && !Object.keys({ ...secrets, ...config }).length)
    return undefined;
  const username = secrets.apiKey || current?.secrets.apiKey;
  if (!username?.trim()) return "SMTP needs a username (secrets.apiKey).";
  const password = secrets.apiSecret || current?.secrets.apiSecret;
  if (!password?.trim()) return "SMTP needs a password (secrets.apiSecret).";
  try {
    smtpTarget({ ...current?.config, ...config });
    return undefined;
  } catch (err) {
    return err instanceof Error ? err.message : "Invalid SMTP settings.";
  }
}

/** The id, when the body holds nothing else. */
function onlyId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { id, ...rest } = value as Record<string, unknown>;
  return typeof id === "string" && !Object.keys(rest).length ? id : undefined;
}

/** "Resend says this API key is wrong.", in the words the connect form uses. */
function rejection(kind: string, config: Record<string, string>): string {
  const entry = catalogEntry(kind);
  const name =
    kind === "smtp"
      ? (entry?.services?.find(({ id }) => id === config.service)?.name ??
        "The mail server")
      : (entry?.name ?? kind);
  const fields = (entry?.secretFields ?? [])
    .filter(({ required }) => required)
    .map(({ label }) =>
      label.replace(/^[A-Z](?=[a-z])/, (l) => l.toLowerCase()),
    )
    .join(" or ");
  return `${name} says this ${fields} is wrong.`;
}

function parseProvider(
  value: unknown,
  partial: boolean,
): { ok: true; draft: ProviderDraft } | { ok: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, message: "Expected a JSON object." };
  const body = value as Record<string, unknown>;
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!partial && !catalogEntry(kind))
    return { ok: false, message: "Unknown provider kind." };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!partial && !name) return { ok: false, message: "name is required." };
  const id = typeof body.id === "string" ? body.id.trim() : undefined;
  if (id && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id))
    return { ok: false, message: "id must be a lowercase slug." };
  const secrets = parseSecrets(body.secrets);
  if (!secrets.ok) return secrets;
  const config = parseStringRecord(body.config, "config");
  if (!config.ok) return config;
  if (!partial && kind !== "mock" && kind !== "smtp" && !secrets.secrets.apiKey)
    return { ok: false, message: "API key is required." };
  if (
    !partial &&
    (kind === "ses" || kind === "mailjet") &&
    !secrets.secrets.apiSecret
  ) {
    return {
      ok: false,
      message: "This provider needs a secret key as well as an API key.",
    };
  }
  if (!partial && kind === "ses" && !config.record.region)
    return { ok: false, message: "SES needs a region." };
  if (!partial && kind === "mailgun" && !config.record.domain)
    return { ok: false, message: "Mailgun needs a sending domain." };
  const priority = optionalInt(body.priority, "priority");
  if (!priority.ok) return priority;
  const cost = optionalNumber(body.costPerThousand, "costPerThousand");
  if (!cost.ok) return cost;
  const included = optionalLimit(body.includedMonthly, "includedMonthly");
  if (!included.ok) return included;
  const daily = optionalLimit(body.dailyLimit, "dailyLimit");
  if (!daily.ok) return daily;
  const monthly = optionalLimit(body.monthlyLimit, "monthlyLimit");
  if (!monthly.ok) return monthly;
  return {
    ok: true,
    draft: {
      id,
      kind,
      name,
      secrets: secrets.secrets,
      config: config.record,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      priority: priority.value,
      costPerThousand: cost.value,
      includedMonthly: included.value,
      dailyLimit: daily.value,
      monthlyLimit: monthly.value,
    },
  };
}

function parseRoute(
  value: unknown,
):
  | { ok: true; route: Parameters<Store["createRoute"]>[0] }
  | { ok: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, message: "Expected a JSON object." };
  const body = value as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { ok: false, message: "name is required." };
  if (typeof body.strategy !== "string" || !isStrategy(body.strategy))
    return { ok: false, message: "strategy is not recognised." };
  let providerIds: string[] | null = null;
  if (body.providerIds != null) {
    if (
      !Array.isArray(body.providerIds) ||
      body.providerIds.some((id) => typeof id !== "string")
    ) {
      return {
        ok: false,
        message: "providerIds must be an array of provider ids.",
      };
    }
    providerIds = body.providerIds as string[];
  }
  const tag =
    typeof body.tag === "string" && body.tag.trim() ? body.tag.trim() : null;
  const fromDomain =
    typeof body.fromDomain === "string" && body.fromDomain.trim()
      ? body.fromDomain.trim().toLowerCase()
      : null;
  return {
    ok: true,
    route: {
      name,
      strategy: body.strategy,
      providerIds,
      tag,
      fromDomain,
      isDefault: body.isDefault === true,
      enabled: body.enabled !== false,
    },
  };
}

function parseSecrets(value: unknown):
  | {
      ok: true;
      secrets: { apiKey?: string; apiSecret?: string; webhookSecret?: string };
    }
  | { ok: false; message: string } {
  if (value == null) return { ok: true, secrets: {} };
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, message: "secrets must be an object." };
  const record = value as Record<string, unknown>;
  const secrets: ProviderDraft["secrets"] = {};
  for (const key of ["apiKey", "apiSecret", "webhookSecret"] as const) {
    if (record[key] == null) continue;
    if (typeof record[key] !== "string")
      return { ok: false, message: `secrets.${key} must be a string.` };
    secrets[key] = record[key];
  }
  return { ok: true, secrets };
}

function parseStringRecord(
  value: unknown,
  label: string,
):
  | { ok: true; record: Record<string, string> }
  | { ok: false; message: string } {
  if (value == null) return { ok: true, record: {} };
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, message: `${label} must be an object.` };
  const record: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string")
      return { ok: false, message: `${label}.${key} must be a string.` };
    record[key] = entry;
  }
  return { ok: true, record };
}

function optionalInt(
  value: unknown,
  label: string,
): { ok: true; value?: number } | { ok: false; message: string } {
  if (value == null) return { ok: true };
  if (typeof value !== "number" || !Number.isInteger(value))
    return { ok: false, message: `${label} must be an integer.` };
  return { ok: true, value };
}

function optionalNumber(
  value: unknown,
  label: string,
): { ok: true; value?: number | null } | { ok: false; message: string } {
  if (value === undefined) return { ok: true };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "number" || value < 0)
    return {
      ok: false,
      message: `${label} must be a number that is zero or more, or null.`,
    };
  return { ok: true, value };
}

function optionalLimit(
  value: unknown,
  label: string,
): { ok: true; value?: number | null } | { ok: false; message: string } {
  if (value === undefined) return { ok: true };
  if (value === null) return { ok: true, value: null };
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 2_147_483_647 // Postgres INTEGER
  ) {
    return {
      ok: false,
      message: `${label} must be a whole number up to 2147483647, or null for none.`,
    };
  }
  return { ok: true, value };
}

function maskWebhook<T extends { secret: string }>(webhook: T): T {
  return { ...webhook, secret: `••••${webhook.secret.slice(-4)}` };
}

function unique(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /unique/i.test(message);
}
