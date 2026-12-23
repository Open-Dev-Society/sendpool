import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { basicAuth, compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  eventMap,
  parseJson,
  unixTime,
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
    // Every recipient has its own MessageID, and webhooks name only that one, never MessageUUID.
    const messageIds = [message.To, message.Cc, message.Bcc]
      .flatMap((list) => (Array.isArray(list) ? list : []))
      .flatMap((item) => mailjetId(asRecord(item)) ?? []);
    const messageId = messageIds[0];
    if (!messageId)
      throw new ProviderSendError(
        "Mailjet did not return a message id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId, messageIds };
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
  /**
   * https://dev.mailjet.com/docs/email-api/webhooks/event-types
   * One event, or an array of them when "Group events" is on.
   */
  parseWebhook(input) {
    // MessageID is a number too big for JSON.parse to keep exactly, so it is read as text.
    const parsed = parseJson(
      input.rawBody.replace(/("MessageID"\s*:\s*)(\d+)/g, '$1"$2"'),
    );
    return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((item) => {
      const body = asRecord(item);
      const name = asString(body.event);
      let type = mailjetEvents.get(name);
      if (!type) return [];
      if (name === "bounce" && body.hard_bounce !== true) type = "deferred";
      const error = asString(body.error);
      return [
        event(type, {
          providerMessageId: asString(body.MessageID),
          email: asString(body.email),
          reason:
            [error, asString(body.comment)].filter(Boolean).join(": ") ||
            asString(body.url),
          occurredAt: unixTime(body.time),
          suppress:
            name === "blocked" ? goneAddress.has(error ?? "") : undefined,
        }),
      ];
    });
  },
};

const mailjetEvents = eventMap({
  sent: "delivered",
  bounce: "bounced",
  blocked: "bounced",
  spam: "complained",
  unsub: "unsubscribed",
  open: "opened",
  click: "clicked",
});

/**
 * https://dev.mailjet.com/docs/email-api/webhooks/values-for-errors
 * What makes a "blocked" event about the address. The rest is about the content, the sender,
 * Mailjet itself, or something that passes.
 */
const goneAddress = new Set([
  "user unknown",
  "mailbox inactive",
  "blacklisted",
  "spam reporter",
  "invalid domain",
]);

/** MessageHref ends in the same id as MessageID, but as text, so with every digit. */
function mailjetId(recipient: Record<string, unknown>): string | undefined {
  return (
    /\/message\/(\d+)$/.exec(asString(recipient.MessageHref) ?? "")?.[1] ??
    asString(recipient.MessageID)
  );
}
