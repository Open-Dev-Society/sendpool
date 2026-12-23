import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { people, probe, requireKey } from "./shared.ts";

/**
 * https://docs.useplunk.com/api-reference/public-api/sendEmail
 * Base URL https://next-api.useplunk.com — the docs moved off api.useplunk.com.
 * `body` is HTML. Plunk derives the text part. A plain-text-only message is sent as the body.
 * NOTE(unverified): attachment object keys follow the docs' description (base64 content) and were
 * not copied from a full schema sample. Webhook event names were not replayed live.
 */
export const plunk: ProviderAdapter = {
  id: "plunk",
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
    if (email.cc.length > 0 || email.bcc.length > 0) {
      throw new ProviderSendError(
        "Plunk's documented send API takes recipients on `to` only. Refusing to fold cc or bcc into that list.",
        ctx.providerId,
        true,
        "permanent",
      );
    }
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://next-api.useplunk.com",
        "/v1/send",
      ),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: compact({
        to:
          email.to.length + email.cc.length + email.bcc.length === 1
            ? people([...email.to, ...email.cc, ...email.bcc])[0]?.email
            : [...email.to, ...email.cc, ...email.bcc],
        subject: email.subject,
        body: email.html ?? email.text,
        from: from.name ? { name: from.name, email: from.email } : from.email,
        reply: email.replyTo ? people([email.replyTo])[0]?.email : undefined,
        headers: Object.keys(email.headers).length ? email.headers : undefined,
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          type: attachment.contentType,
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const body = asRecord(result.json);
    if (body.success === false) {
      const error = asRecord(body.error);
      const message = asString(error.message) ?? "Plunk rejected the message.";
      const quota = /quota|credit|limit|402/i.test(message);
      throw new ProviderSendError(
        message,
        ctx.providerId,
        quota,
        quota ? "retryable" : "permanent",
        quota ? 402 : 422,
      );
    }
    const list = asRecord(body.data).emails;
    const ids = (Array.isArray(list) ? list : []).flatMap((item) => {
      const id = asString(asRecord(item).email);
      return id ? [id] : [];
    });
    const messageId = ids[0];
    if (!messageId)
      throw new ProviderSendError(
        "Plunk did not return an email id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId, messageIds: ids };
  },
  /**
   * https://docs.useplunk.com/api-reference/public-api/verifyEmail
   * Looks at an address without mailing it. https://docs.useplunk.com/api-keys : it "reads no
   * project data" and any secret key may call it, while lists refuse a sending-only key.
   */
  async check(ctx) {
    await probe(ctx, {
      url: endpoint(
        ctx.config.baseUrl,
        "https://next-api.useplunk.com",
        "/v1/verify",
      ),
      method: "POST",
      headers: {
        authorization: `Bearer ${requireKey(ctx)}`,
        "content-type": "application/json",
      },
      body: { email: "user@example.com" },
    });
    return {};
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const nested = asRecord(body.event);
    const name =
      asString(body.event) ??
      asString(body.type) ??
      asString(nested.type) ??
      asString(nested.event);
    const data = Object.keys(asRecord(body.data)).length
      ? asRecord(body.data)
      : nested;
    const email =
      asString(data.email) ?? asString(asRecord(data.contact).email);
    const providerMessageId =
      asString(data.emailId) ??
      asString(data.email_id) ??
      asString(nested.emailId);
    const reason = asString(data.reason);
    if (!name) return [];
    if (name === "email.delivered" || name === "email.delivery")
      return [
        event("delivered", { providerMessageId, email, suppress: false }),
      ];
    if (name === "email.open" || name === "email.opened")
      return [event("opened", { providerMessageId, email, suppress: false })];
    if (name === "email.click" || name === "email.clicked")
      return [event("clicked", { providerMessageId, email, suppress: false })];
    if (name === "email.bounce" || name === "email.bounced")
      return [event("bounced", { providerMessageId, email, reason })];
    if (name === "email.complained" || name === "email.spam")
      return [event("complained", { providerMessageId, email, reason })];
    if (name === "email.unsubscribed" || name === "contact.unsubscribed")
      return [event("unsubscribed", { providerMessageId, email, reason })];
    return [];
  },
};
