import {
  type Attempt,
  type NormalizedEvent,
  type OutboundEmail,
  ProviderSendError,
  type SendOptions,
  type Strategy,
  allRecipients,
  cooldownUntil,
  domainOf,
  executeRoute,
  marginalPrice,
  planRoute,
  recipientCount,
} from "@opendevsociety/sendpool-core";
import { getAdapter } from "@opendevsociety/sendpool-providers";
import { hmacSha256Hex } from "./crypto.ts";
import type { Store, StoredEvent, StoredRoute, StoredSend } from "./store.ts";

export type Runtime = {
  store: Store;
  fetch: typeof fetch;
  now: () => Date;
};

export type DeliverOutcome = {
  status: 200 | 409 | 422 | 503;
  body: Record<string, unknown>;
};

export async function deliver(
  runtime: Runtime,
  input: {
    email: OutboundEmail;
    options: SendOptions;
    idempotencyKey: string | null;
    requestId: string;
  },
): Promise<DeliverOutcome> {
  const now = runtime.now();
  const recipients = allRecipients(input.email);
  const blocked = await runtime.store.suppressed(recipients);
  if (blocked.length > 0) {
    // A repeat of an accepted send is a replay, even if it has bounced since.
    const sent = input.idempotencyKey
      ? await runtime.store.sentByKey(input.idempotencyKey)
      : undefined;
    if (sent) return { status: 200, body: sendBody(sent) };
    return outcome(
      422,
      "suppressed_recipient",
      `Refusing to send to suppressed recipients: ${blocked.join(", ")}.`,
    );
  }

  const providers = await runtime.store.listProviders(now);
  const routes = await runtime.store.listRoutes();
  const route = matchRoute(routes, input.email);
  const strategy: Strategy =
    input.options.strategy ?? route?.strategy ?? "failover";
  const explicit =
    Boolean(input.options.provider) || input.options.fallback.length > 0;
  const pool =
    !explicit && route?.providerIds?.length
      ? providers.filter((provider) => route.providerIds?.includes(provider.id))
      : providers;
  const cursorKey = `rr:${route?.id ?? "all"}`;
  const roundRobinCursor =
    strategy === "round-robin" && !explicit
      ? await runtime.store.getCursor(cursorKey)
      : 0;
  const count = recipientCount(input.email);
  const plan = planRoute({
    strategy,
    preferred: input.options.provider,
    fallbacks: input.options.fallback,
    providers: runtime.store.snapshots(pool),
    recipientCount: count,
    roundRobinCursor,
    now,
  });
  const claimed = await runtime.store.claimSend({
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    email: input.email,
    strategy,
    now,
  });
  if (claimed.mode === "replay")
    return { status: 200, body: sendBody(claimed.send) };
  if (claimed.mode === "conflict") {
    return outcome(
      409,
      "idempotency_conflict",
      "A send with this idempotency key is already in progress.",
    );
  }
  if (plan.nextCursor != null)
    await runtime.store.setCursor(cursorKey, plan.nextCursor);

  if (plan.order.length === 0) {
    const message = "No provider can take this message.";
    await runtime.store.failSend(claimed.send.id, message, [], now);
    return outcome(503, "service_unavailable", message, {
      skipped: plan.skipped,
      attempts: [],
    });
  }

  // Providers another send filled up after the plan was made. Skipped, not failed.
  const filled = new Set<string>();
  // Fixed when quota is held, so a later price edit cannot change it. The last one wins.
  let price: ReturnType<typeof marginalPrice> = { micros: null, free: 0 };
  const result = await executeRoute(plan.order, input.email, {
    async send(providerId) {
      const provider = await runtime.store.getProvider(providerId, now);
      if (!provider)
        throw new ProviderSendError(
          "Provider is no longer connected.",
          providerId,
          true,
          "retryable",
        );
      const adapter = getAdapter(provider.kind);
      const held = await runtime.store.reserveQuota(provider, count, now);
      if (held.full !== null) {
        filled.add(providerId);
        plan.skipped.push({ id: providerId, reason: held.full });
        throw new ProviderSendError(held.full, providerId, true, "retryable");
      }
      price = marginalPrice(
        { ...provider, monthlyUsed: held.monthlyUsed },
        count,
      );
      try {
        return await adapter.send(input.email, {
          providerId,
          secrets: provider.secrets,
          config: provider.config,
          fetch: runtime.fetch,
          idempotencyKey: input.idempotencyKey ?? claimed.send.id,
          now,
        });
      } catch (error) {
        await runtime.store.releaseQuota(providerId, count, now);
        throw error;
      }
    },
  });
  const attempts = result.attempts.filter(
    (attempt) => !filled.has(attempt.providerId),
  );

  for (const attempt of attempts) {
    if (attempt.status !== "failed") continue;
    const until = cooldownUntil(
      attempt.kind ?? "permanent",
      attempt.statusCode,
      attempt.error ?? "",
      now,
    );
    await runtime.store.noteFailure(
      attempt.providerId,
      attempt.error ?? "send failed",
      until?.toISOString() ?? null,
      now,
    );
  }

  if (!result.ok) {
    const message =
      result.error?.message ?? "No provider accepted the message.";
    await runtime.store.failSend(claimed.send.id, message, attempts, now);
    const status = result.error && !result.error.retryable ? 422 : 503;
    const name = status === 422 ? "provider_rejected" : "service_unavailable";
    return outcome(status, name, message, {
      attempts: publicAttempts(attempts),
      skipped: plan.skipped,
    });
  }

  await runtime.store.completeSend(claimed.send.id, {
    providerId: result.providerId,
    providerMessageId: result.providerMessageId,
    messageIds: result.messageIds,
    attempts,
    price,
    now,
  });
  await runtime.store.noteSuccess(result.providerId, now);
  const accepted: NormalizedEvent = {
    type: "accepted",
    providerMessageId: result.providerMessageId,
    email: recipients[0],
    suppress: false,
  };
  await ingestEvents(
    runtime,
    result.providerId,
    [accepted, ...result.syntheticEvents],
    claimed.send.id,
  );
  const send = await runtime.store.getSend(claimed.send.id);
  return { status: 200, body: sendBody(send ?? claimed.send) };
}

export async function ingestEvents(
  runtime: Runtime,
  providerId: string,
  events: NormalizedEvent[],
  knownSendId?: string,
): Promise<StoredEvent[]> {
  const stored: StoredEvent[] = [];
  for (const item of events) {
    const matched = knownSendId
      ? knownSendId
      : item.providerMessageId
        ? ((
            await runtime.store.findSendByProviderMessage(
              item.providerMessageId,
            )
          )?.id ?? null)
        : null;
    const event = await runtime.store.addEvent({
      sendId: matched,
      type: item.type,
      providerId,
      providerMessageId: item.providerMessageId ?? null,
      email: item.email ?? null,
      reason: item.reason ?? null,
      now: runtime.now(),
    });
    if (item.suppress && item.email) {
      await runtime.store.suppress(
        item.email,
        item.type,
        providerId,
        item.reason ?? null,
        runtime.now(),
      );
    }
    stored.push(event);
    await fanout(runtime, {
      id: event.id,
      type: `email.${item.type}`,
      created_at: event.createdAt,
      data: {
        email_id: event.sendId,
        provider: providerId,
        provider_message_id: event.providerMessageId,
        to: event.email,
        reason: event.reason,
      },
    });
  }
  return stored;
}

export async function fanout(
  runtime: Runtime,
  payload: Record<string, unknown>,
): Promise<void> {
  const endpoints = (await runtime.store.listWebhooks()).filter(
    (endpoint) => endpoint.enabled,
  );
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(runtime.now().getTime() / 1000);
  await Promise.all(
    endpoints.map(async (endpoint) => {
      const signature = await hmacSha256Hex(
        endpoint.secret,
        `${timestamp}.${body}`,
      );
      try {
        const response = await runtime.fetch(endpoint.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": "sendpool/0.1",
            "x-sendpool-event": String(payload.type ?? ""),
            "x-sendpool-signature": `t=${timestamp},v1=${signature}`,
          },
          body,
          signal: AbortSignal.timeout(5_000),
        });
        await runtime.store.touchWebhook(
          endpoint.id,
          response.status,
          response.ok ? null : `HTTP ${response.status}`,
          runtime.now(),
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "webhook delivery failed";
        await runtime.store.touchWebhook(
          endpoint.id,
          0,
          message,
          runtime.now(),
        );
      }
    }),
  );
}

export function sendBody(send: StoredSend): Record<string, unknown> {
  return {
    id: send.id,
    status: send.status,
    from: send.from,
    to: send.to,
    cc: send.cc,
    bcc: send.bcc,
    subject: send.subject,
    tags: send.tags,
    provider: send.providerId,
    provider_message_id: send.providerMessageId,
    strategy: send.strategy,
    error: send.error,
    attempts: publicAttempts(send.attempts),
    created_at: send.createdAt,
  };
}

export function matchRoute(
  routes: StoredRoute[],
  email: OutboundEmail,
): StoredRoute | undefined {
  const domain = domainOf(email.from);
  for (const route of routes) {
    if (!route.enabled || route.isDefault) continue;
    const tagOk =
      !route.tag ||
      email.tags.some(
        (tag) =>
          tag.value === route.tag ||
          tag.name === route.tag ||
          `${tag.name}:${tag.value}` === route.tag,
      );
    const domainOk =
      !route.fromDomain || domain === route.fromDomain.toLowerCase();
    if ((route.tag || route.fromDomain) && tagOk && domainOk) return route;
  }
  return routes.find((route) => route.enabled && route.isDefault);
}

function publicAttempts(attempts: Attempt[]): Record<string, unknown>[] {
  return attempts.map((attempt) => ({
    provider: attempt.providerId,
    status: attempt.status,
    retryable: attempt.retryable ?? false,
    error: attempt.error ?? null,
    provider_message_id: attempt.providerMessageId ?? null,
    duration_ms: attempt.durationMs,
  }));
}

function outcome(
  status: DeliverOutcome["status"],
  name: string,
  message: string,
  extra: Record<string, unknown> = {},
): DeliverOutcome {
  return { status, body: { statusCode: status, name, message, ...extra } };
}
