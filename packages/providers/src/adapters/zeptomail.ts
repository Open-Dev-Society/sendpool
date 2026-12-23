import {
  type NormalizedEvent,
  type ProviderAdapter,
  ProviderSendError,
  timingSafeEqualString,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  hmacBase64,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { people, requireKey } from "./shared.ts";

const mailbox = (address: string) => {
  const person = people([address])[0];
  return compact({ address: person?.email, name: person?.name });
};
const recipients = (addresses: string[]) =>
  addresses.map((address) => ({ email_address: mailbox(address) }));

/**
 * Zoho ZeptoMail, which Zoho now documents as Zoho CPaaS.
 * https://www.zoho.com/cpaas/help/api/email-sending.html
 * NOTE(unverified): only the US host is documented. Other data centres need the base URL.
 */
export const zeptomail: ProviderAdapter = {
  id: "zeptomail",
  async send(email, ctx) {
    // Zoho's console shows the key with its scheme in front.
    const key = requireKey(ctx).replace(/^Zoho-enczapikey\s+/i, "");
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://cpaas.zoho.com",
        "/v1.1/email",
      ),
      headers: {
        authorization: `Zoho-enczapikey ${key}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: compact({
        from: mailbox(email.from),
        to: recipients(email.to),
        cc: recipients(email.cc),
        bcc: recipients(email.bcc),
        reply_to: email.replyTo ? [mailbox(email.replyTo)] : undefined,
        subject: email.subject,
        htmlbody: email.html,
        textbody: email.text,
        mime_headers: Object.keys(email.headers).length
          ? email.headers
          : undefined,
        attachments: email.attachments.map((attachment) => ({
          name: attachment.filename,
          mime_type: attachment.contentType ?? "application/octet-stream",
          content: attachment.content,
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const id = asString(asRecord(result.json).request_id);
    if (!id)
      throw new ProviderSendError(
        "ZeptoMail did not return a request_id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: id };
  },
  /** producer-signature: ts=…;s=<url-encoded base64 HMAC-SHA256 of the body>;s-algorithm=… */
  async verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    const header = input.headers["producer-signature"];
    if (!secret || !header) return verifySharedSecret(input, secret);
    const encoded = /(?:^|;)\s*s\s*=\s*([^;]+)/.exec(header)?.[1]?.trim() ?? "";
    let signature: string;
    try {
      signature = decodeURIComponent(encoded);
    } catch {
      return false;
    }
    return timingSafeEqualString(
      signature,
      await hmacBase64("SHA-256", secret, input.rawBody),
    );
  },
  /** https://www.zoho.com/cpaas/help/webhooks.html */
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const list = (value: unknown) =>
      (Array.isArray(value) ? value : []).map(asRecord);
    return list(body.event_message).flatMap((message) => {
      // The same webhook can carry SMS, WhatsApp and voice, such as "sms_delivered".
      if (!message.email_info) return [];
      const to = list(asRecord(message.email_info).to);
      // Naming the first of several could suppress someone whose email arrived.
      const only = to.length === 1 ? asRecord(to[0]?.email_address) : {};
      return list(message.event_data).flatMap((data) => {
        const type = eventType(asString(data.object) ?? "");
        if (!type) return [];
        return list(data.details).map((details) =>
          event(type, {
            providerMessageId: asString(message.request_id),
            email:
              asString(details.bounced_recipient) ??
              asString(details.fblFrom) ??
              asString(only.address),
            reason:
              asString(details.clicked_link) ??
              asString(details.diagnostic_message) ??
              asString(details.reason),
            occurredAt: asString(details.time),
          }),
        );
      });
    });
  },
};

function eventType(name: string): NormalizedEvent["type"] | undefined {
  if (name === "softbounce") return "deferred";
  if (name === "hardbounce") return "bounced";
  if (name === "email_open") return "opened";
  if (name === "email_link_click") return "clicked";
  if (name === "fbl_complaint") return "complained";
  // NOTE(unverified): the docs describe a delivered event but never say what it is called.
  if (/deliver/i.test(name)) return "delivered";
  return undefined;
}
