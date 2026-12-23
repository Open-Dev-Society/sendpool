import {
  type ProviderAdapter,
  ProviderSendError,
  hex,
  parseAddress,
  utf8,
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
import { extra, plan, probe, verified } from "./shared.ts";

const SERVICE = "ses";

/**
 * AWS Signature Version 4 for SES API v2 SendEmail.
 * Signing-key derivation is checked against the published AWS example
 * (secret key, date 20120215, region us-east-1, service iam).
 * NOTE(unverified): this adapter has not been called against a live SES account.
 * Attachment RawContent is sent as the base64 string the JSON protocol documents for blobs.
 */
export async function deriveSigningKey(
  secret: string,
  dateStamp: string,
  region: string,
  service: string,
): Promise<ArrayBuffer> {
  const kDate = await hmac(utf8(`AWS4${secret}`), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

export async function sha256Hex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", utf8(value)));
}

async function hmac(
  key: ArrayBuffer | Uint8Array,
  data: string,
): Promise<ArrayBuffer> {
  const raw = key instanceof Uint8Array ? key : new Uint8Array(key);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toBufferSource(raw),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, toBufferSource(utf8(data)));
}

function toBufferSource(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export function amzDate(now: Date): string {
  return now.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

export async function signSesRequest(options: {
  url: URL;
  body: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  now: Date;
  method?: "GET" | "POST";
}): Promise<Record<string, string>> {
  const date = amzDate(options.now);
  const dateStamp = date.slice(0, 8);
  const payloadHash = await sha256Hex(options.body);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    host: options.url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": date,
  };
  const names = Object.keys(headers).sort();
  const canonical = [
    options.method ?? "POST",
    options.url.pathname,
    "",
    names.map((name) => `${name}:${headers[name]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${options.region}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    date,
    scope,
    await sha256Hex(canonical),
  ].join("\n");
  const signingKey = await deriveSigningKey(
    options.secretAccessKey,
    dateStamp,
    options.region,
    SERVICE,
  );
  const signature = hex(await hmac(signingKey, stringToSign));
  return {
    "content-type": "application/json",
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": date,
    authorization: `AWS4-HMAC-SHA256 Credential=${options.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}

export const ses: ProviderAdapter = {
  id: "ses",
  async send(email, ctx) {
    const region = ctx.config.region || "us-east-1";
    const accessKeyId = ctx.secrets.apiKey;
    const secretAccessKey = ctx.secrets.apiSecret ?? "";
    if (!accessKeyId || !secretAccessKey) {
      throw new ProviderSendError(
        "SES needs an access key id and a secret access key.",
        ctx.providerId,
        true,
        "auth",
      );
    }
    const from = parseAddress(email.from);
    const reply = email.replyTo ? parseAddress(email.replyTo) : undefined;
    const simple: Record<string, unknown> = {
      Subject: { Data: email.subject, Charset: "UTF-8" },
      Body: compact({
        Text: email.text ? { Data: email.text, Charset: "UTF-8" } : undefined,
        Html: email.html ? { Data: email.html, Charset: "UTF-8" } : undefined,
      }),
    };
    if (email.attachments.length > 0) {
      simple.Attachments = email.attachments.map((attachment) => ({
        FileName: attachment.filename,
        ContentType: attachment.contentType ?? "application/octet-stream",
        ContentDisposition: "ATTACHMENT",
        ContentTransferEncoding: "BASE64",
        RawContent: attachment.content,
      }));
    }
    if (Object.keys(email.headers).length > 0) {
      simple.Headers = Object.entries(email.headers).map(([Name, Value]) => ({
        Name,
        Value,
      }));
    }
    const payload = compact({
      FromEmailAddress: from.name ? `${from.name} <${from.email}>` : from.email,
      Destination: compact({
        ToAddresses: email.to.map((address) => parseAddress(address).email),
        CcAddresses: email.cc.map((address) => parseAddress(address).email),
        BccAddresses: email.bcc.map((address) => parseAddress(address).email),
      }),
      ReplyToAddresses: reply ? [reply.email] : undefined,
      Content: { Simple: simple },
      EmailTags: email.tags.map((tag) => ({
        Name: tag.name,
        Value: tag.value,
      })),
      ConfigurationSetName: ctx.config.configurationSet || undefined,
    });
    const rawBody = JSON.stringify(payload);
    const url = new URL(
      endpoint(
        ctx.config.baseUrl,
        `https://email.${region}.amazonaws.com`,
        "/v2/email/outbound-emails",
      ),
    );
    const headers = await signSesRequest({
      url,
      body: rawBody,
      accessKeyId,
      secretAccessKey,
      region,
      now: ctx.now ?? new Date(),
    });
    const result = await requestJson({
      providerId: ctx.providerId,
      url: url.toString(),
      headers,
      rawBody,
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    const messageId = asString(asRecord(result.json).MessageId);
    if (!messageId) {
      throw new ProviderSendError(
        "SES did not return a MessageId.",
        ctx.providerId,
        false,
        "permanent",
      );
    }
    return { providerMessageId: messageId };
  },
  /**
   * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_ListEmailIdentities.html
   * https://docs.aws.amazon.com/ses/latest/APIReference-V2/CommonErrors.html : an IAM user who
   * may only send gets 403 AccessDeniedException, so the message has to tell them apart.
   */
  async check(ctx) {
    const region = ctx.config.region || "us-east-1";
    const call = async (
      method: "GET" | "POST",
      path: string,
      body?: object,
    ) => {
      const url = new URL(
        endpoint(
          ctx.config.baseUrl,
          `https://email.${region}.amazonaws.com`,
          path,
        ),
      );
      const headers = await signSesRequest({
        url,
        method,
        body: body ? JSON.stringify(body) : "",
        accessKeyId: ctx.secrets.apiKey,
        secretAccessKey: ctx.secrets.apiSecret ?? "",
        region,
        now: ctx.now ?? new Date(),
      });
      return { url: url.toString(), method, headers, body };
    };
    const identities = await call("POST", "/v2/email/list-identities", {
      PageSize: 1000,
    });
    const account = await call("GET", "/v2/email/account");
    const [{ json }, quota] = await Promise.all([
      probe(ctx, identities, ({ message }) =>
        /security token included in the request is (invalid|expired)|signature we calculated does not match/i.test(
          message,
        ),
      ),
      extra(ctx, account),
    ]);
    // https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendQuota.html : -1 is no limit.
    const { Max24HourSend } = asRecord(asRecord(quota).SendQuota);
    return {
      domains: verified(
        asRecord(json).EmailIdentities,
        "IdentityName",
        ({ VerificationStatus, SendingEnabled }) =>
          VerificationStatus === "SUCCESS" && SendingEnabled === true,
      ),
      plan: plan({ daily: Max24HourSend }),
    };
  },
  async verifyWebhook(input, ctx) {
    return verifySharedSecret(input, ctx.secrets.webhookSecret);
  },
  async parseWebhook(input, ctx) {
    const body = asRecord(parseJson(input.rawBody));
    if (body.Type === "SubscriptionConfirmation") {
      const subscribeUrl = asString(body.SubscribeURL);
      if (subscribeUrl) await confirmSns(subscribeUrl, ctx.fetch);
      return [];
    }
    const message =
      typeof body.Message === "string"
        ? asRecord(parseJson(body.Message))
        : body;
    const notification =
      asString(message.notificationType) ?? asString(message.eventType);
    const mail = asRecord(message.mail);
    const providerMessageId = asString(mail.messageId);
    if (notification === "Delivery") {
      const delivery = asRecord(message.delivery);
      const recipients = Array.isArray(delivery.recipients)
        ? delivery.recipients
        : [];
      return recipients.map((recipient) =>
        event("delivered", {
          providerMessageId,
          email: asString(recipient),
          occurredAt: asString(delivery.timestamp),
          suppress: false,
        }),
      );
    }
    if (notification === "Bounce") {
      const bounce = asRecord(message.bounce);
      const bounceType = asString(bounce.bounceType);
      const soft = isSoft(bounceType);
      const recipients = Array.isArray(bounce.bouncedRecipients)
        ? bounce.bouncedRecipients
        : [];
      return recipients.map((recipient) => {
        const record = asRecord(recipient);
        return event(soft ? "deferred" : "bounced", {
          providerMessageId,
          email: asString(record.emailAddress),
          reason: asString(record.diagnosticCode) ?? bounceType,
          occurredAt: asString(bounce.timestamp),
          suppress: !soft,
        });
      });
    }
    if (notification === "Complaint") {
      const complaint = asRecord(message.complaint);
      const recipients = Array.isArray(complaint.complainedRecipients)
        ? complaint.complainedRecipients
        : [];
      return recipients.map((recipient) =>
        event("complained", {
          providerMessageId,
          email: asString(asRecord(recipient).emailAddress),
          reason: asString(complaint.complaintFeedbackType),
          occurredAt: asString(complaint.timestamp),
        }),
      );
    }
    return [];
  },
};

async function confirmSns(
  subscribeUrl: string,
  fetchImpl: typeof fetch,
): Promise<void> {
  let url: URL;
  try {
    url = new URL(subscribeUrl);
  } catch {
    return;
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".amazonaws.com"))
    return;
  await fetchImpl(url);
}
