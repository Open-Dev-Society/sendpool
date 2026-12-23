import {
  type ProviderAdapter,
  ProviderSendError,
  base64ToBytes,
} from "@opendevsociety/sendpool-core";
import { parseAddress } from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  isSoft,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://elasticemail.com/developers/api-documentation/rest-api
 * POST https://api.elasticemail.com/v4/emails/transactional with header x-elasticemail-apikey.
 * NOTE(unverified): webhook status strings vary between Elastic Email v2 and v4. The parser below
 * follows the status names on the current REST docs (Sent, Opened, Clicked, Unsubscribed, Complaint, Error)
 * and was not replayed from a live account. "Sent" is ignored because it is acceptance, not delivery.
 */
export const elasticemail: ProviderAdapter = {
  id: "elasticemail",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const bodyParts = [
      email.html
        ? { ContentType: "HTML", Content: email.html, Charset: "UTF-8" }
        : undefined,
      email.text
        ? { ContentType: "PlainText", Content: email.text, Charset: "UTF-8" }
        : undefined,
    ].filter((part) => part !== undefined);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.elasticemail.com",
        "/v4/emails/transactional",
      ),
      headers: {
        "x-elasticemail-apikey": key,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: compact({
        Recipients: compact({
          To: email.to.map((address) => parseAddress(address).email),
          CC: email.cc.map((address) => parseAddress(address).email),
          BCC: email.bcc.map((address) => parseAddress(address).email),
        }),
        Content: compact({
          From: email.from,
          ReplyTo: email.replyTo,
          Subject: email.subject,
          Body: bodyParts,
          Headers: Object.keys(email.headers).length
            ? email.headers
            : undefined,
          Attachments: email.attachments.map((attachment) => ({
            Name: attachment.filename,
            ContentType: attachment.contentType ?? "application/octet-stream",
            BinaryContent: attachment.content,
            Size: safeSize(attachment.content),
          })),
        }),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    }).catch((error: unknown) => {
      // Elastic Email answers a wrong or expired key with 400, not 401.
      if (
        error instanceof ProviderSendError &&
        error.status === 400 &&
        /api ?key/i.test(error.message)
      )
        throw new ProviderSendError(
          error.message,
          ctx.providerId,
          true,
          "auth",
          400,
        );
      throw error;
    });
    const body = asRecord(result.json);
    const messageId = asString(body.MessageID) ?? asString(body.TransactionID);
    if (!messageId)
      throw new ProviderSendError(
        "Elastic Email did not return a MessageID.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://api.elasticemail.com/public/v4/swagger (GET /domains)
   * https://elasticemail.com/developers/api-documentation/rest-api : a wrong key and one
   * without the ViewSettings access level both get 400, "APIKey Expired" and "Access Denied."
   */
  async check(ctx) {
    const headers = {
      "x-elasticemail-apikey": requireKey(ctx),
      accept: "application/json",
    };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.elasticemail.com", path);
    const [{ json }, account] = await Promise.all([
      probe(ctx, { url: url("/v4/domains"), headers }, ({ message }) =>
        /api ?key expired/i.test(message),
      ),
      extra(ctx, { url: url("/v4/account"), headers }),
    ]);
    return {
      domains: verified(
        json,
        "Domain",
        ({ Spf, Dkim }) => Spf === true && Dkim === true,
      ),
      plan: plan({ daily: asRecord(asRecord(account).Sending).DailySendLimit }),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const status = (
      asString(body.status) ??
      asString(body.Status) ??
      ""
    ).toLowerCase();
    const email = asString(body.to) ?? asString(body.To);
    const providerMessageId =
      asString(body.messageid) ??
      asString(body.MessageID) ??
      asString(body.transaction);
    const reason =
      asString(body.category) ??
      asString(body.Category) ??
      asString(body.message);
    if (status === "opened")
      return [
        event("opened", { providerMessageId, email, reason, suppress: false }),
      ];
    if (status === "clicked")
      return [
        event("clicked", { providerMessageId, email, reason, suppress: false }),
      ];
    if (status === "unsubscribed")
      return [event("unsubscribed", { providerMessageId, email, reason })];
    if (status === "complaint" || status === "abusereport")
      return [event("complained", { providerMessageId, email, reason })];
    if (status === "bounce" || status === "error" || status === "failed") {
      const soft = isSoft(reason);
      return [
        event(soft ? "deferred" : "bounced", {
          providerMessageId,
          email,
          reason,
          suppress: !soft,
        }),
      ];
    }
    return [];
  },
};

function safeSize(content: string): number {
  try {
    return base64ToBytes(content).length;
  } catch {
    return 0;
  }
}
