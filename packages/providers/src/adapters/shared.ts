import {
  type AccountPlan,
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

type ReadCall = {
  url: string;
  method?: "GET" | "POST";
  headers: Record<string, string>;
  body?: unknown;
};

/**
 * A read-only call for `check`. requestJson calls every 401 and 403 "auth", but a valid key
 * that may not read gets those too, so only an answer `wrong` recognises counts as refused.
 */
export async function probe(
  ctx: ProviderCallContext,
  call: ReadCall,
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

/** Another read for `check`. A working key stays working when this fails, and it can't hold up the answer. */
export async function extra(
  ctx: ProviderCallContext,
  call: ReadCall,
): Promise<unknown> {
  const timeoutMs = Math.min(ctx.timeoutMs ?? 4_000, 4_000);
  return probe({ ...ctx, timeoutMs }, call).then(
    ({ json }) => json,
    () => undefined,
  );
}

/** Only what the service stated. A limit that isn't a plausible count (-1, 0, huge) means none. */
export function plan(stated: {
  free?: boolean;
  monthly?: unknown;
  daily?: unknown;
}): AccountPlan | undefined {
  const limit = (value: unknown) =>
    Number.isInteger(value) && Number(value) > 0 && Number(value) < 2 ** 31
      ? Number(value)
      : undefined;
  const { free } = stated;
  const monthly = limit(stated.monthly);
  const daily = limit(stated.daily);
  if (free === undefined && !monthly && !daily) return undefined;
  return {
    ...(free === undefined ? {} : { free }),
    ...(monthly ? { monthly } : {}),
    ...(daily ? { daily } : {}),
  };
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
