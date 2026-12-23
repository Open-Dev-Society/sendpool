import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  bareId,
  event,
  eventMap,
  isSendgridKey,
  parseJson,
  unixTime,
  verifySendgrid,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, people, plan, probe, requireKey, verified } from "./shared.ts";

/** https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send */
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
  /** The key is public, so once it's saved only a signature counts, never the key as a password. */
  verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    return isSendgridKey(secret)
      ? verifySendgrid(input, secret)
      : verifySharedSecret(input, secret);
  },
  /** https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/event */
  parseWebhook(input) {
    const parsed = parseJson(input.rawBody);
    return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((item) => {
      const body = asRecord(item);
      const name = asString(body.event);
      let type = sendgridEvents.get(name);
      if (!type) return [];
      const reason =
        asString(body.reason) ?? asString(body.response) ?? asString(body.url);
      // Both kinds are "bounce" events: type "bounce" is permanent, "blocked" is temporary.
      if (name === "bounce" && body.type === "blocked") type = "deferred";
      return [
        event(type, {
          providerMessageId: sentId(body),
          email: asString(body.email),
          reason,
          occurredAt: unixTime(body.timestamp),
          suppress:
            name === "dropped" ? refusedAddress.has(reason ?? "") : undefined,
        }),
      ];
    });
  },
};

const sendgridEvents = eventMap({
  delivered: "delivered",
  bounce: "bounced",
  dropped: "bounced",
  deferred: "deferred",
  open: "opened",
  click: "clicked",
  spamreport: "complained",
  unsubscribe: "unsubscribed",
  group_unsubscribe: "unsubscribed",
});

/** The "dropped" reasons that are about the address. The others are about the message or the account. */
const refusedAddress = new Set([
  "Bounced Address",
  "Spam Reporting Address",
  "Unsubscribed Address",
  "Group Unsubscribe",
  "Invalid",
]);

/**
 * send() gets "14c5d75ce93.dfd.64b469", which can contain dots. Events say
 * "14c5d75ce93.dfd.64b469.filter0001.16648.5515E0B88.0", or ".recvd-..." from newer servers.
 * A late bounce has no sg_message_id, only smtp-id "<14c5d75ce93.dfd.64b469@ismtpd-555>".
 */
function sentId(body: Record<string, unknown>): string | undefined {
  const id = asString(body.sg_message_id);
  if (!id) return bareId(body["smtp-id"])?.split("@")[0];
  return /^(.+?)\.(?:filter|recvd)/.exec(id)?.[1] ?? id.split(".")[0];
}
