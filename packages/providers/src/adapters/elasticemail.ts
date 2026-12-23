import {
  type ProviderAdapter,
  ProviderSendError,
  base64ToBytes,
  timingSafeEqualString,
} from "@opendevsociety/sendpool-core";
import { parseAddress } from "@opendevsociety/sendpool-core";
import { compact, endpoint, requestJson } from "../http.ts";
import {
  asRecord,
  asString,
  event,
  eventMap,
  hmacHex,
  parseJson,
  verifySharedSecret,
} from "../webhook.ts";
import { extra, plan, probe, requireKey, verified } from "./shared.ts";

/**
 * https://elasticemail.com/developers/api-documentation/rest-api
 * POST https://api.elasticemail.com/v4/emails/transactional with header x-elasticemail-apikey.
 */
export const elasticemail: ProviderAdapter = {
  id: "elasticemail",
  async send(email, ctx) {
    const key = requireKey(ctx);
    const bodyParts = [
      email.html
        ? { ContentType: "HTML", Content: email.html, Charset: "UTF-8" }
        : undefined,
      email.text
        ? { ContentType: "PlainText", Content: email.text, Charset: "UTF-8" }
        : undefined,
    ].filter((part) => part !== undefined);
    const result = await requestJson({
      providerId: ctx.providerId,
      url: endpoint(
        ctx.config.baseUrl,
        "https://api.elasticemail.com",
        "/v4/emails/transactional",
      ),
      headers: {
        "x-elasticemail-apikey": key,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: compact({
        Recipients: compact({
          To: email.to.map((address) => parseAddress(address).email),
          CC: email.cc.map((address) => parseAddress(address).email),
          BCC: email.bcc.map((address) => parseAddress(address).email),
        }),
        Content: compact({
          From: email.from,
          ReplyTo: email.replyTo,
          Subject: email.subject,
          Body: bodyParts,
          Headers: Object.keys(email.headers).length
            ? email.headers
            : undefined,
          Attachments: email.attachments.map((attachment) => ({
            Name: attachment.filename,
            ContentType: attachment.contentType ?? "application/octet-stream",
            BinaryContent: attachment.content,
            Size: safeSize(attachment.content),
          })),
        }),
      }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    }).catch((error: unknown) => {
      // Elastic Email answers a wrong or expired key with 400, not 401.
      if (
        error instanceof ProviderSendError &&
        error.status === 400 &&
        /api ?key/i.test(error.message)
      )
        throw new ProviderSendError(
          error.message,
          ctx.providerId,
          true,
          "auth",
          400,
        );
      throw error;
    });
    const body = asRecord(result.json);
    const messageId = asString(body.MessageID) ?? asString(body.TransactionID);
    if (!messageId)
      throw new ProviderSendError(
        "Elastic Email did not return a MessageID.",
        ctx.providerId,
        false,
        "permanent",
      );
    return { providerMessageId: messageId };
  },
  /**
   * https://api.elasticemail.com/public/v4/swagger (GET /domains)
   * https://elasticemail.com/developers/api-documentation/rest-api : a wrong key and one
   * without the ViewSettings access level both get 400, "APIKey Expired" and "Access Denied."
   */
  async check(ctx) {
    const headers = {
      "x-elasticemail-apikey": requireKey(ctx),
      accept: "application/json",
    };
    const url = (path: string) =>
      endpoint(ctx.config.baseUrl, "https://api.elasticemail.com", path);
    const [{ json }, account] = await Promise.all([
      probe(ctx, { url: url("/v4/domains"), headers }, ({ message }) =>
        /api ?key expired/i.test(message),
      ),
      extra(ctx, { url: url("/v4/account"), headers }),
    ]);
    return {
      domains: verified(
        json,
        "Domain",
        ({ Spf, Dkim }) => Spf === true && Dkim === true,
      ),
      plan: plan({ daily: asRecord(asRecord(account).Sending).DailySendLimit }),
    };
  },
  /**
   * https://docs.elasticemail.com/docs/webhooks/secure-webhooks
   * Signed webhooks need a PRO plan. The others can only carry a token in their URL.
   */
  async verifyWebhook(input, ctx) {
    const secret = ctx.secrets.webhookSecret;
    if (!secret) return true;
    const url = input.url ?? "";
    const signature = input.headers["x-elasticemail-signature"];
    if (signature) {
      const timestamp = input.headers["x-elasticemail-timestamp"] ?? "";
      const age = (ctx.now ?? new Date()).getTime() / 1000 - Number(timestamp);
      if (!timestamp || !(Math.abs(age) <= 300)) return false;
      const expected = await hmacHex(
        secret,
        [timestamp, input.method ?? "POST", url, input.rawBody].join("\n"),
      );
      return signature
        .split(",")
        .some((part) => timingSafeEqualString(part.trim(), `v1=${expected}`));
    }
    const token = query(url).get("token");
    if (token && timingSafeEqualString(token, secret)) return true;
    return verifySharedSecret(input, secret);
  },
  /**
   * https://docs.elasticemail.com/docs/webhooks/event-types
   * The same fields as a JSON body or, by default, in the query of a GET. The test event says
   * "opened" where real ones say "Opened", so the case matters.
   */
  parseWebhook(input) {
    const body = asRecord(
      parseJson(input.rawBody) ?? Object.fromEntries(query(input.url ?? "")),
    );
    const category = asString(body.category) ?? "";
    let type = elasticEvents.get(asString(body.status));
    if (!type) return [];
    if (type === "bounced" && passing.has(category)) type = "deferred";
    return [
      event(type, {
        providerMessageId: asString(body.messageid),
        email: asString(body.to),
        reason:
          type === "bounced" || type === "deferred"
            ? category
            : asString(body.target),
        // `date` comes without a time zone, so it is left out.
        suppress: type === "bounced" ? category === "NoMailbox" : undefined,
      }),
    ];
  },
};

/** "Sent" means the receiving server accepted it. */
const elasticEvents = eventMap({
  Sent: "delivered",
  Error: "bounced",
  AbuseReport: "complained",
  Unsubscribed: "unsubscribed",
  Opened: "opened",
  Clicked: "clicked",
});

/**
 * https://docs.elasticemail.com/docs/webhooks/events/error : the categories that pass. Of the
 * others only NoMailbox is surely about the address; the rest are about the message or sender.
 */
const passing = new Set([
  "GreyListed",
  "Throttled",
  "AccountProblem",
  "Timeout",
  "ConnectionProblem",
  "ConnectionTerminated",
]);

function query(url: string): URLSearchParams {
  const at = url.indexOf("?");
  return new URLSearchParams(at < 0 ? "" : url.slice(at + 1));
}

function safeSize(content: string): number {
  try {
    return base64ToBytes(content).length;
  } catch {
    return 0;
  }
}
