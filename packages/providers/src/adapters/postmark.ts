import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  isSoft,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { probe, requireKey } from "./shared.ts";

/** https://postmarkapp.com/developer/api/email-api */
export const postmark: ProviderAdapter = {
  id: "postmark",
  async send(email, ctx) {
    const token = requireKey(ctx);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.postmarkapp.com",
        "/email",
      ),
      headers: {
        "x-postmark-server-token": token,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: compact({
        From: email.from,
        To: email.to.join(", "),
        Cc: email.cc.join(", ") || undefined,
        Bcc: email.bcc.join(", ") || undefined,
        Subject: email.subject,
        HtmlBody: email.html,
        TextBody: email.text,
        ReplyTo: email.replyTo,
        MessageStream: ctx.config.messageStream || "outbound",
        Tag: email.tags[0]?.value,
        Headers: Object.entries(email.headers).map(([Name, Value]) => ({
          Name,
          Value,
        })),
        Attachments: email.attachments.map((attachment) => ({
          Name: attachment.filename,
          Content: attachment.content,
          ContentType: attachment.contentType ?? "application/octet-stream",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const body = asRecord(result.json);
    const errorCode = Number(body.ErrorCode ?? 0);
    if (errorCode !== 0) {
      const retryable = errorCode === 429;
      throw new ProviderSendError(
        asString(body.Message) ?? "Postmark rejected the message.",
        ctx.providerId,
        retryable,
        retryable ? "retryable" : "permanent",
        retryable ? 429 : 422,
      );
    }
    const messageId = asString(body.MessageID);
    if (!messageId)
      throw new ProviderSendError(
        "Postmark did not return a MessageID.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://postmarkapp.com/developer/api/server-api
   * Listing domains needs the account token, which Sendpool never asks for.
   */
  async check(ctx) {
    await probe(ctx, {
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.postmarkapp.com",
        "/server",
      ),
      headers: {
        "x-postmark-server-token": requireKey(ctx),
        accept: "application/json",
      },
    });
    return {};
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const record = asString(body.RecordType);
    const providerMessageId = asString(body.MessageID);
    const email = asString(body.Email) ?? asString(body.Recipient);
    const occurredAt =
      asString(body.BouncedAt) ??
      asString(body.DeliveredAt) ??
      asString(body.ReceivedAt);
    if (record === "Delivery")
      return [
        event("delivered", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (record === "Bounce") {
      const bounceType = asString(body.Type);
      const soft = isSoft(bounceType);
      return [
        event(soft ? "deferred" : "bounced", {
          providerMessageId,
          email,
          reason: asString(body.Description) ?? bounceType,
          occurredAt,
          suppress: !soft,
        }),
      ];
    }
    if (record === "SpamComplaint") {
      return [
        event("complained", {
          providerMessageId,
          email,
          reason: asString(body.Name),
          occurredAt,
        }),
      ];
    }
    if (record === "Open")
      return [
        event("opened", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (record === "Click") {
      return [
        event("clicked", {
          providerMessageId,
          email,
          reason: asString(body.OriginalLink),
          occurredAt,
          suppress: false,
        }),
      ];
    }
    if (record === "SubscriptionChange" && body.SuppressSending === true) {
      return [
        event("unsubscribed", {
          providerMessageId,
          email,
          reason: asString(body.SuppressionReason),
          occurredAt,
        }),
      ];
    }
    return [];
  },
};
