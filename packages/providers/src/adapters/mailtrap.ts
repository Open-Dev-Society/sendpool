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
import { people, probe, requireKey, verified } from "./shared.ts";

/**
 * https://docs.mailtrap.io/developers/email-sending/transactional/send-transactional-email
 * Transactional stream: POST https://send.api.mailtrap.io/api/send
 * The docs page also names an Api-Token header; the published curl example uses Authorization: Bearer.
 * This adapter sends Bearer. Set baseUrl to https://bulk.api.mailtrap.io to use the bulk stream.
 * NOTE(unverified): webhook event names follow Mailtrap's sending webhooks and were not replayed live.
 */
export const mailtrap: ProviderAdapter = {
  id: "mailtrap",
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
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://send.api.mailtrap.io",
        "/api/send",
      ),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: compact({
        from: compact({ email: from.email, name: from.name }),
        to: people(email.to).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        cc: people(email.cc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        bcc: people(email.bcc).map((person) =>
          compact({ email: person.email, name: person.name }),
        ),
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: Object.keys(email.headers).length ? email.headers : undefined,
        category: email.tags[0]?.value,
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          type: attachment.contentType,
          disposition: "attachment",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const body = asRecord(result.json);
    const ids = Array.isArray(body.message_ids)
      ? body.message_ids
          .map((id) => asString(id))
          .filter((id): id is string => Boolean(id))
      : [];
    const messageId = ids[0];
    if (!messageId)
      throw new ProviderSendError(
        "Mailtrap did not return message_ids.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId, messageIds: ids };
  },
  /**
   * https://docs.mailtrap.io/developers/email-sending/domains/list-domains
   * Mailtrap's own sending hosts don't serve this, only mailtrap.io does.
   */
  async check(ctx) {
    const { baseUrl = "" } = ctx.config;
    const { json } = await probe(ctx, {
      url: endpoint(
        /^https:\/\/(send|bulk)\.api\.mailtrap\.io\/?$/.test(baseUrl.trim())
          ? undefined
          : baseUrl,
        "https://mailtrap.io",
        "/api/domains",
      ),
      headers: { authorization: `Bearer ${requireKey(ctx)}` },
    });
    return {
      domains: verified(
        asRecord(json).data,
        "domain_name",
        ({ dns_verified, compliance_status }) =>
          dns_verified === true && compliance_status === "compliant",
      ),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const items = Array.isArray(body.events)
      ? body.events
      : Array.isArray(parseJson(input.rawBody))
        ? (parseJson(input.rawBody) as unknown[])
        : [body];
    const events = [];
    for (const item of items) {
      const record = asRecord(item);
      const name = asString(record.event);
      const email = asString(record.email);
      const providerMessageId = asString(record.message_id);
      const reason = asString(record.reason) ?? asString(record.response);
      if (name === "delivery" || name === "delivered")
        events.push(
          event("delivered", { providerMessageId, email, suppress: false }),
        );
      else if (
        name === "bounce" ||
        name === "reject" ||
        name === "suspension"
      ) {
        events.push(event("bounced", { providerMessageId, email, reason }));
      } else if (name === "soft_bounce")
        events.push(
          event("deferred", {
            providerMessageId,
            email,
            reason,
            suppress: false,
          }),
        );
      else if (name === "spam" || name === "complaint")
        events.push(event("complained", { providerMessageId, email, reason }));
      else if (name === "unsubscribe")
        events.push(
          event("unsubscribed", { providerMessageId, email, reason }),
        );
      else if (name === "open")
        events.push(
          event("opened", { providerMessageId, email, suppress: false }),
        );
      else if (name === "click")
        events.push(
          event("clicked", {
            providerMessageId,
            email,
            reason: asString(record.url),
            suppress: false,
          }),
        );
    }
    return events;
  },
};
