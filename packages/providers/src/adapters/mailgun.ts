import {
  type ProviderAdapter,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { base64ToBytes } from "@opendevsociety/sendpool-core";
import { basicAuth, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  isSoft,
  parseJson,
  verifyMailgun,
} from "../webhook.ts";
import { extra, plan, probe, requireKey, verified } from "./shared.ts";

/** https://documentation.mailgun.com/docs/mailgun/api-reference/openapi-final/tag/Messages/ */
export const mailgun: ProviderAdapter = {
  id: "mailgun",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const domain = ctx.config.domain;
    if (!domain)
      throw new ProviderSendError(
        "Mailgun needs a sending domain.",
        ctx.providerId,
        false,
        "permanent",
      );
    const host =
      ctx.config.region === "eu"
        ? "https://api.eu.mailgun.net"
        : "https://api.mailgun.net";
    const form = new FormData();
    form.set("from", email.from);
    form.set("to", email.to.join(","));
    if (email.cc.length) form.set("cc", email.cc.join(","));
    if (email.bcc.length) form.set("bcc", email.bcc.join(","));
    form.set("subject", email.subject);
    if (email.text) form.set("text", email.text);
    if (email.html) form.set("html", email.html);
    if (email.replyTo) form.set("h:Reply-To", email.replyTo);
    for (const [name, value] of Object.entries(email.headers))
      form.append(`h:${name}`, value);
    for (const tag of email.tags) form.append("o:tag", tag.value);
    for (const attachment of email.attachments) {
      const bytes = base64ToBytes(attachment.content);
      form.append(
        "attachment",
        new Blob([toBufferSource(bytes)], { type: attachment.contentType }),
        attachment.filename,
      );
    }
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        host,
        `/v3/${encodeURIComponent(domain)}/messages`,
      ),
      headers: { authorization: basicAuth("api", key) },
      form,
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const id = asString(asRecord(result.json).id)?.replace(/^<|>$/g, "");
    if (!id)
      throw new ProviderSendError(
        "Mailgun did not return an id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: id };
  },
  /**
   * https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/get-v4-domains
   * Never "wrong": a wrong key gets 401 "Invalid private key", and the docs don't say that a
   * domain sending key, which can only POST messages, gets anything else.
   */
  async check(ctx) {
    const headers = { authorization: basicAuth("api", requireKey(ctx)) };
    const url = (path: string) =>
      endpoint(
        ctx.config.baseUrl,
        ctx.config.region === "eu"
          ? "https://api.eu.mailgun.net"
          : "https://api.mailgun.net",
        path,
      );
    const [{ json }, custom] = await Promise.all([
      probe(
        ctx,
        { url: url("/v4/domains?state=active&limit=1000"), headers },
        () => false,
      ),
      extra(ctx, { url: url("/v5/accounts/limit/custom/monthly"), headers }),
    ]);
    // https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/custom-message-limit/get-v5-accounts-limit-custom-monthly
    // The cap set on the account, if there is one. The plan's own size isn't in the API.
    const { limit, period } = asRecord(custom);
    return {
      domains: verified(
        asRecord(json).items,
        "name",
        ({ state, is_disabled }) => state === "active" && is_disabled !== true,
      ),
      plan: plan({
        monthly: period === "m" ? limit : undefined,
        daily: period === "d" ? limit : undefined,
      }),
    };
  },
  async verifyWebhook(input, ctx) {
    if (!ctx.secrets.webhookSecret) return true;
    return verifyMailgun(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const data = asRecord(body["event-data"]);
    const name = asString(data.event);
    const message = asRecord(asRecord(data.message).headers);
    const providerMessageId = asString(message["message-id"])?.replace(
      /^<|>$/g,
      "",
    );
    const email = asString(data.recipient);
    const delivery = asRecord(data["delivery-status"]);
    const reason =
      asString(delivery.description) ??
      asString(delivery.message) ??
      asString(data.reason);
    const occurredAt = asString(data.timestamp)
      ? new Date(Number(data.timestamp) * 1000).toISOString()
      : undefined;
    if (name === "delivered")
      return [
        event("delivered", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "opened")
      return [
        event("opened", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "clicked")
      return [
        event("clicked", {
          providerMessageId,
          email,
          reason: asString(asRecord(data.url).url) ?? asString(data.url),
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "unsubscribed")
      return [event("unsubscribed", { providerMessageId, email, occurredAt })];
    if (name === "complained")
      return [event("complained", { providerMessageId, email, occurredAt })];
    if (name === "failed") {
      const permanent =
        asString(data.severity) === "permanent" && !isSoft(reason);
      return [
        event(permanent ? "bounced" : "deferred", {
          providerMessageId,
          email,
          reason,
          occurredAt,
          suppress: permanent,
        }),
      ];
    }
    return [];
  },
};

function toBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}
