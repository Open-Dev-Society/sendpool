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
import { extra, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://developers.smtp2go.com/reference/send-standard-email
 * NOTE(unverified): the webhook object uses email_id / rcpt / bounce fields described in SMTP2GO's
 * webhook examples. It was not replayed from a live account.
 */
export const smtp2go: ProviderAdapter = {
  id: "smtp2go",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.smtp2go.com",
        "/v3/email/send",
      ),
      headers: {
        "x-smtp2go-api-key": key,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: compact({
        sender: email.from,
        to: email.to,
        cc: email.cc,
        bcc: email.bcc,
        subject: email.subject,
        html_body: email.html,
        text_body: email.text,
        custom_headers: Object.entries(email.headers).map(
          ([header, value]) => ({ header, value }),
        ),
        attachments: email.attachments.map((attachment) => ({
          filename: attachment.filename,
          fileblob: attachment.content,
          mimetype: attachment.contentType ?? "application/octet-stream",
        })),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const data = asRecord(asRecord(result.json).data);
    const failed = Number(data.failed ?? 0);
    const succeeded = Number(data.succeeded ?? 0);
    if (failed > 0 && succeeded === 0) {
      const failures = Array.isArray(data.failures)
        ? data.failures.map((item) => JSON.stringify(item)).join("; ")
        : "SMTP2GO rejected the message.";
      const retryable = /limit|rate|quota/i.test(failures);
      throw new ProviderSendError(
        failures,
        ctx.providerId,
        retryable,
        retryable ? "retryable" : "permanent",
        retryable ? 429 : 422,
      );
    }
    const messageId = asString(data.email_id);
    if (!messageId)
      throw new ProviderSendError(
        "SMTP2GO did not return an email_id.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://developers.smtp2go.com/reference/view-api-key-permissions (open to every key)
   * https://developers.smtp2go.com/reference/view-sender-domains
   * The docs say a wrong key gets 401. It really gets 400 or 403 with one of these sentences.
   */
  async check(ctx) {
    const headers = {
      "x-smtp2go-api-key": requireKey(ctx),
      "content-type": "application/json",
      accept: "application/json",
    };
    const call = (path: string) => ({
      url: endpoint(ctx.config.baseUrl, "https://api.smtp2go.com", path),
      method: "POST" as const,
      headers,
      body: {},
    });
    const { json } = await probe(
      ctx,
      call("/v3/api_keys/permissions"),
      ({ status, message }) =>
        status === 401 || /'api_key'( parameter)? was not found/i.test(message),
    );
    const allowed = asRecord(json).data;
    const read = (path: string) =>
      Array.isArray(allowed) && allowed.includes(path)
        ? extra(ctx, call(`/v3${path}`))
        : undefined;
    // https://developers.smtp2go.com/reference/email-cycle : cycles are monthly.
    const [list, cycle] = await Promise.all([
      read("/domain/view"),
      read("/stats/email_cycle"),
    ]);
    const { domains } = asRecord(asRecord(list).data);
    return {
      domains: verified(
        Array.isArray(domains)
          ? domains.map((item) => asRecord(item).domain)
          : [],
        "fulldomain",
        ({ dkim_verified, rpath_verified }) =>
          dkim_verified === true && rpath_verified === true,
      ),
      plan: plan({ monthly: asRecord(asRecord(cycle).data).cycle_max }),
    };
  },
  verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  parseWebhook(input) {
    const body = asRecord(parseJson(input.rawBody));
    const name = asString(body.event)?.toLowerCase();
    const email =
      asString(body.rcpt) ?? asString(body.recipient) ?? asString(body.email);
    const providerMessageId = asString(body.email_id);
    const reason =
      asString(body.bounce) ?? asString(body.message) ?? asString(body.reason);
    const occurredAt = asString(body.time);
    if (name === "delivered" || name === "processed") {
      if (name === "processed") return [];
      return [
        event("delivered", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    }
    if (name === "open")
      return [
        event("opened", {
          providerMessageId,
          email,
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "click")
      return [
        event("clicked", {
          providerMessageId,
          email,
          reason: asString(body.url),
          occurredAt,
          suppress: false,
        }),
      ];
    if (name === "bounce" || name === "reject") {
      const soft = isSoft(reason);
      return [
        event(soft ? "deferred" : "bounced", {
          providerMessageId,
          email,
          reason,
          occurredAt,
          suppress: !soft,
        }),
      ];
    }
    if (name === "spam")
      return [
        event("complained", { providerMessageId, email, reason, occurredAt }),
      ];
    if (name === "unsubscribe")
      return [
        event("unsubscribed", { providerMessageId, email, reason, occurredAt }),
      ];
    return [];
  },
};
