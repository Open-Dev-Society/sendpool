import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  firstString,
  isSoft,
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
    return verifySvix(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const type = asString(body.type) ?? "";
    const data = asRecord(body.data);
    const mapped: Record<
      string,
      "delivered" | "bounced" | "complained" | "opened" | "clicked" | "deferred"
    > = {
      "email.delivered": "delivered",
      "email.bounced": "bounced",
      "email.complained": "complained",
      "email.opened": "opened",
      "email.clicked": "clicked",
      "email.delivery_delayed": "deferred",
    };
    const eventType = mapped[type];
    if (!eventType) return [];
    const bounce = asRecord(data.bounce);
    const soft =
      isSoft(asString(bounce.type)) || isSoft(asString(bounce.subType));
    return [
      event(eventType === "bounced" && soft ? "deferred" : eventType, {
        providerMessageId: asString(data.email_id),
        email: firstString(data.to),
        reason: asString(bounce.message) ?? asString(asRecord(data.click).link),
        occurredAt: asString(body.created_at),
        suppress:
          eventType === "complained" || (eventType === "bounced" && !soft),
      }),
    ];
  },
};
