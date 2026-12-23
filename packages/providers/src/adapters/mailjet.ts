import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { basicAuth, compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  isSoft,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { people, probe, verified } from "./shared.ts";

/** https://dev.mailjet.com/email/guides/send-api-v31/ */
export const mailjet: ProviderAdapter = {
  id: "mailjet",
  async send(email, ctx) {
    const apiKey = ctx.secrets.apiKey;
    const apiSecret = ctx.secrets.apiSecret ?? "";
    if (!apiKey || !apiSecret) {
      throw new ProviderSendError(
        "Mailjet needs an API key and a secret key.",
        ctx.providerId,
        true,
        "auth",
      );
    }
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
        "https://api.mailjet.com",
        "/v3.1/send",
      ),
      headers: {
        authorization: basicAuth(apiKey, apiSecret),
        "content-type": "application/json",
      },
      body: {
        Messages: [
          compact({
            From: compact({ Email: from.email, Name: from.name }),
            To: people(email.to).map((person) =>
              compact({ Email: person.email, Name: person.name }),
            ),
            Cc: people(email.cc).map((person) =>
              compact({ Email: person.email, Name: person.name }),
            ),
            Bcc: people(email.bcc).map((person) =>
              compact({ Email: person.email, Name: person.name }),
            ),
            ReplyTo: email.replyTo
              ? compact({
                  Email: people([email.replyTo])[0]?.email,
                  Name: people([email.replyTo])[0]?.name,
                })
              : undefined,
            Subject: email.subject,
            HTMLPart: email.html,
            TextPart: email.text,
            Headers: Object.keys(email.headers).length
              ? email.headers
              : undefined,
            CustomID: email.tags[0]?.value,
            Attachments: email.attachments.map((attachment) => ({
              Filename: attachment.filename,
              ContentType: attachment.contentType ?? "application/octet-stream",
              Base64Content: attachment.content,
            })),
          }),
        ],
      },
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messages = asRecord(result.json).Messages;
    const message = asRecord(Array.isArray(messages) ? messages[0] : undefined);
    if (asString(message.Status) === "error") {
      throw new ProviderSendError(
        "Mailjet rejected the message.",
        ctx.providerId,
        false,
        "permanent",
        422,
      );
    }
    const to = Array.isArray(message.To) ? asRecord(message.To[0]) : {};
    const messageId = asString(to.MessageUUID) ?? asString(to.MessageID);
    if (!messageId)
      throw new ProviderSendError(
        "Mailjet did not return a message id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://dev.mailjet.com/openapi/openapi-mailjet/sender-addresses-and-domains/get_v3_sender
   * An account has at most 100 senders. A whole domain is listed as *@example.com.
   */
  async check(ctx) {
    const { json } = await probe(ctx, {
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.mailjet.com",
        "/v3/REST/sender?Status=Active&Limit=100",
      ),
      headers: {
        authorization: basicAuth(
          ctx.secrets.apiKey,
          ctx.secrets.apiSecret ?? "",
        ),
      },
    });
    return {
      domains: verified(
        asRecord(json).Data,
        "Email",
        ({ Status }) => Status === "Active",
      ).map((sender) => sender.replace(/^\*@/, "")),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const parsed = parseJson(input.rawBody);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const events = [];
    for (const item of items) {
      const body = asRecord(item);
      const name = asString(body.event);
      const email = asString(body.email);
      const providerMessageId =
        asString(body.MessageID) ?? asString(body.Message_GUID);
      const reason =
        asString(body.error) ?? asString(body.comment) ?? asString(body.url);
      const occurredAt = body.time
        ? new Date(Number(body.time) * 1000).toISOString()
        : undefined;
      if (name === "sent")
        events.push(
          event("delivered", {
            providerMessageId,
            email,
            occurredAt,
            suppress: false,
          }),
        );
      else if (name === "bounce" || name === "blocked") {
        const soft =
          isSoft(reason) ||
          (name === "blocked" && isSoft(asString(body.error_related_to)));
        events.push(
          event(soft ? "deferred" : "bounced", {
            providerMessageId,
            email,
            reason,
            occurredAt,
            suppress: !soft,
          }),
        );
      } else if (name === "spam")
        events.push(
          event("complained", { providerMessageId, email, reason, occurredAt }),
        );
      else if (name === "unsub")
        events.push(
          event("unsubscribed", {
            providerMessageId,
            email,
            reason,
            occurredAt,
          }),
        );
      else if (name === "open")
        events.push(
          event("opened", {
            providerMessageId,
            email,
            occurredAt,
            suppress: false,
          }),
        );
      else if (name === "click")
        events.push(
          event("clicked", {
            providerMessageId,
            email,
            reason,
            occurredAt,
            suppress: false,
          }),
        );
    }
    return events;
  },
};
