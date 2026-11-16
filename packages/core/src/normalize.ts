import { parseAddress } from "./address.ts";
import {
  type OutboundEmail,
  STRATEGIES,
  type SendOptions,
  type Strategy,
} from "./types.ts";

const MAX_RECIPIENTS = 50;
const MAX_BATCH = 100;

export type NormalizeSuccess = {
  ok: true;
  email: OutboundEmail;
  options: SendOptions;
};
export type NormalizeFailure = { ok: false; message: string };

export function normalizeEmail(
  input: unknown,
): NormalizeSuccess | NormalizeFailure {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, message: "Expected a JSON object." };
  }
  const body = input as Record<string, unknown>;
  if ("react" in body && body.react != null) {
    return {
      ok: false,
      message:
        "The react field is not supported. Render it to HTML in your app and send html or text.",
    };
  }
  if (body.scheduled_at != null || body.scheduledAt != null) {
    return {
      ok: false,
      message: "scheduled_at is not supported. Sendpool sends immediately.",
    };
  }

  const from = stringField(body.from);
  if (!from || !parseAddress(from).email.includes("@")) {
    return { ok: false, message: "from must be an email address." };
  }
  const to = addressList(body.to);
  if (!to.ok) return to;
  if (to.addresses.length === 0)
    return { ok: false, message: "to must contain at least one recipient." };
  const cc = addressList(body.cc ?? []);
  if (!cc.ok) return cc;
  const bcc = addressList(body.bcc ?? []);
  if (!bcc.ok) return bcc;
  const total =
    to.addresses.length + cc.addresses.length + bcc.addresses.length;
  if (total > MAX_RECIPIENTS) {
    return {
      ok: false,
      message: `A message can have at most ${MAX_RECIPIENTS} recipients.`,
    };
  }

  const subject = stringField(body.subject);
  if (!subject) return { ok: false, message: "subject is required." };
  const html = optionalString(body.html);
  const text = optionalString(body.text);
  if (!html && !text) return { ok: false, message: "Provide html or text." };

  const reply = body.reply_to ?? body.replyTo;
  let replyTo: string | undefined;
  if (reply != null) {
    const parsed = addressList(reply);
    if (!parsed.ok) return parsed;
    if (parsed.addresses.length > 1)
      return { ok: false, message: "reply_to accepts one address." };
    replyTo = parsed.addresses[0];
  }

  const headers = stringMap(body.headers);
  if (!headers.ok) return { ok: false, message: headers.message };
  const tags = parseTags(body.tags);
  if (!tags.ok) return tags;
  const attachments = parseAttachments(body.attachments);
  if (!attachments.ok) return attachments;

  const options = parseOptions(body.sendpool);
  if (!options.ok) return options;

  return {
    ok: true,
    email: {
      from,
      to: to.addresses,
      cc: cc.addresses,
      bcc: bcc.addresses,
      replyTo,
      subject,
      html,
      text,
      headers: headers.map,
      tags: tags.tags,
      attachments: attachments.attachments,
    },
    options: options.options,
  };
}

export function normalizeBatch(
  input: unknown,
): { ok: true; messages: NormalizeSuccess[] } | NormalizeFailure {
  if (!Array.isArray(input)) {
    return {
      ok: false,
      message:
        "Batch send expects a JSON array of email objects, the same shape Resend uses.",
    };
  }
  if (input.length === 0)
    return { ok: false, message: "Batch send needs at least one email." };
  if (input.length > MAX_BATCH)
    return {
      ok: false,
      message: `Batch send accepts at most ${MAX_BATCH} emails.`,
    };
  const messages: NormalizeSuccess[] = [];
  for (let index = 0; index < input.length; index++) {
    const normalized = normalizeEmail(input[index]);
    if (!normalized.ok)
      return { ok: false, message: `Item ${index}: ${normalized.message}` };
    messages.push(normalized);
  }
  return { ok: true, messages };
}

export function isStrategy(value: string): value is Strategy {
  return (STRATEGIES as readonly string[]).includes(value);
}

function parseOptions(
  value: unknown,
): { ok: true; options: SendOptions } | NormalizeFailure {
  if (value == null) return { ok: true, options: { fallback: [] } };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "sendpool must be an object." };
  }
  const raw = value as Record<string, unknown>;
  let strategy: Strategy | undefined;
  if (raw.strategy != null) {
    if (typeof raw.strategy !== "string" || !isStrategy(raw.strategy)) {
      return {
        ok: false,
        message: `strategy must be one of: ${STRATEGIES.join(", ")}.`,
      };
    }
    strategy = raw.strategy;
  }
  const provider = raw.provider == null ? undefined : stringField(raw.provider);
  if (raw.provider != null && !provider)
    return { ok: false, message: "sendpool.provider must be a provider id." };
  const fallback = raw.fallback ?? raw.fallbacks;
  const fallbacks: string[] = [];
  if (fallback != null) {
    const list = Array.isArray(fallback)
      ? fallback
      : typeof fallback === "string"
        ? fallback.split(",")
        : null;
    if (!list)
      return {
        ok: false,
        message: "sendpool.fallback must be an array of provider ids.",
      };
    for (const item of list) {
      const id = stringField(item);
      if (!id)
        return {
          ok: false,
          message: "sendpool.fallback contains an empty provider id.",
        };
      fallbacks.push(id);
    }
  }
  return { ok: true, options: { strategy, provider, fallback: fallbacks } };
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalString(value: unknown): string | undefined {
  if (value == null) return undefined;
  return typeof value === "string" ? value : undefined;
}

function addressList(
  value: unknown,
): { ok: true; addresses: string[] } | NormalizeFailure {
  const items = Array.isArray(value) ? value : value == null ? [] : [value];
  const addresses: string[] = [];
  for (const item of items) {
    if (typeof item !== "string" || !item.trim()) {
      return { ok: false, message: "Recipients must be email strings." };
    }
    if (!parseAddress(item).email.includes("@")) {
      return { ok: false, message: `Invalid recipient: ${item}` };
    }
    addresses.push(item.trim());
  }
  return { ok: true, addresses };
}

function stringMap(
  value: unknown,
): { ok: true; map: Record<string, string> } | { ok: false; message: string } {
  if (value == null) return { ok: true, map: {} };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "headers must be an object of strings." };
  }
  const map: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string")
      return { ok: false, message: `Header ${key} must be a string.` };
    map[key] = entry;
  }
  return { ok: true, map };
}

function parseTags(
  value: unknown,
): { ok: true; tags: { name: string; value: string }[] } | NormalizeFailure {
  if (value == null) return { ok: true, tags: [] };
  if (!Array.isArray(value))
    return { ok: false, message: "tags must be an array of { name, value }." };
  const tags: { name: string; value: string }[] = [];
  for (const tag of value) {
    if (!tag || typeof tag !== "object")
      return {
        ok: false,
        message: "tags must be an array of { name, value }.",
      };
    const record = tag as Record<string, unknown>;
    const name = stringField(record.name);
    const tagValue = stringField(record.value);
    if (!name || !tagValue)
      return { ok: false, message: "Each tag needs a name and a value." };
    tags.push({ name, value: tagValue });
  }
  return { ok: true, tags };
}

function parseAttachments(
  value: unknown,
): { ok: true; attachments: OutboundEmail["attachments"] } | NormalizeFailure {
  if (value == null) return { ok: true, attachments: [] };
  if (!Array.isArray(value))
    return { ok: false, message: "attachments must be an array." };
  const attachments: OutboundEmail["attachments"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object")
      return {
        ok: false,
        message: "Each attachment needs filename and content.",
      };
    const record = item as Record<string, unknown>;
    const filename = stringField(record.filename) ?? stringField(record.name);
    const content = stringField(record.content);
    if (!filename || !content)
      return {
        ok: false,
        message: "Each attachment needs filename and base64 content.",
      };
    const contentType =
      optionalString(record.content_type) ?? optionalString(record.contentType);
    attachments.push({ filename, content, contentType });
  }
  return { ok: true, attachments };
}

export function recipientCount(email: OutboundEmail): number {
  return email.to.length + email.cc.length + email.bcc.length;
}

export function allRecipients(email: OutboundEmail): string[] {
  return [...email.to, ...email.cc, ...email.bcc].map((address) =>
    parseAddress(address).email.toLowerCase(),
  );
}
