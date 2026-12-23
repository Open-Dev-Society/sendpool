import {
  type ProviderCallContext,
  ProviderSendError,
  hex,
} from "@opendevsociety/sendpool-core";
import { endpoint, requestJson } from "../http.ts";
import { asRecord, asString, parseJson } from "../webhook.ts";

/** One DNS record to add. `name` is the full name, domain included, with no dot at the end. */
export type DnsRecord = {
  type: string;
  name: string;
  value: string;
  priority?: number;
  /** Whether the service found this record. Left out when it doesn't say. */
  ok?: boolean;
};

export type SetupDomain = {
  name: string;
  /** Ready to send from. */
  verified: boolean;
  records: DnsRecord[];
  /** What else the service waits for, when it isn't DNS. */
  note?: string;
};

export type WebhookSetup = {
  /** What Sendpool must save as this service's webhookSecret, to check what arrives. */
  secret?: string;
  /** The URL was registered already, so nothing was created. */
  existing: boolean;
  /** What the person still has to do by hand, such as turning on one that Sendpool didn't make. */
  problem?: string;
  /** Settings Sendpool must save with it. */
  config?: Record<string, string>;
};

/** One address the service lets you send from without any DNS, once its mailbox confirms. */
export type SetupSender = {
  email: string;
  verified: boolean;
  /** How the person confirms it: a code to type here, or a link to open in that mailbox. */
  confirm: "code" | "link";
};

/**
 * Everything here acts on the user's account at the service, so call it only when they ask.
 * Nothing deletes or edits. A part that is left out can't be done through that service's API.
 */
export type ServiceSetup = {
  /** Records can be missing for domains that are verified. addDomain returns those too. */
  domains?(ctx: ProviderCallContext): Promise<SetupDomain[]>;
  addDomain?(ctx: ProviderCallContext, name: string): Promise<SetupDomain>;
  verifyDomain?(ctx: ProviderCallContext, name: string): Promise<SetupDomain>;
  /** Single addresses that are confirmed already. */
  senders?(ctx: ProviderCallContext): Promise<string[]>;
  /** Makes the service email that address. Returns how it stands when it's there already. */
  addSender?(ctx: ProviderCallContext, email: string): Promise<SetupSender>;
  /** Only where addSender says "code". */
  confirmSender?(
    ctx: ProviderCallContext,
    email: string,
    code: string,
  ): Promise<SetupSender>;
  addWebhook?(ctx: ProviderCallContext, url: string): Promise<WebhookSetup>;
};

export type SetupErrorReason =
  | "wrong_key"
  | "no_permission"
  | "not_found"
  | "refused"
  | "unavailable";

/** The message is a plain sentence for the person. */
export class SetupError extends Error {
  reason: SetupErrorReason;
  constructor(reason: SetupErrorReason, message: string) {
    super(message);
    this.name = "SetupError";
    this.reason = reason;
  }
}

/** A domain name as DNS writes it, or undefined when it isn't one. */
export function parseDomain(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().replace(/\.$/, "");
  if (!text || /[\s/\\:@?#%_]/.test(text)) return undefined;
  let name: string;
  try {
    name = new URL(`http://${text}`).hostname; // Lowercase, and "münchen.de" as xn--.
  } catch {
    return undefined;
  }
  const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
  return name.length <= 253 &&
    new RegExp(`^(?:${label}\\.)+(?!\\d+$)${label}$`).test(name)
    ? name
    : undefined;
}

const MAILBOXES = new Set(
  "gmail.com googlemail.com outlook.com outlook.in hotmail.com hotmail.co.uk hotmail.fr live.com live.in msn.com icloud.com me.com mac.com yahoo.com yahoo.in yahoo.co.in yahoo.co.uk yahoo.fr yahoo.de ymail.com rocketmail.com aol.com proton.me protonmail.com pm.me gmx.com gmx.net gmx.de web.de mail.com mail.ru yandex.com yandex.ru zoho.com zohomail.com zohomail.in fastmail.com hey.com rediffmail.com qq.com 163.com 126.com".split(
    " ",
  ),
);

/** Whether this is a public mailbox service, where nobody else can add DNS records. */
export function isMailboxDomain(name: string): boolean {
  return MAILBOXES.has(name);
}

/** One plain address, lowercase, or undefined. */
export function parseEmail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const [, local, host] =
    /^([a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64})@([^@]+)$/i.exec(value.trim()) ?? [];
  const domain = parseDomain(host);
  return local && domain ? `${local.toLowerCase()}@${domain}` : undefined;
}

/**
 * The full name of a record. Services write it in full, from the domain ("send"), or from the
 * registered domain ("send.updates" for updates.example.com).
 */
export function fullName(name: string, domain: string): string {
  const host = name.trim().replace(/\.$/, "").toLowerCase();
  if (!host || host === "@" || host === domain) return domain;
  if (host.endsWith(`.${domain}`)) return host;
  const labels = domain.split(".");
  for (let count = labels.length - 1; count > 0; count--) {
    if (host.endsWith(`.${labels.slice(0, count).join(".")}`))
      return `${host}.${labels.slice(count).join(".")}`;
  }
  return `${host}.${domain}`;
}

/**
 * Undefined when the service left out the name or the value. Also for an MX record at the domain
 * itself: it only brings mail in, and adding it would cut off the mailboxes already there.
 */
export function record(
  domain: string,
  fields: {
    type: unknown;
    name: unknown;
    value: unknown;
    priority?: unknown;
    ok?: boolean;
  },
): DnsRecord | undefined {
  const name = asString(fields.name);
  const value = asString(fields.value)?.replace(/^"(.*)"$/s, "$1");
  if (!name || !value) return undefined;
  const type = (asString(fields.type) ?? "TXT").toUpperCase();
  if (type === "MX" && fullName(name, domain) === domain) return undefined;
  const priority = Number(fields.priority);
  return {
    type,
    name: fullName(name, domain),
    value: type === "TXT" ? value : value.replace(/\.$/, ""),
    ...(type === "MX" && fields.priority != null && Number.isFinite(priority)
      ? { priority }
      : {}),
    ...(fields.ok === undefined ? {} : { ok: fields.ok }),
  };
}

export function present<T>(items: (T | undefined)[]): T[] {
  return items.filter((item) => item !== undefined);
}

export function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

export type Service = {
  name: string;
  /** What the key needs, as a full sentence. */
  needs: string;
  base(ctx: ProviderCallContext): string;
  headers(ctx: ProviderCallContext): Record<string, string>;
  /** Whether this answer means the key itself is wrong. */
  wrongKey(status: number, message: string): boolean;
  /** Whether it means the key is right but may not do this. 403 when left out. */
  limitedKey?(status: number, message: string): boolean;
};

export type Call = (
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown,
) => Promise<unknown>;

/** Calls one service and turns every failure into a SetupError. */
export function caller(ctx: ProviderCallContext, service: Service): Call {
  return async (method, path, body) => {
    // requestJson cuts what it can't read to 300 characters, which breaks longer JSON errors.
    let refusal: string | undefined;
    const fetch: typeof ctx.fetch = async (...args) => {
      const response = await ctx.fetch(...args);
      if (!response.ok) refusal = await response.clone().text();
      return response;
    };
    try {
      const form = body instanceof FormData ? body : undefined;
      const pairs = body instanceof URLSearchParams ? body : undefined;
      const { json } = await requestJson({
        providerId: ctx.providerId,
        url: endpoint(ctx.config.baseUrl, service.base(ctx), path),
        method,
        headers: {
          accept: "application/json",
          ...(body === undefined || form
            ? {}
            : {
                "content-type": pairs
                  ? "application/x-www-form-urlencoded"
                  : "application/json",
              }),
          ...service.headers(ctx),
        },
        ...(form ? { form } : pairs ? { rawBody: String(pairs) } : { body }),
        fetch,
        timeoutMs: ctx.timeoutMs,
      });
      return json;
    } catch (error) {
      throw explain(error, ctx, service, refusal);
    }
  };
}

export function explain(
  error: unknown,
  ctx: ProviderCallContext,
  { name, needs, wrongKey, limitedKey }: Service,
  body?: string,
): unknown {
  if (!(error instanceof ProviderSendError)) return error;
  const { status = 0 } = error;
  const said = messageIn(error.message) ?? (body && messageIn(body));
  const text = said ?? "";
  if ((!status && error.kind === "auth") || wrongKey(status, text))
    return new SetupError("wrong_key", `${name} says this API key is wrong.`);
  if (limitedKey ? limitedKey(status, text) : status === 403)
    return new SetupError("no_permission", needs);
  if (status < 400 || status >= 500 || status === 408 || status === 429)
    return new SetupError(
      "unavailable",
      status === 429
        ? `${name} is getting too many requests. Try again in a minute.`
        : `${name} didn't answer. Try again in a minute.`,
    );
  return new SetupError(
    status === 404 ? "not_found" : "refused",
    said
      ? `${name} says: ${clean(said, ctx)}`
      : `${name} refused this (HTTP ${status}).`,
  );
}

/** requestJson keeps the raw body when it finds no message. Only a real message is repeated. */
function messageIn(text: string): string | undefined {
  const json = parseJson(text);
  if (json === undefined)
    return /^\s*[<{[]/.test(text) || /^HTTP \d+$/.test(text) ? undefined : text;
  const body = asRecord(json);
  const first = asRecord(
    [body.errors, body.Errors, body.results].flatMap((item) =>
      Array.isArray(item) ? item : [],
    )[0],
  );
  const about = asString(first.description);
  return (
    (asString(first.message) && about
      ? `${first.message}. ${about}`
      : asString(first.message)) ??
    about ??
    asString(asRecord(body.data).error) ??
    asString(body.ErrorMessage) ??
    asString(body.Error) ??
    asString(Array.isArray(body.errors) ? body.errors[0] : body.errors)
  );
}

function clean(text: string, ctx: ProviderCallContext): string {
  let out = text.replace(/\s+/g, " ").trim();
  for (const secret of Object.values(ctx.secrets))
    if (secret && secret.length > 3) out = out.replaceAll(secret, "[key]");
  return out.slice(0, 300);
}

/** Undefined when `error` is the service saying no. A wrong key and the like go on up. */
export function saidNo(error: unknown): undefined {
  if (
    error instanceof SetupError &&
    ["refused", "not_found"].includes(error.reason)
  )
    return undefined;
  throw error;
}

export function notThere(service: Service, name: string): SetupError {
  return new SetupError(
    "not_found",
    `${name} isn't in this ${service.name} account yet. Add it first.`,
  );
}

/** The saved secret, or a new one, for services that send back whatever they were given. */
export function sharedSecret(ctx: ProviderCallContext): string {
  return (
    ctx.secrets.webhookSecret || hex(crypto.getRandomValues(new Uint8Array(24)))
  );
}

/** Compares URLs the way a server does, and without a login written into them. */
export function sameUrl(a: unknown, b: string): boolean {
  const plain = (text: string) => {
    const url = new URL(text);
    return `${url.origin}${url.pathname.replace(/\/$/, "")}${url.search}`;
  };
  try {
    return typeof a === "string" && plain(a) === plain(b);
  } catch {
    return false;
  }
}

/** The answer for a webhook that was there already, and what is wrong with it, if anything. */
export function existing(
  service: Service,
  found: {
    secret?: string;
    enabled?: boolean;
    /** What it reports now. Left out when the service doesn't say. */
    events?: unknown;
    wanted?: string[];
  },
): WebhookSetup {
  const has = Array.isArray(found.events) ? found.events : undefined;
  const missing = has
    ? (found.wanted ?? []).filter((event) => !has.includes(event))
    : [];
  const problem =
    found.enabled === false
      ? `This webhook is turned off at ${service.name}. Turn it on there.`
      : missing.length
        ? `This webhook doesn't report everything. In ${service.name}, also turn on: ${missing.join(", ")}.`
        : undefined;
  return {
    existing: true,
    ...(found.secret ? { secret: found.secret } : {}),
    ...(problem ? { problem } : {}),
  };
}
