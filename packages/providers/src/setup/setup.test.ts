import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { describe, expect, it } from "vitest";
import { getAdapter } from "../index.ts";
import { type SetupDomain, getSetup, parseDomain } from "./index.ts";
import { fullName } from "./shared.ts";

type Answer = [status: number, body: unknown];
/** The answers per "METHOD path", in the order they are asked for. The last one repeats. */
type Answers = Record<string, Answer | Answer[]>;
type Sent = { call: string; body: unknown; headers: Record<string, string> };

const HOOK = "https://pool.example.net/hooks/providers/one";

function fake(kind: string, answers: Answers, over = {}) {
  const sent: Sent[] = [];
  const left = new Map(
    Object.entries(answers).map(([call, value]) => [
      call,
      Array.isArray(value[0]) ? ([...value] as Answer[]) : [value as Answer],
    ]),
  );
  const ctx: ProviderCallContext = {
    providerId: "one",
    secrets: { apiKey: "test-key", apiSecret: "test-secret" },
    config: {},
    now: new Date("2026-12-23T00:00:00Z"),
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const call = `${init?.method} ${url.pathname}${url.search}`;
      const body = init?.body;
      sent.push({
        call,
        body:
          body instanceof FormData
            ? [...body.entries()].map(([key, value]) => `${key}=${value}`)
            : String(body ?? "").startsWith("{")
              ? JSON.parse(String(body))
              : (body ?? undefined),
        headers: init?.headers as Record<string, string>,
      });
      const queue = left.get(call);
      const answer = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      if (!answer) throw new Error(`Unexpected call: ${call}`);
      return new Response(
        answer[1] === null ? null : JSON.stringify(answer[1]),
        { status: answer[0] },
      );
    },
    ...over,
  };
  const calls = () => sent.map(({ call }) => call);
  return { setup: getSetup(kind), ctx, sent, calls };
}

describe("parseDomain", () => {
  it("accepts domain names and writes them the DNS way", () => {
    expect(parseDomain(" Mail.Example.com. ")).toBe("mail.example.com");
    expect(parseDomain("münchen.de")).toBe("xn--mnchen-3ya.de");
  });
  it.each([
    "",
    "localhost",
    "https://example.com",
    "example.com/path",
    "ada@example.com",
    "exa mple.com",
    "-a.example.com",
    "a..example.com",
    "127.0.0.1",
    "example.com:80",
    "../../v3/user",
    `${"a".repeat(64)}.com`,
    null,
    7,
  ])("refuses %j", (value) => expect(parseDomain(value)).toBeUndefined());
});

describe("fullName", () => {
  it.each([
    ["@", "example.com", "example.com"],
    ["send", "example.com", "send.example.com"],
    ["send", "up.example.com", "send.up.example.com"],
    ["send.up", "up.example.com", "send.up.example.com"],
    [
      "resend._domainkey.a.b",
      "a.b.example.com",
      "resend._domainkey.a.b.example.com",
    ],
    ["send", "send.example.com", "send.send.example.com"],
    ["links.example.com.", "example.com", "links.example.com"],
  ])("%s at %s is %s", (name, domain, full) =>
    expect(fullName(name, domain)).toBe(full),
  );
});

/** From https://resend.com/docs/api-reference/domains/get-domain */
const resendDomain = (status: string) => ({
  object: "domain",
  id: "d91cd9bd",
  name: "example.com",
  status,
  region: "us-east-1",
  records: [
    {
      record: "SPF",
      name: "send",
      type: "MX",
      ttl: "Auto",
      status,
      value: "feedback-smtp.us-east-1.amazonses.com",
      priority: 10,
    },
    {
      record: "SPF",
      name: "send",
      value: '"v=spf1 include:amazonses.com ~all"',
      type: "TXT",
      ttl: "Auto",
      status,
    },
    {
      record: "DKIM",
      name: "resend._domainkey",
      value: "p=MIGfMA0GCSqGSIb3DQEB",
      type: "TXT",
      status,
      ttl: "Auto",
    },
    {
      record: "Tracking",
      name: "links.example.com",
      type: "CNAME",
      value: "links1.resend-dns.com",
      ttl: "Auto",
      status: "not_started",
    },
  ],
});

/** From https://developers.brevo.com/reference/get-domain-configuration */
const brevoDomain = (ok: boolean) => ({
  domain: "example.com",
  verified: ok,
  authenticated: ok,
  dns_records: {
    brevo_code: {
      host_name: "@",
      type: "TXT",
      value: "brevo-code=xyz789abc123",
      status: ok,
    },
    dkim_record: {
      host_name: "mail._domainkey",
      type: "TXT",
      value: "v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEB",
      status: true,
    },
    dmarc_record: {
      host_name: "_dmarc",
      type: "TXT",
      value: "v=DMARC1; p=none; rua=mailto:dmarc@example.com",
      status: ok,
    },
  },
});

type Case = {
  id: string;
  over?: Partial<ProviderCallContext>;
  /** What the service answers while example.com is missing, is waiting for DNS, and is ready. */
  list: Answers;
  listed: SetupDomain[];
  add: Answers;
  /** The call that makes it, which must not happen when it's there. */
  adds: string;
  added: SetupDomain;
  addAgain: Answers;
  verify: Answers;
  verifies: string;
  verified: SetupDomain;
  /** The docs' or the real answer to a key that may not do this. */
  limited?: { answers: Answers; says: RegExp };
  /** What the service really answered to a fake key on 23 December 2026. */
  wrong: Answer;
  /** The same answer goes to a key that may only send, so it never says "wrong". */
  unclear?: true;
};

const CASES: Case[] = [
  {
    id: "resend",
    list: {
      "GET /domains?limit=100": [
        200,
        {
          object: "list",
          has_more: true,
          data: [{ id: "one", name: "ok.example.com", status: "verified" }],
        },
      ],
      "GET /domains?limit=100&after=one": [
        200,
        {
          object: "list",
          has_more: false,
          data: [
            { id: "d91cd9bd", name: "example.com", status: "not_started" },
          ],
        },
      ],
      "GET /domains/d91cd9bd": [200, resendDomain("not_started")],
    },
    listed: [
      { name: "ok.example.com", verified: true, records: [] },
      { name: "example.com", verified: false, records: resendRecords(false) },
    ],
    add: {
      "GET /domains?limit=100": [200, { data: [] }],
      "POST /domains": [201, resendDomain("not_started")],
    },
    adds: "POST /domains",
    added: {
      name: "example.com",
      verified: false,
      records: resendRecords(false),
    },
    addAgain: {
      "GET /domains?limit=100": [
        200,
        { data: [{ id: "d91cd9bd", name: "example.com" }] },
      ],
      "GET /domains/d91cd9bd": [200, resendDomain("not_started")],
    },
    verify: {
      "GET /domains?limit=100": [
        200,
        { data: [{ id: "d91cd9bd", name: "example.com" }] },
      ],
      "POST /domains/d91cd9bd/verify": [
        200,
        { object: "domain", id: "d91cd9bd" },
      ],
      "GET /domains/d91cd9bd": [200, resendDomain("verified")],
    },
    verifies: "POST /domains/d91cd9bd/verify",
    verified: {
      name: "example.com",
      verified: true,
      records: resendRecords(true),
    },
    limited: {
      answers: {
        "GET /domains?limit=100": [
          401,
          {
            statusCode: 401,
            message: "This API key is restricted to only send emails.",
            name: "restricted_api_key",
          },
        ],
      },
      says: /^This Resend key can only send\. Use a full access key/,
    },
    wrong: [
      400,
      {
        statusCode: 400,
        message: "API key is invalid",
        name: "validation_error",
      },
    ],
  },
  {
    id: "brevo",
    list: {
      "GET /v3/senders/domains": [
        200,
        {
          domains: [
            {
              id: "67e57b40130375f045064c45",
              domain_name: "ok.example.com",
              authenticated: true,
              verified: true,
            },
            {
              id: "67f778570dd65f97c70910ed",
              domain_name: "example.com",
              authenticated: false,
              verified: true,
            },
          ],
          count: 2,
          current_page: 1,
          total_pages: 1,
        },
      ],
      "GET /v3/senders/domains/example.com": [200, brevoDomain(false)],
    },
    listed: [
      { name: "ok.example.com", verified: true, records: [] },
      { name: "example.com", verified: false, records: brevoRecords(false) },
    ],
    add: {
      "GET /v3/senders/domains/example.com": [
        [404, { code: "document_not_found", message: "Domain does not exist" }],
        [200, brevoDomain(false)],
      ],
      "POST /v3/senders/domains": [
        200,
        {
          id: 5,
          domain_name: "example.com",
          message:
            "Domain added successfully. To authenticate it, add following DNS records",
        },
      ],
    },
    adds: "POST /v3/senders/domains",
    added: {
      name: "example.com",
      verified: false,
      records: brevoRecords(false),
    },
    addAgain: {
      "GET /v3/senders/domains/example.com": [200, brevoDomain(false)],
    },
    verify: {
      "PUT /v3/senders/domains/example.com/authenticate": [
        200,
        {
          domain_name: "example.com",
          message: "Domain has been authenticated successfully.",
        },
      ],
      "GET /v3/senders/domains/example.com": [200, brevoDomain(true)],
    },
    verifies: "PUT /v3/senders/domains/example.com/authenticate",
    verified: {
      name: "example.com",
      verified: true,
      records: brevoRecords(true),
    },
    wrong: [401, { message: "Key not found", code: "unauthorized" }],
  },
  {
    id: "sendgrid",
    list: {
      "GET /v3/whitelabel/domains?limit=50&offset=0": [
        200,
        [sendgridDomain(true), sendgridDomain(false)],
      ],
    },
    listed: [
      {
        name: "example.com",
        verified: true,
        records: sendgridRecords(true),
      },
      {
        name: "example.com",
        verified: false,
        records: sendgridRecords(false),
      },
    ],
    add: {
      "GET /v3/whitelabel/domains?limit=50&offset=0&domain=example.com": [
        200,
        [{ id: 9, domain: "mail.example.com", valid: true, dns: {} }],
      ],
      "POST /v3/whitelabel/domains": [201, sendgridDomain(false)],
    },
    adds: "POST /v3/whitelabel/domains",
    added: {
      name: "example.com",
      verified: false,
      records: sendgridRecords(false),
    },
    addAgain: {
      "GET /v3/whitelabel/domains?limit=50&offset=0&domain=example.com": [
        200,
        [sendgridDomain(false)],
      ],
    },
    verify: {
      "GET /v3/whitelabel/domains?limit=50&offset=0&domain=example.com": [
        200,
        [sendgridDomain(false)],
      ],
      "POST /v3/whitelabel/domains/302183/validate": [
        200,
        { id: 302183, valid: true, validation_results: {} },
      ],
      "GET /v3/whitelabel/domains/302183": [200, sendgridDomain(true)],
    },
    verifies: "POST /v3/whitelabel/domains/302183/validate",
    verified: {
      name: "example.com",
      verified: true,
      records: sendgridRecords(true),
    },
    limited: {
      answers: {
        "GET /v3/whitelabel/domains?limit=50&offset=0": [
          403,
          { errors: [{ field: null, message: "access forbidden" }] },
        ],
      },
      says: /^SendGrid doesn't let this key do that\./,
    },
    wrong: [
      401,
      { errors: [{ field: null, message: "authorization required" }] },
    ],
  },
  {
    id: "mailgun",
    over: { config: { domain: "example.com", region: "eu" } },
    list: {
      "GET /v4/domains?limit=1000": [
        200,
        {
          total_count: 2,
          items: [
            { id: "2", name: "ok.example.com", state: "active" },
            { id: "1", name: "example.com", state: "unverified" },
          ],
        },
      ],
      "GET /v4/domains/example.com": [200, mailgunDomain(false)],
    },
    listed: [
      { name: "ok.example.com", verified: true, records: [] },
      { name: "example.com", verified: false, records: mailgunRecords(false) },
    ],
    add: {
      "GET /v4/domains/example.com": [404, { message: "Domain not found" }],
      "POST /v4/domains": [200, mailgunDomain(false)],
    },
    adds: "POST /v4/domains",
    added: {
      name: "example.com",
      verified: false,
      records: mailgunRecords(false),
    },
    addAgain: { "GET /v4/domains/example.com": [200, mailgunDomain(false)] },
    verify: {
      "PUT /v4/domains/example.com/verify": [200, mailgunDomain(true)],
    },
    verifies: "PUT /v4/domains/example.com/verify",
    verified: {
      name: "example.com",
      verified: true,
      records: mailgunRecords(true),
    },
    unclear: true,
    wrong: [401, { message: "Invalid private key" }],
  },
];

/** From https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/authenticate-a-domain */
function sendgridDomain(valid: boolean) {
  return {
    id: 302183,
    subdomain: "example",
    domain: "example.com",
    automatic_security: true,
    valid,
    dns: {
      mail_cname: {
        valid,
        type: "cname",
        host: "example.example.com",
        data: "u1446226.wl.sendgrid.net",
      },
      dkim1: {
        valid,
        type: "cname",
        host: "s1._domainkey.example.com",
        data: "s1.domainkey.u1446226.wl.sendgrid.net",
      },
    },
  };
}

function sendgridRecords(ok: boolean) {
  return [
    {
      type: "CNAME",
      name: "example.example.com",
      value: "u1446226.wl.sendgrid.net",
      ok,
    },
    {
      type: "CNAME",
      name: "s1._domainkey.example.com",
      value: "s1.domainkey.u1446226.wl.sendgrid.net",
      ok,
    },
  ];
}

/** From https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/get-v4-domains-name */
function mailgunDomain(ok: boolean) {
  const valid = ok ? "valid" : "unknown";
  return {
    domain: {
      id: "123456789012345678901234",
      name: "example.com",
      state: ok ? "active" : "unverified",
    },
    receiving_dns_records: [
      {
        priority: "10",
        record_type: "MX",
        valid,
        value: "mxa.mailgun.org",
      },
    ],
    sending_dns_records: [
      {
        name: "example.com",
        record_type: "TXT",
        valid,
        value: "v=spf1 include:mailgun.org ~all",
      },
      {
        name: "mx._domainkey.example.com",
        record_type: "TXT",
        valid,
        value: "k=rsa; p=M......",
      },
      {
        name: "email.example.com",
        record_type: "CNAME",
        valid,
        value: "mailgun.org",
      },
    ],
  };
}

function mailgunRecords(ok: boolean) {
  return [
    {
      type: "TXT",
      name: "example.com",
      value: "v=spf1 include:mailgun.org ~all",
      ok,
    },
    {
      type: "TXT",
      name: "mx._domainkey.example.com",
      value: "k=rsa; p=M......",
      ok,
    },
    { type: "CNAME", name: "email.example.com", value: "mailgun.org", ok },
  ];
}

function resendRecords(ok: boolean) {
  return [
    {
      type: "MX",
      name: "send.example.com",
      value: "feedback-smtp.us-east-1.amazonses.com",
      priority: 10,
      ok,
    },
    {
      type: "TXT",
      name: "send.example.com",
      value: "v=spf1 include:amazonses.com ~all",
      ok,
    },
    {
      type: "TXT",
      name: "resend._domainkey.example.com",
      value: "p=MIGfMA0GCSqGSIb3DQEB",
      ok,
    },
    {
      type: "CNAME",
      name: "links.example.com",
      value: "links1.resend-dns.com",
      ok: false,
    },
  ];
}

function brevoRecords(ok: boolean) {
  return [
    { type: "TXT", name: "example.com", value: "brevo-code=xyz789abc123", ok },
    {
      type: "TXT",
      name: "mail._domainkey.example.com",
      value: "v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEB",
      ok: true,
    },
    {
      type: "TXT",
      name: "_dmarc.example.com",
      value: "v=DMARC1; p=none; rua=mailto:dmarc@example.com",
      ok,
    },
  ];
}

describe.each(CASES)("$id domains", (one) => {
  const start = (answers: Answers) => fake(one.id, answers, one.over);

  it("lists them, with the records still to add", async () => {
    const { setup, ctx } = start(one.list);
    expect(await setup.domains?.(ctx)).toEqual(one.listed);
  });

  it("adds one", async () => {
    const { setup, ctx, calls } = start(one.add);
    expect(await setup.addDomain?.(ctx, "example.com")).toEqual(one.added);
    expect(calls()).toContain(one.adds);
  });

  it("returns one that is there already, without adding it again", async () => {
    const { setup, ctx, calls } = start(one.addAgain);
    const found = await setup.addDomain?.(ctx, "example.com");
    expect(found?.records).toEqual(one.added.records);
    expect(calls()).not.toContain(one.adds);
  });

  it("asks for a DNS check", async () => {
    const { setup, ctx, calls } = start(one.verify);
    expect(await setup.verifyDomain?.(ctx, "example.com")).toEqual(
      one.verified,
    );
    expect(calls()).toContain(one.verifies);
  });

  it("says when the key is wrong", async () => {
    const { setup, ctx } = fake(one.id, {}, one.over);
    ctx.fetch = async () =>
      new Response(JSON.stringify(one.wrong[1]), { status: one.wrong[0] });
    for (const run of [
      setup.domains?.(ctx),
      setup.addDomain?.(ctx, "example.com"),
      setup.verifyDomain?.(ctx, "example.com"),
      setup.addWebhook?.(ctx, HOOK),
    ])
      if (run)
        await expect(run).rejects.toMatchObject({
          reason: one.unclear ? "no_permission" : "wrong_key",
        });
  });

  it("says when the key may not do this", async () => {
    if (!one.limited) return;
    const { setup, ctx } = start(one.limited.answers);
    await expect(setup.domains?.(ctx)).rejects.toMatchObject({
      reason: "no_permission",
      message: expect.stringMatching(one.limited.says),
    });
  });
});

type HookCase = {
  id: string;
  over?: Partial<ProviderCallContext>;
  fresh: Answers;
  creates: string;
  body: unknown;
  secret: unknown;
  there: Answers;
  thereSecret?: string;
  off?: { answers: Answers; problem: RegExp };
};

const random = expect.stringMatching(/^[0-9a-f]{48}$/);

const HOOKS: HookCase[] = [
  {
    id: "resend",
    fresh: {
      "GET /webhooks?limit=100": [
        200,
        {
          object: "list",
          has_more: false,
          data: [{ id: "x", endpoint: "https://other.example.com/handler" }],
        },
      ],
      "POST /webhooks": [
        201,
        { object: "webhook", id: "4dd3", signing_secret: "whsec_new" },
      ],
    },
    creates: "POST /webhooks",
    body: {
      endpoint: HOOK,
      events: [
        "email.delivered",
        "email.bounced",
        "email.complained",
        "email.opened",
        "email.clicked",
        "email.delivery_delayed",
        "email.failed",
        "email.suppressed",
      ],
    },
    secret: "whsec_new",
    there: {
      "GET /webhooks?limit=100": [
        200,
        { data: [{ id: "4dd3", endpoint: HOOK }] },
      ],
      "GET /webhooks/4dd3": [
        200,
        {
          id: "4dd3",
          status: "enabled",
          endpoint: HOOK,
          signing_secret: "whsec_old",
        },
      ],
    },
    thereSecret: "whsec_old",
    off: {
      answers: {
        "GET /webhooks?limit=100": [
          200,
          { data: [{ id: "4dd3", endpoint: HOOK }] },
        ],
        "GET /webhooks/4dd3": [
          200,
          {
            id: "4dd3",
            status: "enabled",
            endpoint: HOOK,
            events: ["email.sent", "email.delivered"],
            signing_secret: "whsec_old",
          },
        ],
      },
      problem: /also turn on: email\.bounced, /,
    },
  },
  {
    id: "brevo",
    fresh: {
      "GET /v3/webhooks?type=transactional": [
        200,
        { webhooks: [{ id: 9864, url: "https://example.domain.com/webhook" }] },
      ],
      "POST /v3/webhooks": [201, { id: 5 }],
    },
    creates: "POST /v3/webhooks",
    body: {
      url: HOOK,
      description: "Sendpool",
      type: "transactional",
      events: [
        "delivered",
        "hardBounce",
        "softBounce",
        "blocked",
        "spam",
        "invalid",
        "deferred",
        "click",
        "opened",
        "unsubscribed",
      ],
      auth: { type: "bearer", token: random },
    },
    secret: random,
    there: {
      "GET /v3/webhooks?type=transactional": [
        200,
        {
          webhooks: [
            {
              id: 5,
              url: `${HOOK}/`,
              auth: { type: "bearer", token: "their-token" },
            },
          ],
        },
      ],
    },
    thereSecret: "their-token",
  },
  {
    id: "sendgrid",
    fresh: {
      "GET /v3/user/webhooks/event/settings/all": [
        200,
        { max_allowed: 5, webhooks: [{}] },
      ],
      "POST /v3/user/webhooks/event/settings": [
        201,
        { enabled: true, url: HOOK, id: "77d4" },
      ],
      "PATCH /v3/user/webhooks/event/settings/signed/77d4": [
        200,
        { id: "77d4", public_key: "123publickeyabc" },
      ],
    },
    creates: "POST /v3/user/webhooks/event/settings",
    body: {
      enabled: true,
      url: HOOK,
      friendly_name: "Sendpool",
      processed: false,
      group_resubscribe: false,
      delivered: true,
      bounce: true,
      dropped: true,
      deferred: true,
      open: true,
      click: true,
      spam_report: true,
      unsubscribe: true,
      group_unsubscribe: true,
    },
    secret: "123publickeyabc",
    there: {
      "GET /v3/user/webhooks/event/settings/all": [
        200,
        {
          webhooks: [
            { id: "77d4", enabled: true, url: HOOK, public_key: "their-key" },
          ],
        },
      ],
    },
    thereSecret: "their-key",
    off: {
      answers: {
        "GET /v3/user/webhooks/event/settings/all": [
          200,
          { webhooks: [{ id: "77d4", enabled: false, url: HOOK }] },
        ],
      },
      problem: /^This webhook is turned off at SendGrid/,
    },
  },
  {
    id: "mailgun",
    over: { config: { domain: "example.com" } },
    fresh: {
      "GET /v3/domains/example.com/webhooks": [
        200,
        { webhooks: { delivered: { urls: ["https://foo.com"] } } },
      ],
      "GET /v1/webhooks": [403, { message: "Forbidden" }],
      "GET /v5/accounts/http_signing_key": [
        200,
        { http_signing_key: "key-55c5" },
      ],
      "POST /v4/domains/example.com/webhooks": [200, { webhooks: {} }],
    },
    creates: "POST /v4/domains/example.com/webhooks",
    body: new URLSearchParams([
      ["url", HOOK],
      ["event_types", "delivered"],
      ["event_types", "opened"],
      ["event_types", "clicked"],
      ["event_types", "unsubscribed"],
      ["event_types", "complained"],
      ["event_types", "permanent_fail"],
      ["event_types", "temporary_fail"],
    ]).toString(),
    secret: "key-55c5",
    there: {
      "GET /v3/domains/example.com/webhooks": [200, { webhooks: {} }],
      "GET /v1/webhooks": [
        200,
        { webhooks: [{ url: HOOK, event_types: ["delivered"] }] },
      ],
      "GET /v5/accounts/http_signing_key": [
        200,
        { http_signing_key: "key-55c5" },
      ],
    },
    thereSecret: "key-55c5",
    off: {
      answers: {
        "GET /v3/domains/example.com/webhooks": [
          200,
          { webhooks: { delivered: { urls: ["https://foo.com", HOOK] } } },
        ],
        "GET /v1/webhooks": [200, { webhooks: [] }],
        "GET /v5/accounts/http_signing_key": [403, { message: "Forbidden" }],
      },
      problem: /also turn on: opened, /,
    },
  },
  {
    id: "postmark",
    fresh: {
      "GET /webhooks?MessageStream=outbound": [200, { Webhooks: [] }],
      "POST /webhooks": [200, { ID: 1234567, Url: HOOK }],
    },
    creates: "POST /webhooks",
    body: {
      Url: HOOK,
      MessageStream: "outbound",
      HttpAuth: { Username: "sendpool", Password: random },
      Triggers: {
        Delivery: { Enabled: true },
        Bounce: { Enabled: true },
        SpamComplaint: { Enabled: true },
        Open: { Enabled: true },
        Click: { Enabled: true },
        SubscriptionChange: { Enabled: true },
      },
    },
    secret: random,
    there: {
      "GET /webhooks?MessageStream=outbound": [
        200,
        {
          Webhooks: [
            {
              ID: 1234567,
              Url: HOOK,
              Status: "verified",
              HttpAuth: { Username: "user", Password: "pass" },
              Triggers: { Open: { Enabled: true } },
            },
          ],
        },
      ],
    },
    thereSecret: "pass",
    off: {
      answers: {
        "GET /webhooks?MessageStream=outbound": [
          200,
          { Webhooks: [{ ID: 1, Url: HOOK, Status: "unverified" }] },
        ],
      },
      problem: /^Postmark paused this webhook/,
    },
  },
];

describe.each(HOOKS)("$id webhook", (one) => {
  it("registers the URL once, for the events Sendpool reads", async () => {
    const { setup, ctx, sent } = fake(one.id, one.fresh, one.over);
    const made = await setup.addWebhook?.(ctx, HOOK);
    expect(made?.existing).toBe(false);
    expect(made?.secret).toEqual(one.secret);
    const posts = sent.filter(({ call }) => call === one.creates);
    expect(posts.map(({ body }) => body)).toEqual([one.body]);
  });

  it("doesn't register it twice", async () => {
    const { setup, ctx, calls } = fake(one.id, one.there, one.over);
    expect(await setup.addWebhook?.(ctx, HOOK)).toMatchObject({
      existing: true,
      ...(one.thereSecret ? { secret: one.thereSecret } : {}),
    });
    expect(calls()).not.toContain(one.creates);
  });

  it("says what is missing from one that is there", async () => {
    if (!one.off) return;
    const { setup, ctx } = fake(one.id, one.off.answers, one.over);
    const found = await setup.addWebhook?.(ctx, HOOK);
    expect(found?.problem).toMatch(one.off.problem);
  });
});

describe("one address, without DNS", () => {
  const senders = (active: boolean): Answer => [
    200,
    { senders: [{ active, email: "Hello@example.com", id: 3, ips: [] }] },
  ];

  it("brevo emails a code, once, and takes it", async () => {
    const added = fake("brevo", {
      "GET /v3/senders": [200, { senders: [] }],
      "POST /v3/senders": [201, { id: 3, dkimError: false, spfError: false }],
    });
    const waiting = {
      email: "hello@example.com",
      verified: false,
      confirm: "code",
    };
    expect(await added.setup.addSender?.(added.ctx, waiting.email)).toEqual(
      waiting,
    );

    const again = fake("brevo", {
      "GET /v3/senders": senders(false),
      "PUT /v3/senders/3/validate": [204, null],
    });
    expect(await again.setup.addSender?.(again.ctx, waiting.email)).toEqual(
      waiting,
    );
    expect(again.calls()).toEqual(["GET /v3/senders"]);
    expect(
      await again.setup.confirmSender?.(again.ctx, waiting.email, "123456"),
    ).toEqual({ ...waiting, verified: true });
    expect(again.sent.at(-1)?.body).toEqual({ otp: 123456 });
  });

  it("sendgrid emails a link, once", async () => {
    const sender = {
      email: "orders@example.com",
      verified: false,
      confirm: "link",
    };
    const added = fake("sendgrid", {
      "GET /v3/verified_senders?limit=50": [200, { results: [] }],
      "POST /v3/verified_senders": [201, { id: 1234, verified: false }],
    });
    expect(await added.setup.addSender?.(added.ctx, sender.email)).toEqual(
      sender,
    );
    const done = fake("sendgrid", {
      "GET /v3/verified_senders?limit=50": [
        200,
        {
          results: [{ id: 1234, from_email: sender.email, verified: true }],
        },
      ],
    });
    expect(await done.setup.addSender?.(done.ctx, sender.email)).toEqual({
      ...sender,
      verified: true,
    });
  });
});

describe("failures", () => {
  it("says when Postmark can't reach Sendpool", async () => {
    const { setup, ctx } = fake("postmark", {
      "GET /webhooks?MessageStream=outbound": [200, { Webhooks: [] }],
      "POST /webhooks": [
        422,
        { Success: false, Message: "4/5 triggers verified successfully" },
      ],
    });
    await expect(setup.addWebhook?.(ctx, HOOK)).rejects.toMatchObject({
      reason: "refused",
      message: expect.stringMatching(/^Postmark couldn't reach https:/),
    });
    expect(setup.domains).toBeUndefined();
  });

  it("asks for Mailgun's signing key when the key can't read it", async () => {
    const { setup, ctx } = fake(
      "mailgun",
      {
        "GET /v3/domains/example.com/webhooks": [200, { webhooks: {} }],
        "GET /v1/webhooks": [403, { message: "Forbidden" }],
        "GET /v5/accounts/http_signing_key": [403, { message: "Forbidden" }],
        "POST /v4/domains/example.com/webhooks": [200, { webhooks: {} }],
      },
      { config: { domain: "example.com" } },
    );
    expect(await setup.addWebhook?.(ctx, HOOK)).toEqual({
      existing: false,
      problem: expect.stringContaining("HTTP webhook signing key"),
    });
  });

  it("repeats the service's own reason, without the key", async () => {
    const { setup, ctx } = fake("resend", {
      "GET /domains?limit=100": [200, { data: [] }],
      "POST /domains": [
        403,
        {
          statusCode: 403,
          message:
            "The `example.com` domain has been registered already. test-key",
          name: "validation_error",
        },
      ],
    });
    await expect(setup.addDomain?.(ctx, "example.com")).rejects.toMatchObject({
      reason: "refused",
      message:
        "Resend says: The `example.com` domain has been registered already. [key]",
    });
  });

  it("never repeats an error page", async () => {
    const { setup, ctx } = fake("resend", {});
    ctx.fetch = async () => new Response("<h1>Blocked</h1>", { status: 406 });
    await expect(setup.domains?.(ctx)).rejects.toMatchObject({
      reason: "refused",
      message: "Resend refused this (HTTP 406).",
    });
  });

  it("says when the service can't be reached", async () => {
    const { setup, ctx } = fake("resend", {});
    ctx.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(setup.domains?.(ctx)).rejects.toMatchObject({
      reason: "unavailable",
      message: "Resend didn't answer. Try again in a minute.",
    });
  });

  it("asks for the domain to be added before checking it", async () => {
    const { setup, ctx } = fake("resend", {
      "GET /domains?limit=100": [200, { data: [] }],
    });
    await expect(
      setup.verifyDomain?.(ctx, "example.com"),
    ).rejects.toMatchObject({ reason: "not_found" });
  });

  it("offers nothing for services without a setup API", () => {
    expect(getSetup("smtp")).toEqual({});
    expect(getSetup("constructor")).toEqual({});
  });

  it("keeps the shared secret that is already saved", async () => {
    const { setup, ctx, sent } = fake("brevo", {
      "GET /v3/webhooks?type=transactional": [200, { webhooks: [] }],
      "POST /v3/webhooks": [201, { id: 5 }],
    });
    ctx.secrets.webhookSecret = "saved-before";
    const made = await setup.addWebhook?.(ctx, HOOK);
    expect(made?.secret).toBe("saved-before");
    // What Brevo then sends has to pass Sendpool's own check.
    const { auth } = sent.at(-1)?.body as { auth: { token: string } };
    expect(
      await getAdapter("brevo").verifyWebhook?.(
        { rawBody: "{}", headers: { authorization: `Bearer ${auth.token}` } },
        ctx,
      ),
    ).toBe(true);
  });
});
