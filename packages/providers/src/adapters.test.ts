import {
  type OutboundEmail,
  type ProviderAdapter,
  type ProviderCallContext,
  bytesToBase64,
  utf8,
} from "@opendevsociety/sendpool-core";
import { hex } from "@opendevsociety/sendpool-core";
import { describe, expect, it } from "vitest";
import { brevo } from "./adapters/brevo.ts";
import { elasticemail } from "./adapters/elasticemail.ts";
import { mailersend } from "./adapters/mailersend.ts";
import { mailgun } from "./adapters/mailgun.ts";
import { mailjet } from "./adapters/mailjet.ts";
import { mailtrap } from "./adapters/mailtrap.ts";
import { mandrill } from "./adapters/mandrill.ts";
import { mock } from "./adapters/mock.ts";
import { plunk } from "./adapters/plunk.ts";
import { postmark } from "./adapters/postmark.ts";
import { resend } from "./adapters/resend.ts";
import { sendgrid } from "./adapters/sendgrid.ts";
import { deriveSigningKey, ses, sha256Hex } from "./adapters/ses.ts";
import { smtp2go } from "./adapters/smtp2go.ts";
import { sparkpost } from "./adapters/sparkpost.ts";
import { zeptomail } from "./adapters/zeptomail.ts";
import { catalog, listAdapters } from "./index.ts";
import { smtpServices } from "./smtp-services.ts";
import { hmacBase64, verifyMailgun, verifySvix } from "./webhook.ts";

const email: OutboundEmail = {
  from: "Ada <ada@example.com>",
  to: ["one@example.com"],
  cc: ["cc@example.com"],
  bcc: [],
  replyTo: "reply@example.com",
  subject: "Hello",
  html: "<p>Hello</p>",
  text: "Hello",
  headers: { "X-Entity": "42" },
  tags: [{ name: "stream", value: "receipts" }],
  attachments: [],
};

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(body == null ? null : JSON.stringify(body), {
    status,
    headers,
  });
}

function ctx(
  fetchImpl: typeof fetch,
  extra: Partial<ProviderCallContext> = {},
): ProviderCallContext {
  return {
    providerId: extra.providerId ?? "prov",
    secrets: { apiKey: "key", apiSecret: "secret", ...extra.secrets },
    config: extra.config ?? {},
    fetch: fetchImpl,
    idempotencyKey: "idem-1",
    now: new Date("2026-11-16T12:00:00.000Z"),
    ...extra,
  };
}

describe("catalog", () => {
  it("has an adapter for every entry", () => {
    expect(catalog.map(({ id }) => id).sort()).toEqual(
      listAdapters()
        .map(({ id }) => id)
        .sort(),
    );
  });

  it("links every key page and never has two services claim one key", () => {
    const direct = catalog.filter(({ id }) => id !== "smtp" && id !== "mock");
    const free = smtpServices.filter(({ preset }) => preset);
    for (const { keyUrl } of [...direct, ...free])
      expect(keyUrl).toMatch(/^https:\/\//);
    const prefixes = direct.flatMap(({ keyPrefix }) => keyPrefix ?? []);
    for (const prefix of prefixes)
      expect(prefixes.filter((other) => other.startsWith(prefix))).toEqual([
        prefix,
      ]);
  });
});

describe("adapter sends", () => {
  it("posts a Resend-shaped body", async () => {
    const seen = await capture(resend, jsonResponse({ id: "re_1" }), {});
    expect(seen.url).toBe("https://api.resend.com/emails");
    expect(seen.headers.authorization).toBe("Bearer key");
    expect(seen.headers["idempotency-key"]).toBe("idem-1");
    expect(seen.json).toMatchObject({
      from: email.from,
      to: email.to,
      subject: "Hello",
      html: email.html,
    });
  });

  it("signs an SES request and reads MessageId", async () => {
    const seen = await capture(ses, jsonResponse({ MessageId: "ses_1" }), {
      config: { region: "us-east-1" },
    });
    expect(seen.url).toBe(
      "https://email.us-east-1.amazonaws.com/v2/email/outbound-emails",
    );
    expect(seen.headers.authorization).toContain("AWS4-HMAC-SHA256");
    expect(seen.headers["x-amz-date"]).toBe("20261116T120000Z");
    expect(seen.json).toMatchObject({
      FromEmailAddress: "Ada <ada@example.com>",
    });
  });

  it("calls Postmark with the server token", async () => {
    const seen = await capture(
      postmark,
      jsonResponse({ ErrorCode: 0, Message: "OK", MessageID: "pm_1" }),
      {},
    );
    expect(seen.url).toBe("https://api.postmarkapp.com/email");
    expect(seen.headers["x-postmark-server-token"]).toBe("key");
    expect(seen.json).toMatchObject({
      From: email.from,
      MessageStream: "outbound",
    });
  });

  it("calls Mailgun with basic auth and the domain", async () => {
    const seen = await capture(
      mailgun,
      jsonResponse({ id: "<mg_1>", message: "Queued" }),
      { config: { domain: "mg.example.com" } },
    );
    expect(seen.url).toBe("https://api.mailgun.net/v3/mg.example.com/messages");
    expect(seen.headers.authorization).toBe(`Basic ${btoa("api:key")}`);
    expect(seen.form?.get("from")).toBe(email.from);
    expect(seen.form?.get("to")).toBe("one@example.com");
  });

  it("calls SendGrid and reads x-message-id", async () => {
    const seen = await capture(
      sendgrid,
      jsonResponse(null, 202, { "x-message-id": "sg_1" }),
      {},
    );
    expect(seen.url).toBe("https://api.sendgrid.com/v3/mail/send");
    expect(seen.json).toMatchObject({ subject: "Hello" });
  });

  it("calls Brevo with the api-key header", async () => {
    const seen = await capture(
      brevo,
      jsonResponse({ messageId: "<brevo>" }),
      {},
    );
    expect(seen.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(seen.headers["api-key"]).toBe("key");
  });

  it("calls MailerSend and reads x-message-id", async () => {
    const seen = await capture(
      mailersend,
      jsonResponse(null, 202, { "x-message-id": "ms_1" }),
      {},
    );
    expect(seen.url).toBe("https://api.mailersend.com/v1/email");
  });

  it("calls SMTP2GO", async () => {
    const seen = await capture(
      smtp2go,
      jsonResponse({ data: { succeeded: 1, failed: 0, email_id: "s2g" } }),
      {},
    );
    expect(seen.url).toBe("https://api.smtp2go.com/v3/email/send");
    expect(seen.headers["x-smtp2go-api-key"]).toBe("key");
  });

  it("calls Mailjet v3.1", async () => {
    const seen = await capture(
      mailjet,
      jsonResponse({
        Messages: [
          { Status: "success", To: [{ MessageUUID: "mj_1", MessageID: 1 }] },
        ],
      }),
      {},
    );
    expect(seen.url).toBe("https://api.mailjet.com/v3.1/send");
    expect(seen.headers.authorization?.startsWith("Basic ")).toBe(true);
  });

  it("calls Mailtrap", async () => {
    const seen = await capture(
      mailtrap,
      jsonResponse({ success: true, message_ids: ["mt_1"] }),
      {},
    );
    expect(seen.url).toBe("https://send.api.mailtrap.io/api/send");
  });

  it("calls Elastic Email v4", async () => {
    const seen = await capture(
      elasticemail,
      jsonResponse({ TransactionID: "tx", MessageID: "ee_1" }),
      {},
    );
    expect(seen.url).toBe(
      "https://api.elasticemail.com/v4/emails/transactional",
    );
    expect(seen.headers["x-elasticemail-apikey"]).toBe("key");
  });

  // The live API's own answer to a bad key. Anything but "auth" would stop failover.
  it("reads Elastic Email's 400 for a bad key as a bad key", async () => {
    await expect(
      capture(
        elasticemail,
        new Response('{"Error":"APIKey Expired"}', { status: 400 }),
        {},
      ),
    ).rejects.toMatchObject({ kind: "auth", retryable: true });
  });

  it("calls Plunk and refuses to hide cc", async () => {
    const plain: OutboundEmail = { ...email, cc: [], bcc: [] };
    const seen = await capture(
      plunk,
      jsonResponse({ success: true, data: { emails: [{ email: "pl_1" }] } }),
      {},
      plain,
    );
    expect(seen.url).toBe("https://next-api.useplunk.com/v1/send");
    await expect(
      plunk.send(
        email,
        ctx(async () => jsonResponse({})),
      ),
    ).rejects.toMatchObject({ retryable: true });
  });

  it("calls Mandrill, and reports refusals inside a 200", async () => {
    const answer = [
      { email: "one@example.com", status: "sent", _id: "md_1" },
      {
        email: "cc@example.com",
        status: "rejected",
        _id: "md_2",
        reject_reason: "hard-bounce",
      },
    ];
    const seen = await capture(mandrill, jsonResponse(answer), {});
    expect(seen.url).toBe("https://mandrillapp.com/api/1.4/messages/send");
    expect(seen.json).toMatchObject({
      key: "key",
      message: {
        from_email: "ada@example.com",
        from_name: "Ada",
        to: [
          { email: "one@example.com", type: "to" },
          { email: "cc@example.com", type: "cc" },
        ],
        headers: { "X-Entity": "42", "Reply-To": "reply@example.com" },
        tags: ["receipts"],
      },
    });
    await expect(
      mandrill.send(
        email,
        ctx(async () => jsonResponse(answer)),
      ),
    ).resolves.toMatchObject({
      messageIds: ["md_1"],
      syntheticEvents: [{ email: "cc@example.com", suppress: true }],
    });
    await expect(
      mandrill.send(
        email,
        ctx(async () => jsonResponse(answer.slice(1))),
      ),
    ).rejects.toMatchObject({ kind: "permanent", retryable: false });
  });

  it("calls SparkPost without letting it evaluate the message", async () => {
    const seen = await capture(
      sparkpost,
      jsonResponse({ results: { id: "sp_1", total_accepted_recipients: 2 } }),
      { config: { region: "eu" } },
      { ...email, bcc: ["hidden@example.com"], html: "a{b}c {{x}}" },
    );
    expect(seen.url).toBe("https://api.eu.sparkpost.com/api/v1/transmissions");
    expect(seen.headers.authorization).toBe("key");
    expect(seen.headers["idempotency-key"]).toBe("idem-1");
    const open = "{{opening_single_curly()}}";
    const close = "{{closing_single_curly()}}";
    expect(seen.json).toMatchObject({
      recipients: [
        { address: { email: "one@example.com" } },
        { address: { email: "cc@example.com", header_to: "one@example.com" } },
        {
          address: {
            email: "hidden@example.com",
            header_to: "one@example.com",
          },
        },
      ],
      content: {
        from: { email: "ada@example.com", name: "Ada" },
        html: `a{b}c ${open}${open}x${close}${close}`,
        headers: { CC: "cc@example.com" },
      },
    });
    expect(JSON.stringify(seen.json).match(/hidden@example/g)).toHaveLength(1);
  });

  it("calls ZeptoMail with the key's scheme once", async () => {
    const seen = await capture(
      zeptomail,
      jsonResponse({ request_id: "zm_1", message: "OK" }, 201),
      { secrets: { apiKey: "Zoho-enczapikey abc" } },
    );
    expect(seen.url).toBe("https://cpaas.zoho.com/v1.1/email");
    expect(seen.headers.authorization).toBe("Zoho-enczapikey abc");
    expect(seen.json).toMatchObject({
      from: { address: "ada@example.com", name: "Ada" },
      to: [{ email_address: { address: "one@example.com" } }],
      reply_to: [{ address: "reply@example.com" }],
      htmlbody: "<p>Hello</p>",
    });
  });

  it("classifies HTTP 429 as retryable and HTTP 422 as permanent", async () => {
    await expect(
      resend.send(
        email,
        ctx(async () => jsonResponse({ message: "rate limit" }, 429)),
      ),
    ).rejects.toMatchObject({
      retryable: true,
      kind: "retryable",
      status: 429,
    });
    await expect(
      resend.send(
        email,
        ctx(async () => jsonResponse({ message: "invalid from" }, 422)),
      ),
    ).rejects.toMatchObject({
      retryable: false,
      kind: "permanent",
    });
    await expect(
      resend.send(
        email,
        ctx(async () => jsonResponse({ message: "bad key" }, 401)),
      ),
    ).rejects.toMatchObject({
      kind: "auth",
      retryable: true,
    });
  });
});

describe("adapter webhooks", () => {
  const call = { providerId: "p", secrets: { apiKey: "k" }, config: {}, fetch };

  it("parses provider payloads into one event vocabulary", async () => {
    const first = async (value: ReturnType<ProviderAdapter["parseWebhook"]>) =>
      (await value)[0];
    expect(
      await first(
        resend.parseWebhook(
          raw({
            type: "email.bounced",
            data: {
              email_id: "1",
              to: ["a@b.co"],
              bounce: { type: "Permanent", message: "unknown" },
            },
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "bounced",
      suppress: true,
      email: "a@b.co",
    });
    expect(
      await first(
        postmark.parseWebhook(
          raw({
            RecordType: "Bounce",
            Type: "HardBounce",
            MessageID: "pm",
            Email: "a@b.co",
            Description: "gone",
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "bounced",
      suppress: true,
    });
    expect(
      (
        await first(
          postmark.parseWebhook(
            raw({
              RecordType: "Bounce",
              Type: "Transient",
              MessageID: "pm",
              Email: "a@b.co",
            }),
            call,
          ),
        )
      )?.type,
    ).toBe("deferred");
    expect(
      await first(
        sendgrid.parseWebhook(
          raw([
            {
              event: "spamreport",
              email: "a@b.co",
              sg_message_id: "sg.1",
              timestamp: 1,
            },
          ]),
          call,
        ),
      ),
    ).toMatchObject({
      type: "complained",
      suppress: true,
    });
    expect(
      await first(
        mailgun.parseWebhook(
          raw({
            "event-data": {
              event: "failed",
              severity: "permanent",
              recipient: "a@b.co",
              reason: "bounce",
              message: { headers: { "message-id": "mg" } },
            },
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "bounced",
      suppress: true,
    });
    expect(
      (
        await first(
          brevo.parseWebhook(
            raw({ event: "hardBounce", email: "a@b.co", "message-id": "br" }),
            call,
          ),
        )
      )?.type,
    ).toBe("bounced");
    expect(
      await first(
        mailersend.parseWebhook(
          raw({
            type: "activity.soft_bounced",
            data: { email: { id: "ms", recipient: { email: "a@b.co" } } },
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "deferred",
      suppress: false,
    });
    expect(
      (
        await first(
          smtp2go.parseWebhook(
            raw({ event: "unsubscribe", rcpt: "a@b.co", email_id: "s" }),
            call,
          ),
        )
      )?.type,
    ).toBe("unsubscribed");
    expect(
      (
        await first(
          mailjet.parseWebhook(
            raw({ event: "unsub", email: "a@b.co", MessageID: 9 }),
            call,
          ),
        )
      )?.type,
    ).toBe("unsubscribed");
    expect(
      (
        await first(
          mailtrap.parseWebhook(
            raw({
              events: [
                { event: "delivery", email: "a@b.co", message_id: "mt" },
              ],
            }),
            call,
          ),
        )
      )?.type,
    ).toBe("delivered");
    expect(
      await first(
        elasticemail.parseWebhook(
          raw({
            status: "Error",
            to: "a@b.co",
            messageid: "ee",
            category: "NoMailbox",
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "bounced",
      suppress: true,
    });
    expect(
      await first(
        plunk.parseWebhook(
          raw({
            event: "email.bounce",
            data: { email: "a@b.co", emailId: "pl" },
          }),
          call,
        ),
      ),
    ).toMatchObject({
      type: "bounced",
      suppress: true,
    });
    await expect(
      ses.parseWebhook(
        raw({
          notificationType: "Complaint",
          mail: { messageId: "ses" },
          complaint: { complainedRecipients: [{ emailAddress: "a@b.co" }] },
        }),
        call,
      ),
    ).resolves.toMatchObject([
      { type: "complained", email: "a@b.co", suppress: true },
    ]);
  });

  it("parses and verifies Mandrill, SparkPost and ZeptoMail", async () => {
    const batch = JSON.stringify([
      {
        event: "hard_bounce",
        ts: 1700000000,
        _id: "md",
        msg: { _id: "md", email: "a@b.co", diag: "550 gone" },
      },
      { event: "reject", _id: "md2", msg: { email: "c@d.co" } },
    ]);
    const form = {
      rawBody: new URLSearchParams({ mandrill_events: batch }).toString(),
      headers: {},
    };
    expect(await mandrill.parseWebhook(form, call)).toMatchObject([
      { type: "bounced", email: "a@b.co", providerMessageId: "md" },
      { type: "bounced", suppress: false },
    ]);
    const webhookUrl = "https://x.example/hooks/providers/m";
    const signed = (secret: string) => ({
      ...call,
      config: { webhookUrl },
      secrets: { apiKey: "k", webhookSecret: secret },
    });
    const mandrillInput = {
      ...form,
      headers: {
        "x-mandrill-signature": await hmacBase64(
          "SHA-1",
          "secret",
          `${webhookUrl}mandrill_events${batch}`,
        ),
      },
    };
    expect(
      await mandrill.verifyWebhook?.(mandrillInput, signed("secret")),
    ).toBe(true);
    expect(await mandrill.verifyWebhook?.(mandrillInput, signed("other"))).toBe(
      false,
    );
    expect(await mandrill.verifyWebhook?.(form, signed("secret"))).toBe(false);

    expect(
      await sparkpost.parseWebhook(
        raw([
          { msys: {} },
          {
            msys: {
              message_event: {
                type: "bounce",
                bounce_class: "10",
                transmission_id: "sp",
                rcpt_to: "A@b.co",
                timestamp: "1460989507",
              },
            },
          },
          {
            msys: {
              message_event: { type: "bounce", bounce_class: "50" },
            },
          },
        ]),
        call,
      ),
    ).toMatchObject([
      {
        type: "bounced",
        suppress: true,
        email: "a@b.co",
        providerMessageId: "sp",
      },
      { type: "bounced", suppress: false },
    ]);

    const zepto = raw({
      event_name: ["hardbounce"],
      event_message: [
        {
          request_id: "zm",
          event_data: [
            {
              object: "hardbounce",
              details: [
                {
                  bounced_recipient: "a@b.co",
                  diagnostic_message: "bad-mailbox",
                },
              ],
            },
          ],
        },
      ],
    });
    expect(await zeptomail.parseWebhook(zepto, call)).toMatchObject([
      {
        type: "bounced",
        suppress: true,
        email: "a@b.co",
        providerMessageId: "zm",
      },
    ]);
    const mac = await hmacBase64("SHA-256", "secret", zepto.rawBody);
    const zeptoInput = {
      ...zepto,
      headers: {
        "producer-signature": `ts=1;s=${encodeURIComponent(mac)};s-algorithm=HmacSHA256`,
      },
    };
    expect(await zeptomail.verifyWebhook?.(zeptoInput, signed("secret"))).toBe(
      true,
    );
    expect(await zeptomail.verifyWebhook?.(zeptoInput, signed("other"))).toBe(
      false,
    );
    expect(await zeptomail.verifyWebhook?.(zepto, signed("secret"))).toBe(
      false,
    );
  });

  it("verifies Svix and Mailgun signatures", async () => {
    const secret = `whsec_${bytesToBase64(utf8("super-secret-key"))}`;
    const rawBody = JSON.stringify({ type: "email.delivered" });
    const id = "msg_1";
    const timestamp = "1700000000";
    const key = await crypto.subtle.importKey(
      "raw",
      utf8("super-secret-key"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        utf8(`${id}.${timestamp}.${rawBody}`),
      ),
    );
    const signature = `v1,${bytesToBase64(mac)}`;
    const input = {
      rawBody,
      headers: {
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": signature,
      },
    };
    expect(await verifySvix(input, secret)).toBe(true);
    expect(await verifySvix({ ...input, rawBody: "{}" }, secret)).toBe(false);

    const signingKey = "mailgun-key";
    const token = "token";
    const mgKey = await crypto.subtle.importKey(
      "raw",
      utf8(signingKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mgMac = hex(
      await crypto.subtle.sign("HMAC", mgKey, utf8(`${timestamp}${token}`)),
    );
    const mgBody = JSON.stringify({
      signature: { timestamp, token, signature: mgMac },
      "event-data": { event: "delivered" },
    });
    expect(
      await verifyMailgun({ rawBody: mgBody, headers: {} }, signingKey),
    ).toBe(true);
    expect(await verifyMailgun({ rawBody: mgBody, headers: {} }, "other")).toBe(
      false,
    );
  });
});

describe("webhook payloads copied from the official docs", () => {
  const call = { providerId: "p", secrets: { apiKey: "k" }, config: {}, fetch };
  const read = async (adapter: ProviderAdapter, payload: unknown) =>
    adapter.parseWebhook(raw(payload), call);

  it("reads Brevo", async () => {
    // https://developers.brevo.com/docs/transactional-webhooks
    // The docs print "id": xxxxx, which isn't JSON; it is 1 here.
    const common = {
      email: "example@domain.com",
      id: 1,
      date: "2020-10-09 00:00:00",
      ts: 1604933619,
      "message-id": "201798300811.5787683@relay.domain.com",
      ts_event: 1604933654,
      subject: "My first Transactional",
      "X-Mailin-custom": "some_custom_header",
      sending_ip: "xxx.xxx.xxx.xxx",
      template_id: 22,
      tags: ["transac_messages"],
      source: "automation",
      step_id: 2,
      workflow_id: 120,
    };
    const expected = {
      email: "example@domain.com",
      providerMessageId: "201798300811.5787683@relay.domain.com",
      occurredAt: "2020-11-09T14:54:14.000Z",
    };
    for (const [event, type, suppress] of [
      ["delivered", "delivered", false],
      ["hard_bounce", "bounced", true],
      ["invalid_email", "bounced", true],
      ["blocked", "bounced", true],
      ["soft_bounce", "deferred", false],
      ["deferred", "deferred", false],
      ["spam", "complained", true],
      ["unsubscribed", "unsubscribed", true],
      ["unique_opened", "opened", false],
      ["opened", "opened", false],
      ["click", "clicked", false],
    ] as const) {
      expect(await read(brevo, { event, ...common })).toMatchObject([
        { ...expected, type, suppress },
      ]);
    }
    // A hard bounce stays one, whatever its reason says.
    expect(
      await read(brevo, {
        event: "hard_bounce",
        ...common,
        reason: "550 temporary-looking text, timeout",
      }),
    ).toMatchObject([{ type: "bounced", suppress: true }]);
    for (const event of ["request", "error", "proxy_open", "constructor", ""])
      expect(await read(brevo, { event, ...common })).toEqual([]);

    // https://developers.brevo.com/reference/send-transac-email and docs/how-to-use-webhooks:
    // the same id, with angle brackets.
    const id = "<201798300811.5787683@relay.domain.com>";
    const sent = await brevo.send(
      email,
      ctx(async () => jsonResponse({ messageId: id }, 201)),
    );
    expect(sent.providerMessageId).toBe(expected.providerMessageId);
    expect(
      await read(brevo, { event: "delivered", ...common, "message-id": id }),
    ).toMatchObject([expected]);
  });
});

describe("mock provider", () => {
  it("fails over styles of error and synthesizes a bounce", async () => {
    await expect(
      mock.send(email, ctx(fetch, { config: { failMode: "always-429" } })),
    ).rejects.toMatchObject({ status: 429, retryable: true });
    await expect(
      mock.send(email, ctx(fetch, { config: { failMode: "timeout" } })),
    ).rejects.toMatchObject({ kind: "timeout" });
    const result = await mock.send(
      { ...email, to: ["bounce@example.com"], cc: [] },
      ctx(fetch, { config: { failMode: "never" } }),
    );
    expect(result.providerMessageId.startsWith("mock_")).toBe(true);
    expect(result.syntheticEvents?.[0]).toMatchObject({
      type: "bounced",
      email: "bounce@example.com",
      suppress: true,
    });
  });
});

describe("SES signing key", () => {
  it("matches the published AWS example and the empty-payload hash", async () => {
    const key = await deriveSigningKey(
      "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      "20120215",
      "us-east-1",
      "iam",
    );
    expect(hex(key)).toBe(
      "f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d",
    );
    expect(await sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });
});

function raw(body: unknown) {
  return { rawBody: JSON.stringify(body), headers: {} };
}

async function capture(
  adapter: ProviderAdapter,
  response: Response,
  extra: Partial<ProviderCallContext>,
  message: OutboundEmail = email,
): Promise<{
  url: string;
  headers: Record<string, string>;
  json: unknown;
  form?: FormData;
}> {
  let url = "";
  let headers: Record<string, string> = {};
  let json: unknown;
  let form: FormData | undefined;
  const fetchImpl: typeof fetch = async (input, init) => {
    url = String(input);
    headers = Object.fromEntries(new Headers(init?.headers).entries());
    if (typeof init?.body === "string") json = JSON.parse(init.body);
    if (init?.body instanceof FormData) form = init.body;
    return response;
  };
  const result = await adapter.send(message, ctx(fetchImpl, extra));
  expect(result.providerMessageId.length).toBeGreaterThan(0);
  return { url, headers, json, form };
}
