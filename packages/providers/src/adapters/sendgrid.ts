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
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send
 * NOTE(unverified): SendGrid's signed-event webhook uses ECDSA. v1 checks an optional shared secret instead.
 */
export const sendgrid: ProviderAdapter = {
  id: "sendgrid",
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
    const content = [
      email.text ? { type: "text/plain", value: email.text } : undefined,
      email.html ? { type: "text/html", value: email.html } : undefined,
    ].filter((part) => part !== undefined);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.sendgrid.com",
        "/v3/mail/send",
      ),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: compact({
        personalizations: [
          compact({
            to: people(email.to).map((person) =>
              compact({ email: person.email, name: person.name }),
            ),
            cc: people(email.cc).map((person) =>
              compact({ email: person.email, name: person.name }),
            ),
            bcc: people(email.bcc).map((person) =>
              compact({ email: person.email, name: person.name }),
            ),
          }),
        ],
        from: compact({ email: from.email, name: from.name }),
        reply_to: email.replyTo
          ? compact({
              email: people([email.replyTo])[0]?.email,
              name: people([email.replyTo])[0]?.name,
            })
          : undefined,
        subject: email.subject,
        content,
        headers: Object.keys(email.headers).length ? email.headers : undefined,
        categories: email.tags.map((tag) => tag.value).slice(0, 10),
        attachments: email.attachments.map((attachment) => ({
          content: attachment.content,
          filename: attachment.filename,
          type: attachment.contentType,
          disposition: "attachment",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messageId = result.headers.get("x-message-id");
    if (!messageId)
      throw new ProviderSendError(
        "SendGrid did not return x-message-id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://www.twilio.com/docs/sendgrid/api-reference/api-key-permissions/retrieve-a-list-of-scopes-for-which-this-user-has-access
   * https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/list-all-authenticated-domains
   * Every key may read its own scopes. The domain list answers 403 to wrong keys too, so it
   * can't be the test.
   */
  async check(ctx) {
    const headers = { authorization: `Bearer ${requireKey(ctx)}` };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.sendgrid.com", path);
    const { json } = await probe(ctx, { url: url("/v3/scopes"), headers });
    const { scopes } = asRecord(json);
    const read = (path: string) => extra(ctx, { url: url(path), headers });
    // https://www.twilio.com/docs/sendgrid/api-reference/users-api/get-a-users-account-information
    // https://www.twilio.com/docs/sendgrid/api-reference/users-api/retrieve-your-credit-balance
    const [domains, account, credits] = await Promise.all([
      Array.isArray(scopes) && scopes.includes("whitelabel.read")
        ? read("/v3/whitelabel/domains")
        : undefined,
      read("/v3/user/account"),
      read("/v3/user/credits"),
    ]);
    const { type } = asRecord(account);
    const { total, reset_frequency } = asRecord(credits);
    return {
      domains: verified(domains, "domain", ({ valid }) => valid === true),
      plan: plan({
        free: type === "free" ? true : type === "paid" ? false : undefined,
        monthly: reset_frequency === "monthly" ? total : undefined,
        daily: reset_frequency === "daily" ? total : undefined,
      }),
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
      const mapped = mapSendgrid(name);
      if (!mapped) continue;
      const reason =
        asString(body.reason) ?? asString(body.response) ?? asString(body.url);
      const soft =
        name === "deferred" || isSoft(asString(body.type)) || isSoft(reason);
      events.push(
        event(mapped === "bounced" && soft ? "deferred" : mapped, {
          providerMessageId: asString(body.sg_message_id)?.split(".")[0],
          email: asString(body.email),
          reason,
          occurredAt: body.timestamp
            ? new Date(Number(body.timestamp) * 1000).toISOString()
            : undefined,
          suppress:
            mapped === "complained" ||
            mapped === "unsubscribed" ||
            (mapped === "bounced" && !soft),
        }),
      );
    }
    return events;
  },
};

function mapSendgrid(
  name: string | undefined,
):
  | "delivered"
  | "bounced"
  | "complained"
  | "opened"
  | "clicked"
  | "deferred"
  | "unsubscribed"
  | undefined {
  switch (name) {
    case "delivered":
      return "delivered";
    case "bounce":
    case "dropped":
      return "bounced";
    case "deferred":
      return "deferred";
    case "open":
      return "opened";
    case "click":
      return "clicked";
    case "spamreport":
      return "complained";
    case "unsubscribe":
    case "group_unsubscribe":
      return "unsubscribed";
    default:
      return undefined;
  }
}
