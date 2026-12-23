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
  verifySvix,
} from "../webhook.ts";
import { plan, probe, requireKey, verified } from "./shared.ts";

/** https://resend.com/docs/api-reference/emails/send-email */
export const resend: ProviderAdapter = {
  id: "resend",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(ctx.config.baseUrl, "https://api.resend.com", "/emails"),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...(ctx.idempotencyKey
          ? { "idempotency-key": ctx.idempotencyKey }
          : {}),
      },
      body: compact({
        from: email.from,
        to: email.to,
        cc: email.cc,
        bcc: email.bcc,
        reply_to: email.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: Object.keys(email.headers).length ? email.headers : undefined,
        tags: email.tags,
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          content_type: attachment.contentType,
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const id = asString(asRecord(result.json).id);
    if (!id)
      throw new ProviderSendError(
        "Resend did not return an id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: id };
  },
  /**
   * https://resend.com/docs/api-reference/domains/list-domains
   * https://resend.com/docs/api-reference/errors : a wrong key is "API key is invalid" with
   * 400 or 401. A sending-only key gets 401 "restricted to only send emails".
   * https://resend.com/docs/api-reference/rate-limit : every account's usage this month is in
   * one header, and only free plans get the daily one. Both are usage, not limits.
   */
  async check(ctx) {
    const { json, headers } = await probe(
      ctx,
      {
        url: endpoint(
          ctx.config.baseUrl,
          "https://api.resend.com",
          "/domains?limit=100",
        ),
        headers: { authorization: `Bearer ${requireKey(ctx)}` },
      },
      ({ message }) => /api key is invalid/i.test(message),
    );
    return {
      domains: verified(
        asRecord(json).data,
        "name",
        ({ status }) => status === "verified",
      ),
      plan: plan({
        free: headers.has("x-resend-daily-quota")
          ? true
          : headers.has("x-resend-monthly-quota")
            ? false
            : undefined,
      }),
    };
  },
  async verifyWebhook(input, ctx) {
    if (!ctx.secrets.webhookSecret) return true;
    return verifySvix(input, ctx.secrets.webhookSecret, ctx.now);
  },
  /**
   * https://resend.com/docs/webhooks/event-types
   * https://resend.com/docs/dashboard/emails/email-bounces : a bounce is Permanent, Transient
   * (called Temporary on the webhook's page) or Undetermined.
   */
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const data = asRecord(body.data);
    const bounce = asRecord(data.bounce);
    const bounceType = asString(bounce.type);
    let type = resendEvents.get(asString(body.type));
    if (!type) return [];
    if (bounceType === "Transient" || bounceType === "Temporary")
      type = "deferred";
    // "failed" is a quota, key or domain problem: the email is lost, the address is fine.
    const unproven =
      body.type === "email.failed" || bounceType === "Undetermined";
    const reason =
      asString(bounce.message) ??
      asString(asRecord(data.failed).reason) ??
      asString(asRecord(data.suppressed).message) ??
      asString(asRecord(data.click).link);
    // `to` lists every address the event is about.
    return (Array.isArray(data.to) ? data.to : [data.to]).map((to) =>
      event(type, {
        providerMessageId: asString(data.email_id),
        email: asString(to),
        reason,
        occurredAt: asString(body.created_at),
        suppress: unproven ? false : undefined,
      }),
    );
  },
};

const resendEvents = eventMap({
  "email.delivered": "delivered",
  "email.delivery_delayed": "deferred",
  "email.bounced": "bounced",
  "email.suppressed": "bounced",
  "email.failed": "bounced",
  "email.complained": "complained",
  "email.opened": "opened",
  "email.clicked": "clicked",
});
