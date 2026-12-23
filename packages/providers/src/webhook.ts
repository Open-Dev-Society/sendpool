import {
  base64ToBytes,
  bytesToBase64,
  hex,
  timingSafeEqualString,
  utf8,
} from "@opendevsociety/sendpool-core";
import type {
  EventType,
  NormalizedEvent,
  WebhookInput,
} from "@opendevsociety/sendpool-core";

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asString(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function firstString(value: unknown): string | undefined {
  if (Array.isArray(value)) return asString(value[0]);
  return asString(value);
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** A service's event names. A Map, so a name such as "constructor" is unknown like any other. */
export function eventMap(
  names: Record<string, EventType>,
): Map<string | undefined, EventType> {
  return new Map(Object.entries(names));
}

/** ISO time from a Unix timestamp in seconds. Anything that isn't one gives undefined, never a throw. */
export function unixTime(value: unknown): string | undefined {
  const date = new Date(Number(asString(value)) * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** A Message-ID without its angle brackets, so what send() stores equals what a webhook sends. */
export function bareId(value: unknown): string | undefined {
  return asString(asString(value)?.replace(/^<|>$/g, ""));
}

export function event(
  type: EventType,
  fields: Omit<NormalizedEvent, "type" | "suppress"> & { suppress?: boolean },
): NormalizedEvent {
  const suppress =
    fields.suppress ??
    (type === "bounced" || type === "complained" || type === "unsubscribed");
  return {
    type,
    suppress,
    providerMessageId: fields.providerMessageId,
    email: fields.email?.toLowerCase(),
    reason: fields.reason,
    occurredAt: fields.occurredAt,
  };
}

export function isSoft(value: string | undefined): boolean {
  if (!value) return false;
  return /soft|transient|temporary|defer|mailbox full|timeout/i.test(value);
}

export async function verifySharedSecret(
  input: WebhookInput,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret) return true;
  const header = input.headers["x-sendpool-webhook-secret"];
  if (header && timingSafeEqualString(header, secret)) return true;
  const authorization = input.headers.authorization ?? "";
  if (authorization.toLowerCase().startsWith("bearer ")) {
    return timingSafeEqualString(authorization.slice(7).trim(), secret);
  }
  if (authorization.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = atob(authorization.slice(6).trim());
      const password = decoded.slice(decoded.indexOf(":") + 1);
      return timingSafeEqualString(password, secret);
    } catch {
      return false;
    }
  }
  return false;
}

/** Resend signs webhooks with Svix. `secret` is the whsec_ value from the Resend dashboard. */
export async function verifySvix(
  input: WebhookInput,
  secret: string,
): Promise<boolean> {
  const id = input.headers["svix-id"];
  const timestamp = input.headers["svix-timestamp"];
  const signature = input.headers["svix-signature"];
  if (!id || !timestamp || !signature) return false;
  const raw = secret.startsWith("whsec_")
    ? secret.slice("whsec_".length)
    : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(raw);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      utf8(`${id}.${timestamp}.${input.rawBody}`),
    ),
  );
  const expected = bytesToBase64(mac);
  return signature.split(" ").some((part) => {
    const value = part.startsWith("v1,") ? part.slice(3) : "";
    return value !== "" && timingSafeEqualString(value, expected);
  });
}

/** Mailgun signs `timestamp + token` with the webhook signing key. */
export async function verifyMailgun(
  input: WebhookInput,
  signingKey: string,
): Promise<boolean> {
  const body = asRecord(parseJson(input.rawBody));
  const signature = asRecord(body.signature);
  const timestamp = asString(signature.timestamp);
  const token = asString(signature.token);
  const expected = asString(signature.signature);
  if (!timestamp || !token || !expected) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(signingKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = hex(
    await crypto.subtle.sign("HMAC", key, utf8(`${timestamp}${token}`)),
  );
  return timingSafeEqualString(mac, expected);
}

export async function hmacBase64(
  hash: "SHA-1" | "SHA-256",
  secret: string,
  text: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(secret),
    { name: "HMAC", hash },
    false,
    ["sign"],
  );
  return bytesToBase64(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(text))),
  );
}
