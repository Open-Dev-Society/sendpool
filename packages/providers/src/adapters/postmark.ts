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
  /**
   * https://postmarkapp.com/developer/webhooks/webhooks-overview
   * https://postmarkapp.com/developer/webhooks/subscription-change-webhook
   */
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const record = asString(body.RecordType);
    const kind =
      record === "Bounce"
        ? asString(body.Type)
        : record === "SubscriptionChange"
          ? body.SuppressSending === true && asString(body.SuppressionReason)
          : record;
    const type = postmarkEvents.get(kind || undefined);
    if (!type) return [];
    return [
      event(type, {
        providerMessageId: asString(body.MessageID),
        email: asString(body.Email) ?? asString(body.Recipient),
        reason:
          asString(body.Description) ??
          asString(body.SuppressionReason) ??
          asString(body.OriginalLink),
        occurredAt:
          asString(body.BouncedAt) ??
          asString(body.DeliveredAt) ??
          asString(body.ReceivedAt) ??
          asString(body.ChangedAt),
        suppress: type === "bounced" ? postmarkHard.has(kind || "") : undefined,
      }),
    ];
  },
};

/**
 * Record types, bounce types and suppression reasons share no name with two meanings.
 * https://postmarkapp.com/developer/api/bounce-api#bounce-types : the types left out aren't
 * failures, such as AutoResponder, AddressChange or Subscribe.
 */
const postmarkEvents = eventMap({
  Delivery: "delivered",
  Open: "opened",
  Click: "clicked",
  SpamComplaint: "complained",
  ManualSuppression: "unsubscribed",
  Unsubscribe: "unsubscribed",
  Transient: "deferred",
  SoftBounce: "deferred",
  DnsError: "deferred",
  HardBounce: "bounced",
  BadEmailAddress: "bounced",
  ManuallyDeactivated: "bounced",
  Unconfirmed: "bounced",
  SpamNotification: "bounced",
  Blocked: "bounced",
  DMARCPolicy: "bounced",
  SMTPApiError: "bounced",
  TemplateRenderingFailed: "bounced",
  Unknown: "bounced",
});

/** The bounces that are about the address. The others are about the message or the sender. */
const postmarkHard = new Set([
  "HardBounce",
  "BadEmailAddress",
  "ManuallyDeactivated",
]);
