import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  bareId,
  event,
  eventMap,
  parseJson,
  unixTime,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/** https://developers.brevo.com/reference/sendtransacemail */
export const brevo: ProviderAdapter = {
  id: "brevo",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const sender = people([email.from])[0];
    if (!sender)
      throw new ProviderSendError(
        "from is required.",
        ctx.providerId,
        false,
        "permanent",
      );
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.brevo.com",
        "/v3/smtp/email",
      ),
      headers: {
        "api-key": key,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: compact({
        sender: compact({ email: sender.email, name: sender.name }),
        to: people(email.to).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        cc: people(email.cc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        bcc: people(email.bcc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        replyTo: email.replyTo
          ? compact({
              email: people([email.replyTo])[0]?.email,
              name: people([email.replyTo])[0]?.name,
            })
          : undefined,
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
        headers: compact({
          ...email.headers,
          ...(ctx.idempotencyKey ? { IdempotencyKey: ctx.idempotencyKey } : {}),
        }),
        tags: email.tags.map((tag) => tag.value),
        attachment: email.attachments.map((attachment) => ({
          name: attachment.filename,
          content: attachment.content,
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messageId = bareId(asRecord(result.json).messageId);
    if (!messageId)
      throw new ProviderSendError(
        "Brevo did not return a messageId.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://developers.brevo.com/reference/get-domains
   * A wrong key gets 401 "Key not found". So does a valid key used from an IP address Brevo
   * doesn't know, with another message.
   */
  async check(ctx) {
    const headers = { "api-key": requireKey(ctx), accept: "application/json" };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.brevo.com", path);
    const [{ json }, account] = await Promise.all([
      probe(ctx, { url: url("/v3/senders/domains"), headers }, ({ message }) =>
        /key not found/i.test(message),
      ),
      extra(ctx, { url: url("/v3/account"), headers }),
    ]);
    // https://developers.brevo.com/reference/get-account : `credits` is what is left, not a limit.
    const { plan: plans } = asRecord(account);
    const types = (Array.isArray(plans) ? plans : []).map(
      (item) => asRecord(item).type,
    );
    const paid = types.includes("subscription") || types.includes("payAsYouGo");
    return {
      domains: verified(
        asRecord(json).domains,
        "domain_name",
        (domain) => domain.verified === true && domain.authenticated === true,
      ),
      plan: plan({
        free: paid ? false : types.includes("free") ? true : undefined,
      }),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  /**
   * https://developers.brevo.com/docs/transactional-webhooks
   * The payload says hard_bounce where the call that registers a webhook says hardBounce, so
   * both are read. The Message-ID comes with angle brackets on one docs page and without on
   * another. "blocked" means Brevo refused an address that hard bounced, complained or
   * unsubscribed before: https://help.brevo.com/hc/en-us/articles/115000188150
   */
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const type = brevoEvents.get(asString(body.event));
    if (!type) return [];
    return [
      event(type, {
        providerMessageId: bareId(body["message-id"]),
        email: asString(body.email),
        reason: asString(body.reason) ?? asString(body.link),
        occurredAt: unixTime(body.ts_event),
      }),
    ];
  },
};

const brevoEvents = eventMap({
  delivered: "delivered",
  opened: "opened",
  unique_opened: "opened",
  uniqueOpened: "opened",
  click: "clicked",
  deferred: "deferred",
  soft_bounce: "deferred",
  softBounce: "deferred",
  hard_bounce: "bounced",
  hardBounce: "bounced",
  invalid_email: "bounced",
  invalid: "bounced",
  blocked: "bounced",
  spam: "complained",
  unsubscribed: "unsubscribed",
});
