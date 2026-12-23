import {
  type OutboundEmail,
  type ProviderCallContext,
  ProviderSendError,
  parseAddress,
} from "@opendevsociety/sendpool-core";
import { type HttpResult, requestJson } from "../http.ts";
import { asRecord, asString } from "../webhook.ts";

export function people(
  addresses: string[],
): { email: string; name?: string }[] {
  return addresses.map((address) => parseAddress(address));
}

export function requireKey(ctx: ProviderCallContext): string {
  if (!ctx.secrets.apiKey) {
    throw new ProviderSendError(
      "Missing API key.",
      ctx.providerId,
      true,
      "auth",
    );
  }
  return ctx.secrets.apiKey;
}

export function idempotency(ctx: ProviderCallContext): string | undefined {
  return ctx.idempotencyKey;
}

export function attachmentList(
  email: OutboundEmail,
): OutboundEmail["attachments"] {
  return email.attachments;
}

/**
 * A read-only call for `check`. requestJson calls every 401 and 403 "auth", but a valid key
 * that may not read gets those too, so only an answer `wrong` recognises counts as refused.
 */
export async function probe(
  ctx: ProviderCallContext,
  call: {
    url: string;
    method?: "GET" | "POST";
    headers: Record<string, string>;
    body?: unknown;
  },
  wrong: (error: ProviderSendError) => boolean = ({ status }) => status === 401,
): Promise<HttpResult> {
  try {
    return await requestJson({
      method: "GET",
      ...call,
      providerId: ctx.providerId,
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
  } catch (error) {
    if (!(error instanceof ProviderSendError)) throw error;
    const { message, status } = error;
    const refused = wrong(error);
    throw new ProviderSendError(
      message,
      ctx.providerId,
      true,
      refused ? "auth" : error.kind === "auth" ? "permanent" : error.kind,
      status,
    );
  }
}

/** The names in a list of domains or senders, keeping only the ones `ok` accepts. */
export function verified(
  list: unknown,
  name: string,
  ok: (item: Record<string, unknown>) => boolean,
): string[] {
  return (Array.isArray(list) ? list : [])
    .map(asRecord)
    .filter(ok)
    .flatMap((item) => asString(item[name]) ?? []);
}
