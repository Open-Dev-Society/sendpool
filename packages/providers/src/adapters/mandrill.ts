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
} from "../webhook.ts";
import { people, probe, requireKey, verified } from "./shared.ts";

const EVENTS: Record<string, NormalizedEvent["type"]> = {
  delivered: "delivered",
  open: "opened",
  click: "clicked",
  deferral: "deferred",
  soft_bounce: "deferred",
  hard_bounce: "bounced",
  reject: "bounced",
  spam: "complained",
  unsub: "unsubscribed",
};

/**
 * Mailchimp Transactional.
 * https://mailchimp.com/developer/transactional/api/messages/send/
 * The answer has one entry, with its own id, per recipient. HTTP 200 can hold refusals.
 */
export const mandrill: ProviderAdapter = {
  id: "mandrill",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const from = people([email.from])[0];
    const recipients = (["to", "cc", "bcc"] as const).flatMap((type) =>
      people(email[type]).map((person) => compact({ ...person, type })),
    );
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://mandrillapp.com",
        "/api/1.4/messages/send",
      ),
      headers: { "content-type": "application/json" },
      body: {
        key,
        message: compact({
          from_email: from?.email,
          from_name: from?.name,
          to: recipients,
          subject: email.subject,
          html: email.html,
          text: email.text,
          // NOTE(unverified): the reference page lists no reply_to field, so it goes in as a header.
          headers: compact({ ...email.headers, "Reply-To": email.replyTo }),
          // Tags over 50 characters or with a leading underscore are an error.
          tags: email.tags
            .map((tag) => tag.value.slice(0, 50))
            .filter((tag) => !tag.startsWith("_")),
          attachments: email.attachments.map((attachment) => ({
            type: attachment.contentType ?? "application/octet-stream",
            name: attachment.filename,
            content: attachment.content,
          })),
          // Otherwise nobody sees who else was addressed. Bcc stays hidden.
          preserve_recipients: true,
        }),
      },
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const entries = Array.isArray(result.json) ? result.json.map(asRecord) : [];
    const refused = entries.filter(
      ({ status }) => status === "rejected" || status === "invalid",
    );
    const ids = entries
      .filter((entry) => !refused.includes(entry))
      .flatMap((entry) => asString(entry._id) ?? []);
    const [first] = ids;
    if (!first) {
      const reason = asString(refused[0]?.reject_reason);
      // The account's own state, not the message: another provider can still send it.
      const account = reason === "unsigned" || reason === "test-mode-limit";
      throw new ProviderSendError(
        refused.length
          ? `Mandrill rejected every recipient: ${reason ?? "invalid"}.`
          : "Mandrill did not return a message id.",
        ctx.providerId,
        account,
        account ? "retryable" : "permanent",
      );
    }
    return {
      providerMessageId: first,
      messageIds: ids,
      syntheticEvents: refused.map((entry) => {
        const reason = asString(entry.reject_reason) ?? "invalid";
        return event("bounced", {
          providerMessageId: asString(entry._id),
          email: asString(entry.email),
          reason: `rejected: ${reason}`,
          suppress: ["hard-bounce", "spam", "unsub", "invalid"].includes(
            reason,
          ),
        });
      }),
    };
  },
  /**
   * https://mailchimp.com/developer/transactional/api/senders/list-sender-domains/
   * https://mailchimp.com/developer/transactional/docs/fundamentals/ : a key limited to some
   * calls or IP addresses gets 401 as well, with another message.
   */
  async check(ctx) {
    const { json } = await probe(
      ctx,
      {
        url: endpoint(
          ctx.config.baseUrl,
          "https://mandrillapp.com",
          "/api/1.4/senders/domains",
        ),
        method: "POST",
        headers: { "content-type": "application/json" },
        body: { key: requireKey(ctx) },
      },
      ({ message }) => /invalid api key/i.test(message),
    );
    return {
      domains: verified(json, "domain", ({ valid_signing, verified_at }) =>
        Boolean(valid_signing && verified_at),
      ),
    };
  },
  /** Signs the webhook URL as typed at Mandrill, then the form's keys and values. */
  async verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    if (!secret) return true;
    const form = new URLSearchParams(input.rawBody);
    // Mandrill tests a new URL with an empty batch, signed with a fixed public key.
    if (form.get("mandrill_events") === "[]") return true;
    const url = ctx.config.webhookUrl?.trim();
    const signature = input.headers["x-mandrill-signature"];
    if (!url || !signature) return false;
    const signed = [...form.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .reduce((text, [name, value]) => text + name + value, url);
    return timingSafeEqualString(
      signature,
      await hmacBase64("SHA-1", secret, signed),
    );
  },
  parseWebhook(input) {
    const batch = parseJson(
      new URLSearchParams(input.rawBody).get("mandrill_events") ?? "",
    );
    return (Array.isArray(batch) ? batch : []).flatMap((item) => {
      const record = asRecord(item);
      const message = asRecord(record.msg);
      const name = asString(record.event) ?? "";
      const type = EVENTS[name];
      if (!type) return [];
      const ts = Number(record.ts);
      return event(type, {
        providerMessageId: asString(record._id) ?? asString(message._id),
        email: asString(message.email),
        reason:
          name === "click"
            ? asString(record.url)
            : (asString(message.diag) ?? asString(message.bounce_description)),
        occurredAt: ts ? new Date(ts * 1000).toISOString() : undefined,
        // "reject" covers Mandrill's own rules too, which say nothing about the address.
        ...(name === "reject" ? { suppress: false } : {}),
      });
    });
  },
};
