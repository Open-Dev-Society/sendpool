import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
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
          email_info: {
            to: [{ email_address: { address: "a@b.co", name: "A" } }],
          },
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
    const then = new Date(1_700_000_000_000);
    expect(await verifySvix(input, secret, then)).toBe(true);
    expect(await verifySvix({ ...input, rawBody: "{}" }, secret, then)).toBe(
      false,
    );
    // https://docs.svix.com/receiving/verifying-payloads/how-manual : its own example.
    const published = {
      rawBody: '{"event_type":"ping","data":{"success":true}}',
      headers: {
        "svix-id": "msg_loFOjxBNrRLzqYUf",
        "svix-timestamp": "1731705121",
        "svix-signature": "v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=",
      },
    };
    const key2 = "whsec_plJ3nmyCDGBKInavdOK15jsl";
    const at = (seconds: number) => new Date((1731705121 + seconds) * 1000);
    expect(await verifySvix(published, key2, at(299))).toBe(true);
    expect(await verifySvix(published, key2, at(301))).toBe(false);
    expect(await verifySvix(published, key2, at(-301))).toBe(false);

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
    // A subaccount's event, checked with the primary account's key.
    const fromSubaccount = (parent: string) => ({
      rawBody: JSON.stringify({
        signature: {
          timestamp,
          token,
          signature: "0".repeat(64),
          "parent-signature": parent,
        },
      }),
      headers: {},
    });
    expect(await verifyMailgun(fromSubaccount(mgMac), signingKey)).toBe(true);
    expect(await verifyMailgun(fromSubaccount("0"), signingKey)).toBe(false);
  });
});

describe("webhook payloads copied from the official docs", () => {
  const call = { providerId: "p", secrets: { apiKey: "k" }, config: {}, fetch };
  const read = async (adapter: ProviderAdapter, payload: unknown) =>
    adapter.parseWebhook(raw(payload), call);
  /** Copied from the page each service's "source" names, not retyped. */
  const docs = JSON.parse(
    readFileSync(new URL("./webhook-examples.json", import.meta.url), "utf8"),
    // biome-ignore lint/suspicious/noExplicitAny: the payloads are whatever the docs show
  ) as Record<string, Record<string, any>>;
  const example = (service: string, name: string) => {
    const payload = docs[service]?.[name];
    if (!payload) throw new Error(`No ${service} example "${name}".`);
    return payload;
  };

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

  it("reads Resend", async () => {
    const see = (name: string) => read(resend, example("resend", name));
    const id = "56761188-7520-42d8-8898-ff6fc54ce618";
    const to = { email: "delivered@resend.dev", providerMessageId: id };
    expect(await see("delivered")).toEqual([
      {
        ...to,
        type: "delivered",
        suppress: false,
        reason: undefined,
        occurredAt: "2026-02-22T23:41:12.126Z",
      },
    ]);
    for (const [name, type, suppress] of [
      ["bounced", "bounced", true],
      ["suppressed", "bounced", true],
      ["complained", "complained", true],
      ["delivery-delayed", "deferred", false],
      ["clicked", "clicked", false],
    ] as const)
      expect(await see(name)).toMatchObject([{ ...to, type, suppress }]);
    // An empty quota says nothing about the address.
    expect(await see("failed")).toMatchObject([
      {
        ...to,
        type: "bounced",
        suppress: false,
        reason: "reached_daily_quota",
      },
    ]);
    // The page names these types without a payload for them.
    const bounced = example("resend", "bounced");
    const typed = (type: string, recipients = ["a@b.co"]) =>
      read(resend, {
        ...bounced,
        data: { ...bounced.data, to: recipients, bounce: { type } },
      });
    for (const type of ["Transient", "Temporary"])
      expect(await typed(type)).toMatchObject([
        { type: "deferred", suppress: false },
      ]);
    expect(await typed("Undetermined")).toMatchObject([
      { type: "bounced", suppress: false },
    ]);
    expect(await typed("Permanent", ["a@b.co", "Cy <C@d.co>"])).toMatchObject([
      { email: "a@b.co", suppress: true },
      { email: "c@d.co", suppress: true },
    ]);
    expect(await read(resend, { type: "email.scheduled", data: {} })).toEqual(
      [],
    );
  });

  it("reads SendGrid", async () => {
    const see = (name: string) => read(sendgrid, example("sendgrid", name));
    const sent = await sendgrid.send(
      email,
      ctx(
        async () =>
          new Response(null, {
            status: 202,
            headers: { "x-message-id": "14c5d75ce93.dfd.64b469" },
          }),
      ),
    );
    const to = { ...sent, email: "alex@example.com" };
    for (const [name, type, suppress] of [
      ["delivered", "delivered", false],
      ["hard bounce", "bounced", true],
      ["soft bounce", "deferred", false],
      ["deferred", "deferred", false],
      ["dropped", "bounced", true],
      ["complaint", "complained", true],
      ["unsubscribe", "unsubscribed", true],
    ] as const)
      expect(await see(name)).toMatchObject([
        { ...to, type, suppress, occurredAt: "2017-12-15T00:59:29.000Z" },
      ]);
    const [dropped] = example("sendgrid", "dropped");
    for (const reason of ["Invalid Template", "Expired"])
      expect(await read(sendgrid, [{ ...dropped, reason }])).toMatchObject([
        { type: "bounced", suppress: false },
      ]);
    // "In the case of a delayed or asynchronous bounce, Twilio doesn't return the message ID."
    const [{ sg_message_id: _, ...late }] = example("sendgrid", "hard bounce");
    expect(await read(sendgrid, [late])).toMatchObject([to]);
  });

  it("verifies SendGrid's signature", async () => {
    // From SendGrid's own library: packages/eventwebhook/src/eventwebhook.spec.js
    const publicKey =
      "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE83T4O/n84iotIvIW4mdBgQ/7dAfSmpqIM8kF9mN1flpVKS3GRqe62gw+2fNNRaINXvVpiglSI8eNEc6wEA3F+g==";
    const rawBody = `${JSON.stringify([
      {
        email: "hello@world.com",
        event: "dropped",
        reason: "Bounced Address",
        sg_event_id: "ZHJvcC0xMDk5NDkxOS1MUnpYbF9OSFN0T0doUTRrb2ZTbV9BLTA",
        sg_message_id:
          "LRzXl_NHStOGhQ4kofSm_A.filterdrecv-p3mdw1-756b745b58-kmzbl-18-5F5FC76C-9.0",
        "smtp-id": "<LRzXl_NHStOGhQ4kofSm_A@ismtpd0039p1iad1.sendgrid.net>",
        timestamp: 1600112492,
      },
    ])}\r\n`;
    const headers = {
      "x-twilio-email-event-webhook-signature":
        "MEUCIGHQVtGj+Y3LkG9fLcxf3qfI10QysgDWmMOVmxG0u6ZUAiEAyBiXDWzM+uOe5W0JuG+luQAbPIqHh89M15TluLtEZtM=",
      "x-twilio-email-event-webhook-timestamp": "1600112502",
    };
    const verify = (input: object, webhookSecret = publicKey) =>
      sendgrid.verifyWebhook?.(
        { rawBody, headers, ...input },
        { ...call, secrets: { apiKey: "k", webhookSecret } },
      );
    expect(await verify({})).toBe(true);
    expect(
      await sendgrid.parseWebhook({ rawBody, headers }, call),
    ).toMatchObject([{ providerMessageId: "LRzXl_NHStOGhQ4kofSm_A" }]);
    expect(await verify({ rawBody: rawBody.trim() })).toBe(false);
    expect(
      await verify({
        headers: {
          ...headers,
          "x-twilio-email-event-webhook-timestamp": "1600112503",
        },
      }),
    ).toBe(false);
    for (const signature of ["", "AAAA", "!", "MEUCIGHQ"])
      expect(
        await verify({
          headers: {
            ...headers,
            "x-twilio-email-event-webhook-signature": signature,
          },
        }),
      ).toBe(false);
    // The key is public, so it must not work as a password.
    expect(
      await verify({ headers: { "x-sendpool-webhook-secret": publicKey } }),
    ).toBe(false);
    // Any other secret is still a password, and a signature doesn't replace it.
    const shared = { headers: { authorization: "Bearer hunter2" } };
    expect(await verify(shared, "hunter2")).toBe(true);
    expect(await verify({}, "hunter2")).toBe(false);
  });

  it("reads Mailgun", async () => {
    // The page shows what "event-data" holds, and the signing page puts "signature" beside it.
    const see = (name: string, change: object = {}) =>
      read(mailgun, {
        signature: {},
        "event-data": { ...example("mailgun", name), ...change },
      });
    const sent = await mailgun.send(
      email,
      ctx(
        async () =>
          jsonResponse({
            id: "<20260203192030.53383e583ab41f62@sample.mailgun.com>",
          }),
        { config: { domain: "sample.mailgun.com" } },
      ),
    );
    expect(await see("delivered")).toMatchObject([
      {
        ...sent,
        type: "delivered",
        suppress: false,
        email: "recipient@sample.mailgun.com",
        occurredAt: "2026-02-03T19:20:31.658Z",
      },
    ]);
    expect(await see("permanent failed")).toMatchObject([
      {
        type: "bounced",
        suppress: true,
        email: "badrecipient@sample.mailgun.com",
      },
    ]);
    expect(await see("temporary failed")).toMatchObject([
      { type: "deferred", suppress: false },
    ]);
    expect(await see("spam complaint")).toMatchObject([
      { type: "complained", suppress: true },
    ]);
    expect(await see("unsubscribed")).toMatchObject([
      { type: "unsubscribed", suppress: true },
    ]);
    expect(await see("clicked")).toMatchObject([
      { type: "clicked", reason: "https://sample.mailgun.com" },
    ]);
    // "permanent" covers these too, by the definitions on the reporting page.
    const soft = { "delivery-status": { "bounce-type": "soft" } };
    expect(await see("permanent failed", soft)).toMatchObject([
      { type: "deferred", suppress: false },
    ]);
    const old = { reason: "old", "delivery-status": {} };
    expect(await see("permanent failed", old)).toMatchObject([
      { type: "bounced", suppress: false },
    ]);
    const refused = { reason: "suppress-bounce", "delivery-status": {} };
    expect(await see("permanent failed", refused)).toMatchObject([
      { type: "bounced", suppress: true },
    ]);
    // With redaction on there is no address to suppress.
    const redacted = await see("permanent failed", { recipient: "[REDACTED]" });
    expect(redacted[0]?.email).toBeUndefined();
  });

  it("reads Postmark", async () => {
    const see = (name: string, change: object = {}) =>
      read(postmark, { ...example("postmark", name), ...change });
    const to = {
      email: "margareth@nasa.com",
      providerMessageId: "883953f4-6105-42a2-a16a-77a8eac79483",
      occurredAt: "2026-11-05T16:33:54.9070259Z",
    };
    expect(await see("delivery")).toMatchObject([
      { ...to, type: "delivered", suppress: false },
    ]);
    expect(await see("bounce")).toMatchObject([
      { ...to, type: "bounced", suppress: true },
    ]);
    expect(await see("spam-complaint")).toMatchObject([
      { ...to, type: "complained", suppress: true },
    ]);
    expect(await see("subscription-change")).toMatchObject([
      { ...to, type: "bounced", suppress: true },
    ]);
    // https://postmarkapp.com/developer/api/bounce-api#bounce-types
    for (const Type of ["Transient", "SoftBounce", "DnsError"])
      expect(await see("bounce", { Type })).toMatchObject([
        { type: "deferred", suppress: false },
      ]);
    for (const Type of [
      "Blocked",
      "SpamNotification",
      "DMARCPolicy",
      "Unknown",
    ])
      expect(await see("bounce", { Type })).toMatchObject([
        { type: "bounced", suppress: false },
      ]);
    for (const Type of ["AutoResponder", "Subscribe", "SomethingNew"])
      expect(await see("bounce", { Type })).toEqual([]);
    expect(
      await see("subscription-change", {
        SuppressionReason: "ManualSuppression",
      }),
    ).toMatchObject([{ type: "unsubscribed", suppress: true }]);
    expect(
      await see("subscription-change", {
        SuppressSending: false,
        SuppressionReason: null,
      }),
    ).toEqual([]);
  });

  it("reads SES", async () => {
    // SNS delivers the documented object as a string in "Message".
    const see = (name: string, change: object = {}) =>
      read(ses, {
        Type: "Notification",
        Message: JSON.stringify({ ...example("ses", name), ...change }),
      });
    expect(await see("notification bounce")).toMatchObject([
      {
        type: "bounced",
        suppress: true,
        email: "jane@example.com",
        providerMessageId:
          "00000138111222aa-33322211-cccc-cccc-cccc-ddddaaaa0680-000000",
        occurredAt: "2016-01-27T14:59:38.237Z",
      },
    ]);
    expect(await see("notification complaint")).toMatchObject([
      { type: "complained", suppress: true, email: "richard@example.com" },
    ]);
    expect(await see("notification delivery")).toMatchObject([
      { type: "delivered", suppress: false, email: "jane@example.com" },
    ]);
    const to = {
      email: "recipient@example.com",
      providerMessageId:
        "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
    };
    for (const [name, type, suppress] of [
      ["event delivery", "delivered", false],
      ["event bounce", "bounced", true],
      ["event complaint", "complained", true],
      ["event deliverydelay", "deferred", false],
      ["event click", "clicked", false],
    ] as const)
      expect(await see(name)).toMatchObject([{ ...to, type, suppress }]);

    // This example's only destination is the sender.
    expect(await see("event reject")).toMatchObject([
      { type: "bounced", suppress: false, reason: "Bad content" },
    ]);

    const bounce = (bounceType: string, bounceSubType: string) =>
      see("notification bounce", {
        bounce: {
          ...example("ses", "notification bounce").bounce,
          bounceType,
          bounceSubType,
        },
      });
    expect(await bounce("Transient", "MailboxFull")).toMatchObject([
      { type: "deferred", suppress: false },
    ]);
    expect(await bounce("Undetermined", "Undetermined")).toMatchObject([
      { type: "bounced", suppress: false },
    ]);
    expect(await bounce("Transient", "AutoReply")).toEqual([]);
    expect(
      await see("notification complaint", {
        complaint: {
          complainedRecipients: [{ emailAddress: "richard@example.com" }],
          complaintFeedbackType: "not-spam",
        },
      }),
    ).toEqual([]);
  });

  it("only confirms an SNS topic at SNS", async () => {
    const visited: string[] = [];
    const confirm = (SubscribeURL: string) =>
      ses.parseWebhook(
        raw({ Type: "SubscriptionConfirmation", SubscribeURL }),
        {
          ...call,
          fetch: async (url) => {
            visited.push(String(url));
            return new Response();
          },
        },
      );
    const url =
      "https://sns.us-east-2.amazonaws.com/?Action=ConfirmSubscription";
    for (const other of [
      "http://sns.us-east-2.amazonaws.com/",
      "https://bucket.s3.amazonaws.com/",
      "https://sns.us-east-2.amazonaws.com.evil.example/",
      "nonsense",
    ])
      await confirm(other);
    await confirm(url);
    expect(visited).toEqual([url]);
  });

  const secret = "hunter2";
  const signed = async (rawBody: string, header: string, key = secret) => ({
    rawBody,
    headers: {
      [header]: createHmac("sha256", key).update(rawBody).digest("hex"),
    },
  });
  const guarded = { ...call, secrets: { apiKey: "k", webhookSecret: secret } };

  it("reads and verifies MailerSend", async () => {
    const see = (name: string) => read(mailersend, example("mailersend", name));
    const sent = await mailersend.send(
      email,
      ctx(
        async () =>
          new Response(null, {
            status: 202,
            headers: { "x-message-id": "6892766ae78995a317577aa1" },
          }),
      ),
    );
    const to = { ...sent, email: "test@mailersend.com" };
    for (const [name, type, suppress] of [
      ["delivered", "delivered", false],
      ["hard_bounced", "bounced", true],
      ["soft_bounced", "deferred", false],
      ["deferred", "deferred", false],
      ["spam_complaint", "complained", true],
      ["unsubscribed", "unsubscribed", true],
      ["clicked", "clicked", false],
      // Its example is "on_hold", which isn't a bounce or a complaint.
      ["suppressed", "bounced", false],
    ] as const)
      expect(await see(`activity.${name}`)).toMatchObject([
        { ...to, type, suppress },
      ]);
    const held = example("mailersend", "activity.suppressed");
    expect(
      await read(mailersend, {
        ...held,
        data: { ...held.data, meta: { suppression_reason: "hard_bounced" } },
      }),
    ).toMatchObject([{ type: "bounced", suppress: true }]);

    const { rawBody } = raw(example("mailersend", "activity.delivered"));
    const test = raw(example("mailersend", "webhook.test")).rawBody;
    const testKey = "test_Am3L1GuOIc4blLUuHqAPxxwkZaJyEk8G";
    const verify = (input: { rawBody: string; headers: object }) =>
      mailersend.verifyWebhook?.(input as never, guarded);
    expect(await verify(await signed(rawBody, "signature"))).toBe(true);
    expect(await verify(await signed(rawBody, "signature", "other"))).toBe(
      false,
    );
    expect(await verify({ rawBody, headers: {} })).toBe(false);
    // The printed test secret opens the door for the test request only.
    expect(await verify(await signed(test, "signature", testKey))).toBe(true);
    expect(await verify({ rawBody: test, headers: {} })).toBe(false);
    expect(await verify(await signed(rawBody, "signature", testKey))).toBe(
      false,
    );
    expect(await read(mailersend, JSON.parse(test))).toEqual([]);
  });

  it("reads and verifies Mailtrap", async () => {
    const see = (name: string) => read(mailtrap, example("mailtrap", name));
    const to = {
      email: "receiver@example.com",
      providerMessageId: "1df37d17-0286-4d8b-8edf-bc4ec5be86e6",
      occurredAt: "2024-10-11T18:01:40.000Z",
    };
    for (const [name, type, suppress] of [
      ["delivery", "delivered", false],
      ["bounce", "bounced", true],
      ["soft bounce", "deferred", false],
      ["spam", "complained", true],
      ["unsubscribe", "unsubscribed", true],
      ["click", "clicked", false],
      // "Your account has reached its daily sending limit."
      ["suspension", "bounced", false],
      // "Recipient in suppression list. Reason: unsubscription"
      ["reject", "bounced", true],
    ] as const)
      expect(await see(name)).toMatchObject([{ ...to, type, suppress }]);

    const lines = ["bounce", "soft bounce"]
      .map((name) => JSON.stringify(example("mailtrap", name).events[0]))
      .join("\n");
    expect(
      await mailtrap.parseWebhook({ rawBody: `${lines}\n`, headers: {} }, call),
    ).toMatchObject([{ type: "bounced" }, { type: "deferred" }]);

    const verify = (input: { rawBody: string; headers: object }) =>
      mailtrap.verifyWebhook?.(input as never, guarded);
    expect(await verify(await signed(lines, "mailtrap-signature"))).toBe(true);
    expect(await verify(await signed(lines, "mailtrap-signature", "x"))).toBe(
      false,
    );
    expect(await verify({ rawBody: lines, headers: {} })).toBe(false);
  });

  it("reads SMTP2GO", async () => {
    // https://developers.smtp2go.com/docs/webhooks-overview lists the fields and shows no payload.
    const see = (fields: Record<string, string>) =>
      read(smtp2go, {
        rcpt: "a@b.co",
        email_id: "1er8bV-6Tw0Mi-7h",
        ...fields,
      });
    const to = { email: "a@b.co", providerMessageId: "1er8bV-6Tw0Mi-7h" };
    for (const [fields, type, suppress] of [
      [{ event: "delivered" }, "delivered", false],
      [{ event: "bounce", bounce: "hard" }, "bounced", true],
      [{ event: "bounce", bounce: "soft" }, "deferred", false],
      [{ event: "spam" }, "complained", true],
      [{ event: "unsubscribe" }, "unsubscribed", true],
      [{ event: "reject" }, "bounced", false],
    ] as const)
      expect(await see(fields)).toMatchObject([{ ...to, type, suppress }]);
    for (const event of ["processed", "resubscribe", "sms_delivered"])
      expect(await see({ event })).toEqual([]);
    expect(
      await smtp2go.parseWebhook(
        {
          rawBody: "event=bounce&bounce=hard&rcpt=a%40b.co&email_id=1",
          headers: {},
        },
        call,
      ),
    ).toMatchObject([{ type: "bounced", suppress: true, email: "a@b.co" }]);
  });

  it("reads Mailjet", async () => {
    const see = (name: string, change: object = {}) =>
      read(mailjet, { ...example("mailjet", name), ...change });
    for (const [name, type, suppress] of [
      ["sent", "delivered", false],
      ["bounce", "bounced", true],
      ["blocked", "bounced", true],
      ["spam", "complained", true],
      ["unsub", "unsubscribed", true],
      ["click", "clicked", false],
    ] as const)
      expect(await see(name)).toMatchObject([
        { type, suppress, email: example("mailjet", name).email },
      ]);
    expect(await see("bounce", { hard_bounce: false })).toMatchObject([
      { type: "deferred", suppress: false },
    ]);
    for (const error of [
      "duplicate in campaign",
      "content blocked",
      "preblocked",
    ])
      expect(await see("blocked", { error })).toMatchObject([
        { type: "bounced", suppress: false },
      ]);

    // The ids are past what a JavaScript number holds, and 1152921504606846977 is one of them.
    const id = "1152921504606846977";
    const recipient = (last: string) =>
      `{"Email":"a@b.co","MessageUUID":"123","MessageID":${last},"MessageHref":"https://api.mailjet.com/v3/message/${last}"}`;
    const sent = await mailjet.send(
      email,
      ctx(
        async () =>
          new Response(
            `{"Messages":[{"Status":"success","To":[${recipient(id)}],"Cc":[${recipient("458")}],"Bcc":[]}]}`,
          ),
      ),
    );
    expect(sent).toEqual({ providerMessageId: id, messageIds: [id, "458"] });
    expect(
      await mailjet.parseWebhook(
        {
          rawBody: `[{"event":"sent","time":1433333949,"MessageID":${id},"email":"a@b.co"}]`,
          headers: {},
        },
        call,
      ),
    ).toMatchObject([{ providerMessageId: id }]);
  });

  it("reads Plunk", async () => {
    const payload = example("plunk", "default payload");
    const see = (event: object, contact: object = {}) =>
      read(plunk, {
        ...payload,
        contact: { ...payload.contact, ...contact },
        event,
      });
    const to = {
      email: "user@example.com",
      providerMessageId: "ac32f08e-c6b9-45d3-9824-a73dff1e3bbf",
    };
    expect(await see(payload.event)).toMatchObject([
      { ...to, type: "bounced", suppress: true },
    ]);
    for (const [name, type, suppress] of [
      ["delivery", "delivered", false],
      ["permanent bounce", "bounced", true],
      ["transient bounce", "deferred", false],
      ["complaint", "complained", true],
      ["click", "clicked", false],
    ] as const)
      expect(await see(example("plunk", name))).toMatchObject([
        { ...to, type, suppress },
      ]);
    const { bouncedAt: _, bounceType: __, ...base } = payload.event;
    expect(await see({ ...base, suppressedByProvider: true })).toMatchObject([
      { type: "bounced", suppress: true },
    ]);
    for (const event of [{}, { reason: "bounce" }])
      expect(await see(event, { subscribed: false })).toMatchObject([
        { type: "unsubscribed", suppress: true, email: to.email },
      ]);
    expect(await see({})).toEqual([]);
    const segment = { segmentId: "seg_abc123", segmentName: "VIP Users" };
    expect(await see(segment, { subscribed: false })).toEqual([]);
  });

  it("reads and verifies Elastic Email", async () => {
    const see = (name: string, change: object = {}) =>
      read(elasticemail, { ...example("elasticemail", name), ...change });
    for (const [name, type, suppress, last] of [
      ["Sent", "delivered", false, 1],
      ["Clicked", "clicked", false, 3],
      ["Error", "bounced", true, 4],
      ["AbuseReport", "complained", true, 5],
      ["Unsubscribed", "unsubscribed", true, 6],
    ] as const)
      expect(await see(name)).toMatchObject([
        {
          type,
          suppress,
          email: example("elasticemail", name).to,
          providerMessageId: `EXAMPLE-MESSAGE-ID-000${last}`,
        },
      ]);
    for (const category of ["GreyListed", "Throttled", "Timeout"])
      expect(await see("Error", { category })).toMatchObject([
        { type: "deferred", suppress: false },
      ]);
    for (const category of ["Spam", "BlackListed", "SPFProblem", "Unknown"])
      expect(await see("Error", { category })).toMatchObject([
        { type: "bounced", suppress: false, reason: category },
      ]);
    // The test event on save: lowercase, and not a real email.
    expect(await see("Clicked", { status: "opened" })).toEqual([]);

    // The docs' GET request for an Error event, on one line.
    const url =
      "/webhook?token=hunter2&transaction=00000000-0000-4000-8000-000000000004&to=nobody%40example.com&from=hello%40yourdomain.com&subject=Your%20invoice&date=9%2F29%2F2026%201%3A02%3A03%20PM&status=Error&channel=&account=you%40yourdomain.com&category=NoMailbox&postback=order-1042&messageid=EXAMPLE-MESSAGE-ID-0004";
    const get = { rawBody: "", headers: {}, method: "GET", url };
    expect(await elasticemail.parseWebhook(get, call)).toEqual(
      await see("Error"),
    );
    const at = { ...guarded, now: new Date(1_790_000_000_000) };
    const verify = (input: object) =>
      elasticemail.verifyWebhook?.({ ...get, ...input }, at);
    expect(await verify({})).toBe(true);
    expect(await verify({ url: url.replace("hunter2", "x") })).toBe(false);
    expect(await verify({ url: undefined })).toBe(false);

    const { rawBody } = raw(example("elasticemail", "Error"));
    const sign = (seconds: number, key = secret) => {
      const mac = createHmac("sha256", key)
        .update(`${seconds}\nPOST\n/webhook?v=2\n${rawBody}`)
        .digest("hex");
      return {
        rawBody,
        method: "POST",
        url: "/webhook?v=2",
        headers: {
          "x-elasticemail-timestamp": String(seconds),
          "x-elasticemail-signature": `v1=${"0".repeat(64)}, v1=${mac}`,
        },
      };
    };
    expect(await verify(sign(1790000000))).toBe(true);
    expect(await verify(sign(1789999699))).toBe(false);
    expect(await verify(sign(1790000000, "other"))).toBe(false);
    expect(await verify({ ...sign(1790000000), url: "/other" })).toBe(false);
  });

  it("reads SparkPost", async () => {
    const payload = example("sparkpost", "bounce");
    const see = (change: object = {}) =>
      read(sparkpost, [
        {
          msys: { message_event: { ...payload.msys.message_event, ...change } },
        },
      ]);
    const to = {
      email: "recipient@example.com",
      providerMessageId: "65832150921904138",
      occurredAt: "2016-04-18T14:25:07.000Z",
    };
    // Its class is 1, "Undetermined": an IP on a block list, not a bad address.
    expect(await see()).toMatchObject([
      { ...to, type: "bounced", suppress: false },
    ]);
    for (const bounce_class of ["10", "30", "90"])
      expect(await see({ bounce_class })).toMatchObject([
        { type: "bounced", suppress: true },
      ]);
    for (const bounce_class of ["20", "22", "70"])
      expect(await see({ bounce_class })).toMatchObject([
        { type: "deferred", suppress: false },
      ]);
    expect(await see({ bounce_class: "51" })).toMatchObject([
      { type: "bounced", suppress: false },
    ]);
    expect(await see({ bounce_class: "60" })).toEqual([]);
    const { bounce_class: _, ...other } = payload.msys.message_event;
    for (const [type, expected, suppress] of [
      ["delivery", "delivered", false],
      ["spam_complaint", "complained", true],
      ["list_unsubscribe", "unsubscribed", true],
    ] as const)
      expect(
        await read(sparkpost, [{ msys: { any_event: { ...other, type } } }]),
      ).toMatchObject([{ ...to, type: expected, suppress }]);
  });

  it("reads Mandrill", async () => {
    // https://mailchimp.com/developer/transactional/docs/webhooks/#message-events names the
    // fields and shows no payload. The one in the guide is an open, cut short.
    const see = (event: string) =>
      mandrill.parseWebhook(
        {
          rawBody: new URLSearchParams({
            mandrill_events: JSON.stringify([
              {
                event,
                ts: 1365111111,
                _id: "7761629",
                msg: { email: "flowerfriend@example.com", _id: "7761629" },
              },
            ]),
          }).toString(),
          headers: {},
        },
        call,
      );
    for (const [name, type, suppress] of [
      ["delivered", "delivered", false],
      ["hard_bounce", "bounced", true],
      ["soft_bounce", "deferred", false],
      ["deferral", "deferred", false],
      ["spam", "complained", true],
      ["unsub", "unsubscribed", true],
      ["reject", "bounced", false],
      ["open", "opened", false],
    ] as const)
      expect(await see(name)).toMatchObject([
        {
          type,
          suppress,
          email: "flowerfriend@example.com",
          providerMessageId: "7761629",
          occurredAt: "2013-04-04T21:31:51.000Z",
        },
      ]);
    expect(await see("send")).toEqual([]);
  });

  it("reads ZeptoMail", async () => {
    // https://www.zoho.com/cpaas/help/webhooks.html describes every field and shows no payload.
    const see = (object: string, addresses = ["a@b.co"], details = {}) =>
      read(zeptomail, {
        event_name: [object],
        event_message: [
          {
            request_id: "zm",
            email_info: {
              to: addresses.map((address) => ({ email_address: { address } })),
            },
            event_data: [{ object, details: [details] }],
          },
        ],
      });
    for (const [object, type, suppress] of [
      ["hardbounce", "bounced", true],
      ["softbounce", "deferred", false],
      ["fbl_complaint", "complained", true],
      ["email_open", "opened", false],
      ["email_link_click", "clicked", false],
    ] as const)
      expect(await see(object)).toMatchObject([
        { type, suppress, email: "a@b.co", providerMessageId: "zm" },
      ]);
    const fbl = { fblFrom: "c@d.co" };
    expect(await see("fbl_complaint", ["a@b.co", "c@d.co"], fbl)).toMatchObject(
      [{ email: "c@d.co" }],
    );
    // It doesn't say which of the two bounced.
    const [bounce] = await see("hardbounce", ["a@b.co", "c@d.co"]);
    expect(bounce?.email).toBeUndefined();
    expect(
      await read(zeptomail, {
        event_message: [
          {
            sms_info: {},
            event_data: [{ object: "sms_delivered", details: [{}] }],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("ignores what it doesn't know, for every service", async () => {
    const bodies = [
      "",
      "nonsense",
      "null",
      "[]",
      "[null, 1]",
      '{"event":"constructor","type":"constructor","status":"constructor"}',
      '{"RecordType":"Bounce","Type":"toString"}',
      '{"event-data":{"event":"hasOwnProperty"}}',
      "mandrill_events=%5B%7B%22event%22%3A%22constructor%22%7D%5D",
    ];
    for (const adapter of listAdapters())
      for (const rawBody of bodies)
        expect(
          await adapter.parseWebhook({ rawBody, headers: {} }, call),
          `${adapter.id} ${rawBody}`,
        ).toEqual([]);
    // A timestamp that isn't one doesn't lose the event.
    expect(
      await read(brevo, { event: "spam", email: "a@b.co", ts_event: "soon" }),
    ).toMatchObject([{ type: "complained", occurredAt: undefined }]);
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
