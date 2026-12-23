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
 * https://developers.mailersend.com/api/v1/email
 * A successful send is HTTP 202 with an x-message-id header and an empty body.
 */
export const mailersend: ProviderAdapter = {
  id: "mailersend",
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
        "https://api.mailersend.com",
        "/v1/email",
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
        reply_to: email.replyTo
          ? compact({
              email: people([email.replyTo])[0]?.email,
              name: people([email.replyTo])[0]?.name,
            })
          : undefined,
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: email.tags.map((tag) => tag.value),
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          disposition: "attachment",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messageId = result.headers.get("x-message-id");
    if (!messageId)
      throw new ProviderSendError(
        "MailerSend did not return x-message-id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /** https://developers.mailersend.com/api/v1/domains : 403 is a token without that permission. */
  async check(ctx) {
    const headers = {
      authorization: `Bearer ${requireKey(ctx)}`,
      accept: "application/json",
    };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.mailersend.com", path);
    const [{ json }, account] = await Promise.all([
      probe(ctx, { url: url("/v1/domains?limit=100"), headers }),
      extra(ctx, { url: url("/v1/account"), headers }),
    ]);
    // https://developers.mailersend.com/api/v1/account/account : before approval, the limit is
    // for the account's whole life. "hobby" and "sandbox" are neither plainly free nor paid.
    const { plan_type, status, emails } = asRecord(asRecord(account).data);
    const paid = ["starter", "professional", "enterprise"];
    return {
      domains: verified(
        asRecord(json).data,
        "name",
        ({ is_verified }) => is_verified === true,
      ),
      plan: plan({
        free:
          plan_type === "free"
            ? true
            : paid.includes(String(plan_type))
              ? false
              : undefined,
        monthly: status === "approved" ? asRecord(emails).limit : undefined,
      }),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    // NOTE(unverified): activity.* payloads follow MailerSend's webhook docs and were not replayed live.
    const body = asRecord(parseJson(input.rawBody));
    const type = asString(body.type) ?? "";
    const data = asRecord(body.data);
    const emailObject = asRecord(data.email);
    const recipient = asRecord(emailObject.recipient);
    const morph = asRecord(data.morph);
    const name = type.startsWith("activity.")
      ? type.slice("activity.".length)
      : type;
    const providerMessageId =
      asString(emailObject.id) ?? asString(data.message_id);
    const email = asString(recipient.email) ?? asString(data.email);
    const reason = asString(morph.reason) ?? asString(data.reason);
    const occurredAt = asString(body.created_at);
    if (name === "delivered" || name === "sent") {
      if (name === "sent") return [];
      return [
        event("delivered", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    }
    if (name === "opened" || name === "opened_unique")
      return [
        event("opened", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "clicked" || name === "clicked_unique")
      return [
        event("clicked", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "soft_bounced")
      return [
        event("deferred", {
          providerMessageId,
          email,
          reason,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "hard_bounced")
      return [
        event("bounced", {
          providerMessageId,
          email,
          reason,
          occurredAt,
          suppress: !isSoft(reason),
        }),
      ];
    if (name === "spam_complaint")
      return [
        event("complained", { providerMessageId, email, reason, occurredAt }),
      ];
    if (name === "unsubscribed")
      return [
        event("unsubscribed", { providerMessageId, email, reason, occurredAt }),
      ];
    return [];
  },
};
