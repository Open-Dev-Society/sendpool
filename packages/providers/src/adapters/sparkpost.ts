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
  verifySharedSecret,
} from "../webhook.ts";
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/** https://developers.sparkpost.com/api/webhooks/#header-webhook-event-types */
const sparkpostEvents = eventMap({
  delivery: "delivered",
  delay: "deferred",
  bounce: "bounced",
  out_of_band: "bounced",
  policy_rejection: "bounced",
  generation_failure: "bounced",
  generation_rejection: "bounced",
  spam_complaint: "complained",
  open: "opened",
  click: "clicked",
  list_unsubscribe: "unsubscribed",
  link_unsubscribe: "unsubscribed",
});

/**
 * https://docs.sparkpost.com/docs/deliverability/bounce-classification-codes/
 * Its "Hard" codes: invalid recipient, no recipient, and an unsubscribe request.
 */
const HARD = ["10", "30", "90"];
/** Its "Soft" codes, but for 60, an out-of-office reply. */
const SOFT = ["20", "21", "22", "23", "24", "40", "70", "100"];

/**
 * SparkPost runs its template language over the whole message. Two braces in a row would be
 * evaluated, so each one becomes the documented macro that prints it.
 * https://developers.sparkpost.com/api/template-language/
 */
function literal(value: string): string {
  return value.replace(/[{}]{2,}/g, (run) =>
    [...run]
      .map((brace) =>
        brace === "{"
          ? "{{opening_single_curly()}}"
          : "{{closing_single_curly()}}",
      )
      .join(""),
  );
}

const maybe = (value: string | undefined) =>
  value === undefined ? undefined : literal(value);

/** https://developers.sparkpost.com/api/transmissions/ */
export const sparkpost: ProviderAdapter = {
  id: "sparkpost",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const from = people([email.from])[0];
    const to = people(email.to);
    // Every recipient gets a copy. header_to is what a cc or bcc copy shows as To.
    const copies = people([...email.cc, ...email.bcc]).map((person) => ({
      address: { email: person.email, header_to: to[0]?.email },
    }));
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(email.headers))
      headers[name] = literal(value);
    // NOTE(unverified): the Cc header's name was not on the API pages that were read.
    if (email.cc.length) headers.CC = literal(email.cc.join(", "));
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        ctx.config.region === "eu"
          ? "https://api.eu.sparkpost.com"
          : "https://api.sparkpost.com",
        "/api/v1/transmissions",
      ),
      headers: compact({
        authorization: key,
        "content-type": "application/json",
        "idempotency-key": ctx.idempotencyKey,
      }) as Record<string, string>,
      body: {
        recipients: [
          ...to.map((person) => ({ address: compact({ ...person }) })),
          ...copies,
        ],
        content: compact({
          from: compact({ email: from?.email, name: maybe(from?.name) }),
          subject: literal(email.subject),
          text: maybe(email.text),
          html: maybe(email.html),
          reply_to: maybe(email.replyTo),
          headers: Object.keys(headers).length ? headers : undefined,
          attachments: email.attachments.map((attachment) => ({
            name: attachment.filename,
            type: attachment.contentType ?? "application/octet-stream",
            data: attachment.content,
          })),
        }),
      },
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const results = asRecord(asRecord(result.json).results);
    const id = asString(results.id);
    if (!id || results.total_accepted_recipients === 0)
      throw new ProviderSendError(
        id
          ? "SparkPost rejected every recipient."
          : "SparkPost did not return a transmission id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: id };
  },
  /**
   * https://developers.sparkpost.com/api/sending-domains/
   * Never "wrong": https://developers.sparkpost.com/api/#header-errors says 401 can also mean a
   * valid key without the permission, and the answer doesn't say which.
   */
  async check(ctx) {
    const headers = { authorization: requireKey(ctx) };
    const url = (path: string) =>
      endpoint(
        ctx.config.baseUrl,
        ctx.config.region === "eu"
          ? "https://api.eu.sparkpost.com"
          : "https://api.sparkpost.com",
        path,
      );
    const [{ json }, account] = await Promise.all([
      probe(
        ctx,
        {
          url: url("/api/v1/sending-domains?ownership_verified=true"),
          headers,
        },
        () => false,
      ),
      extra(ctx, { url: url("/api/v1/account?include=usage"), headers }),
    ]);
    // https://developers.sparkpost.com/api/account/
    const usage = asRecord(asRecord(asRecord(account).results).usage);
    return {
      domains: verified(asRecord(json).results, "domain", (item) => {
        const status = asRecord(item.status);
        return (
          status.ownership_verified === true &&
          status.compliance_status === "valid"
        );
      }),
      plan: plan({
        monthly: asRecord(usage.month).limit,
        daily: asRecord(usage.day).limit,
      }),
    };
  },
  /** SparkPost does not sign webhooks. Set basic auth on the webhook, with this secret. */
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const batch = parseJson(input.rawBody);
    return (Array.isArray(batch) ? batch : []).flatMap((item) => {
      // One key per entry: message_event, track_event and so on.
      const record = asRecord(Object.values(asRecord(asRecord(item).msys))[0]);
      const name = asString(record.type);
      let type = sparkpostEvents.get(name);
      const code = asString(record.bounce_class) ?? "";
      if (!type || code === "60") return [];
      if (type === "bounced" && SOFT.includes(code)) type = "deferred";
      return event(type, {
        providerMessageId: asString(record.transmission_id),
        email: asString(record.rcpt_to),
        reason:
          name === "click"
            ? asString(record.target_link_url)
            : (asString(record.raw_reason) ?? asString(record.reason)),
        occurredAt: unixTime(record.timestamp),
        // The other codes are about the message, the sender or SparkPost's own rules.
        suppress: type === "bounced" ? HARD.includes(code) : undefined,
      });
    });
  },
};
