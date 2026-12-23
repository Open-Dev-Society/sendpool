import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  eventMap,
  parseJson,
  verifyHmacHex,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://developers.mailersend.com/api/v1/email
 * A successful send is HTTP 202 with an x-message-id header and an empty body.
 */
export const mailersend: ProviderAdapter = {
  id: "mailersend",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const from = people([email.from])[0];
    if (!from)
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
        "https://api.mailersend.com",
        "/v1/email",
      ),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: compact({
        from: compact({ email: from.email, name: from.name }),
        to: people(email.to).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        cc: people(email.cc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        bcc: people(email.bcc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        reply_to: email.replyTo
          ? compact({
              email: people([email.replyTo])[0]?.email,
              name: people([email.replyTo])[0]?.name,
            })
          : undefined,
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: email.tags.map((tag) => tag.value),
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          disposition: "attachment",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messageId = result.headers.get("x-message-id");
    if (!messageId)
      throw new ProviderSendError(
        "MailerSend did not return x-message-id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /** https://developers.mailersend.com/api/v1/domains : 403 is a token without that permission. */
  async check(ctx) {
    const headers = {
      authorization: `Bearer ${requireKey(ctx)}`,
      accept: "application/json",
    };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.mailersend.com", path);
    const [{ json }, account] = await Promise.all([
      probe(ctx, { url: url("/v1/domains?limit=100"), headers }),
      extra(ctx, { url: url("/v1/account"), headers }),
    ]);
    // https://developers.mailersend.com/api/v1/account/account : before approval, the limit is
    // for the account's whole life. "hobby" and "sandbox" are neither plainly free nor paid.
    const { plan_type, status, emails } = asRecord(asRecord(account).data);
    const paid = ["starter", "professional", "enterprise"];
    return {
      domains: verified(
        asRecord(json).data,
        "name",
        ({ is_verified }) => is_verified === true,
      ),
      plan: plan({
        free:
          plan_type === "free"
            ? true
            : paid.includes(String(plan_type))
              ? false
              : undefined,
        monthly: status === "approved" ? asRecord(emails).limit : undefined,
      }),
    };
  },
  /**
   * https://developers.mailersend.com/api/v1/account/webhooks : "Signature" is the hex HMAC of
   * the body. A webhook can only be saved if its test request gets a 2xx, and that one is signed
   * with a secret printed in the docs. It never becomes an event, so it may pass.
   */
  async verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    if (!secret) return true;
    if (await verifyHmacHex(input, "signature", secret)) return true;
    if (asRecord(parseJson(input.rawBody)).type === "webhook.test")
      return verifyHmacHex(
        input,
        "signature",
        "test_Am3L1GuOIc4blLUuHqAPxxwkZaJyEk8G",
      );
    return verifySharedSecret(input, secret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const name = asString(body.type);
    const type = mailersendEvents.get(name);
    if (!type) return [];
    const data = asRecord(body.data);
    const meta = asRecord(data.meta);
    return [
      event(type, {
        // x-message-id on the send. data.email_id is another id, one per recipient.
        providerMessageId: asString(data.message_id),
        email: asString(data.recipient),
        reason:
          asString(meta.bounce_reason) ??
          asString(meta.suppression_reason) ??
          asString(meta.unsubscribe_reason) ??
          asString(meta.url),
        occurredAt: asString(body.created_at),
        // "on_hold" is a pause. The other reasons are an earlier bounce, complaint or unsubscribe.
        suppress:
          name === "activity.suppressed"
            ? [
                "hard_bounced",
                "spam_complained",
                "unsubscribed",
                "blocklisted",
              ].includes(asString(meta.suppression_reason) ?? "")
            : undefined,
      }),
    ];
  },
};

const mailersendEvents = eventMap({
  "activity.delivered": "delivered",
  "activity.soft_bounced": "deferred",
  "activity.deferred": "deferred",
  "activity.hard_bounced": "bounced",
  "activity.suppressed": "bounced",
  "activity.spam_complaint": "complained",
  "activity.unsubscribed": "unsubscribed",
  "activity.opened": "opened",
  "activity.opened_unique": "opened",
  "activity.clicked": "clicked",
  "activity.clicked_unique": "clicked",
});
