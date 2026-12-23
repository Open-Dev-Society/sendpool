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
  unixTime,
  verifyHmacHex,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://docs.mailtrap.io/developers/email-sending/transactional/send-transactional-email
 * Transactional stream: POST https://send.api.mailtrap.io/api/send
 * The docs page also names an Api-Token header; the published curl example uses Authorization: Bearer.
 * This adapter sends Bearer. Set baseUrl to https://bulk.api.mailtrap.io to use the bulk stream.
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
    const own = /^https:\/\/(send|bulk)\.api\.mailtrap\.io\/?$/;
    const headers = { authorization: `Bearer ${requireKey(ctx)}` };
    const url = (path: string) =>
      endpoint(
        own.test(baseUrl.trim()) ? undefined : baseUrl,
        "https://mailtrap.io",
        path,
      );
    const [{ json }, usage] = await Promise.all([
      probe(ctx, { url: url("/api/domains"), headers }),
      extra(ctx, { url: url("/api/billing/usage"), headers }),
    ]);
    // https://docs.mailtrap.io/developers/account-management/billing/get-current-billing-cycle-usage
    const { billing, sending } = asRecord(usage);
    const { cycle_start, cycle_end } = asRecord(billing);
    const days =
      (Date.parse(String(cycle_end)) - Date.parse(String(cycle_start))) /
      86_400_000;
    const sent = asRecord(
      asRecord(asRecord(sending).usage).sent_messages_count,
    );
    const { name } = asRecord(asRecord(sending).plan);
    return {
      domains: verified(
        asRecord(json).data,
        "domain_name",
        ({ dns_verified, compliance_status }) =>
          dns_verified === true && compliance_status === "compliant",
      ),
      plan: plan({
        // Plans go by name here. Only this one says outright what it costs.
        free: /^free( plan)?$/i.test(String(name)) ? true : undefined,
        monthly: days >= 27 && days <= 32 ? sent.limit : undefined,
      }),
    };
  },
  /**
   * https://docs.mailtrap.io/general/webhooks : every request carries the hex HMAC of its body.
   * The page also offers a password in the URL, so either proves the secret.
   */
  async verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    if (secret && (await verifyHmacHex(input, "mailtrap-signature", secret)))
      return true;
    return verifySharedSecret(input, secret);
  },
  /** The body is { "events": [...] }, or one event a line with the JSON Lines format. */
  parseWebhook(input) {
    const whole = asRecord(parseJson(input.rawBody)).events;
    const items = Array.isArray(whole)
      ? whole
      : input.rawBody.split("\n").map(parseJson);
    return items.map(asRecord).flatMap((record) => {
      const name = asString(record.event);
      const type = mailtrapEvents.get(name);
      if (!type) return [];
      const reason = asString(record.reason) ?? asString(record.response);
      return [
        event(type, {
          providerMessageId: asString(record.message_id),
          email: asString(record.email),
          reason: reason ?? asString(record.url),
          occurredAt: unixTime(record.timestamp),
          // Suspended: the account is over its limit. Rejected: often the account too.
          suppress:
            name === "suspension" || name === "reject"
              ? /^recipient in suppression list/i.test(reason ?? "")
              : undefined,
        }),
      ];
    });
  },
};

/** The API that registers a webhook says soft_bounce and spam_complaint for the same events. */
const mailtrapEvents = eventMap({
  delivery: "delivered",
  "soft bounce": "deferred",
  soft_bounce: "deferred",
  bounce: "bounced",
  suspension: "bounced",
  reject: "bounced",
  spam: "complained",
  spam_complaint: "complained",
  unsubscribe: "unsubscribed",
  open: "opened",
  click: "clicked",
});
