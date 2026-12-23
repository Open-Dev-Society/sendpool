import {
  base64ToBytes,
  bytesToBase64,
  hex,
  parseAddress,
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
  // Some services pass on "Ada <ada@example.com>", and Mailgun can send "[REDACTED]".
  const email = fields.email && parseAddress(fields.email).email.toLowerCase();
  const suppress =
    fields.suppress ??
    (type === "bounced" || type === "complained" || type === "unsubscribed");
  return {
    type,
    suppress,
    providerMessageId: fields.providerMessageId,
    email: email?.includes("@") ? email : undefined,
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

/**
 * Resend signs webhooks with Svix. `secret` is the whsec_ value from the Resend dashboard.
 * https://docs.svix.com/receiving/verifying-payloads/how-manual : the timestamp is the time of
 * this attempt, so one more than five minutes off (Svix's own limit) is a replay.
 */
export async function verifySvix(
  input: WebhookInput,
  secret: string,
  now = new Date(),
): Promise<boolean> {
  const id = input.headers["svix-id"];
  const timestamp = input.headers["svix-timestamp"];
  const signature = input.headers["svix-signature"];
  if (!id || !timestamp || !signature) return false;
  if (!(Math.abs(now.getTime() / 1000 - Number(timestamp)) <= 300))
    return false;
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

/** For services that sign the raw body with the webhook's own secret and send the hex of it. */
export async function verifyHmacHex(
  input: WebhookInput,
  header: string,
  secret: string,
): Promise<boolean> {
  const given = input.headers[header];
  if (!given) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return timingSafeEqualString(
    given.trim().toLowerCase(),
    hex(await crypto.subtle.sign("HMAC", key, utf8(input.rawBody))),
  );
}

/** SendGrid's "verification key": a P-256 public key as base64 SPKI. */
export function isSendgridKey(secret: string | undefined): secret is string {
  return secret?.trim().startsWith("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcD") ?? false;
}

/**
 * https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/getting-started-event-webhook-security-features
 * ECDSA with SHA-256 over timestamp + raw body.
 */
export async function verifySendgrid(
  input: WebhookInput,
  publicKey: string,
): Promise<boolean> {
  const signature = input.headers["x-twilio-email-event-webhook-signature"];
  const timestamp = input.headers["x-twilio-email-event-webhook-timestamp"];
  if (!signature || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      base64ToBytes(publicKey.trim()),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      derToRaw(base64ToBytes(signature)),
      utf8(timestamp + input.rawBody),
    );
  } catch {
    return false;
  }
}

/** The signature arrives as DER, SEQUENCE { INTEGER r, INTEGER s }. WebCrypto wants 32 bytes of each. */
function derToRaw(der: Uint8Array): Uint8Array {
  const raw = new Uint8Array(64);
  let at = 2;
  for (const end of [32, 64]) {
    const length = der[at + 1] ?? 0;
    const start = at + 2;
    at = start + length;
    // A leading zero only marks the number as positive.
    const digits = der.subarray(der[start] === 0 ? start + 1 : start, at);
    raw.set(digits, end - digits.length);
  }
  return raw;
}

/**
 * Mailgun signs `timestamp + token` with the webhook signing key. A subaccount's event also
 * carries `parent-signature`, made with the primary account's key.
 * https://documentation.mailgun.com/docs/mailgun/user-manual/webhooks/securing-webhooks
 */
export async function verifyMailgun(
  input: WebhookInput,
  signingKey: string,
): Promise<boolean> {
  const body = asRecord(parseJson(input.rawBody));
  const signature = asRecord(body.signature);
  const timestamp = asString(signature.timestamp);
  const token = asString(signature.token);
  const given = [signature.signature, signature["parent-signature"]];
  if (!timestamp || !token) return false;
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
  return given.some(
    (value) => typeof value === "string" && timingSafeEqualString(value, mac),
  );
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
