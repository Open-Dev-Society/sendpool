import { describe, expect, it } from "vitest";
import { type Answers, HOOK, fake, random } from "./fake.ts";

const NAME = "example.com";
const json = (value: unknown): [number, unknown] => [200, value];

type Case = {
  id: string;
  over?: { config: Record<string, string> };
  /** Answers while the domain isn't there, then while it waits for DNS or is verified. */
  missing: Answers;
  there: (verified: boolean) => Answers;
  adds: string;
  added?: unknown;
  checks: string[];
  records: (ok: boolean) => object[];
  note?: string;
};

const cname = (name: string, value: string, ok: boolean) => ({
  type: "CNAME",
  name,
  value,
  ok,
});
const txt = (name: string, value: string, ok: boolean) => ({
  type: "TXT",
  name,
  value,
  ok,
});

/** https://developers.smtp2go.com/reference/view-sender-domains */
const smtp2goDomain = (ok: boolean) => ({
  request_id: "e023461c-8c86-11e9-b984-408d5cce2644",
  data: {
    domains: [
      {
        domain: {
          fulldomain: NAME,
          subdomain: null,
          domain: "example",
          suffix: "com",
          dkim_selector: "s123456",
          dkim_verified: ok,
          dkim_value: "dkim.smtp2go.net",
          rpath_selector: "em744766",
          rpath_verified: ok,
          rpath_value: "return.smtp2go.net",
        },
        trackers: [
          {
            fulldomain: "link.example.com",
            cname_verified: ok,
            cname_value: "track.smtp2go.net",
          },
        ],
      },
    ],
  },
});

/** https://github.com/mailtrap/mailtrap-openapi (email-sending.openapi.yml) */
const mailtrapDomain = (ok: boolean) => ({
  id: 435,
  domain_name: NAME,
  demo: false,
  compliance_status: ok ? "compliant" : "missing_company_info",
  dns_verified: ok,
  dns_records: [
    {
      key: "verification",
      domain: "ve6wza2rbpe60x7z.example.com",
      type: "CNAME",
      value: "smtp.mailtrap.live",
      status: ok ? "pass" : "missing",
      name: "ve6wza2rbpe60x7z",
    },
    {
      key: "inbound_mx",
      domain: NAME,
      type: "MX",
      value: "inbound.example.net",
      status: "missing",
      name: "",
    },
  ],
});

/** https://dev.mailjet.com/openapi/openapi-mailjet */
const mailjetRows = (ok: boolean): Answers => ({
  "GET /v3/REST/sender?Limit=1000": json({
    Count: 1,
    Data: [
      {
        ID: 1234,
        DNSID: 77,
        Email: `*@${NAME}`,
        Status: ok ? "Active" : "Inactive",
      },
      { ID: 5, Email: "pilot@mailjet.com", Status: "Active" },
    ],
  }),
  "GET /v3/REST/dns?Limit=1000": json({
    Data: [
      {
        ID: 77,
        Domain: NAME,
        DKIMRecordName: "mailjet._domainkey.example.com.",
        DKIMRecordValue: "k=rsa; p=MIGf",
        DKIMStatus: ok ? "OK" : "Not checked",
        OwnerShipToken: "0d4f",
        OwnerShipTokenRecordName: "mailjet._0d4f.example.com.",
        SPFRecordValue: "v=spf1 include:spf.mailjet.com ?all",
        SPFStatus: ok ? "OK" : "Not found",
      },
    ],
  }),
  "POST /v3/REST/sender/1234/validate": json({ Data: [{}] }),
  "POST /v3/REST/dns/77/check": json({ Data: [{}] }),
});

/** https://developers.mailersend.com/api/v1/domains.html */
const mailersendDomain = (ok: boolean): Answers => ({
  "GET /v1/domains?limit=100&page=1": json({
    data: [{ id: "dle1", name: NAME, is_verified: ok }],
  }),
  "GET /v1/domains/dle1/verify": json({
    message: "…",
    data: { dkim: ok, spf: ok, cname: ok, rp_cname: ok, ownership: ok },
  }),
  "GET /v1/domains/dle1/dns-records": json({
    data: {
      id: "dle1",
      spf: {
        hostname: NAME,
        type: "TXT",
        value: "v=spf1 include:_spf.mailersend.net -all",
      },
      dkim_ms1: {
        hostname: "ms1._domainkey.example.com",
        type: "CNAME",
        value: "ms1._domainkey.mailersend.net",
      },
      ownership: {
        hostname: "_mailersend.example.com",
        type: "TXT",
        value: "mailersend-domain-verification=3f9c",
      },
      dkim: { hostname: null, type: null, value: null },
      inbound_routing: {
        hostname: "inbound.example.com",
        type: "MX",
        value: "inbound.mailersend.net",
        priority: "10",
      },
    },
  }),
});

/** https://api.elasticemail.com/public/v4/swagger */
const elasticDomain = (ok: boolean) => ({
  Domain: NAME,
  Spf: ok,
  Dkim: ok,
  IsRewriteDomainValid: ok,
  Type: "ExternalHttps",
  DKIMRecord: { HostName: "api._domainkey", RecordValue: "k=rsa;t=s;p=MIGf" },
});

/** https://mailchimp.com/developer/transactional/api/senders/list-sender-domains/ */
const mandrillDomain = (ok: boolean) => ({
  domain: NAME,
  spf: { valid: ok },
  dkim: { valid: ok },
  dkim2: { valid: ok },
  dmarc: { valid: ok },
  verified_at: ok ? "2025-04-20 13:00:00" : null,
  valid_signing: ok,
  verify_txt_key: "wtwm-d3lEsGLX6yeb24weA",
});

/** https://developers.sparkpost.com/api/sending-domains/ */
const sparkpostDomain = (ok: boolean) => ({
  status: {
    ownership_verified: ok,
    dkim_status: ok ? "valid" : "unverified",
    compliance_status: "valid",
    verification_mailbox_status: "unverified",
  },
  dkim: {
    headers: "from:to:subject:date",
    public: "MIGfMA0G",
    selector: "scph0316",
  },
});

/** https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_GetEmailIdentity.html */
const sesDomain = (ok: boolean) => ({
  IdentityType: "DOMAIN",
  VerifiedForSendingStatus: ok,
  DkimAttributes: {
    Status: ok ? "SUCCESS" : "PENDING",
    SigningHostedZone: "dkim.eu-west-1.amazonses.com",
    Tokens: ["abc123"],
  },
});

const CASES: Case[] = [
  {
    id: "smtp2go",
    missing: {
      "POST /v3/domain/view": json({ data: { domains: [] } }),
      "POST /v3/domain/add": json(smtp2goDomain(false)),
    },
    there: (ok) => ({
      "POST /v3/domain/view": json(smtp2goDomain(ok)),
      "POST /v3/domain/verify": json(smtp2goDomain(ok)),
    }),
    adds: "POST /v3/domain/add",
    added: { domain: NAME },
    checks: ["POST /v3/domain/verify"],
    records: (ok) => [
      cname("s123456._domainkey.example.com", "dkim.smtp2go.net", ok),
      cname("em744766.example.com", "return.smtp2go.net", ok),
      cname("link.example.com", "track.smtp2go.net", ok),
    ],
  },
  {
    id: "mailtrap",
    // The sending host. Domains live on another one.
    over: { config: { baseUrl: "https://bulk.api.mailtrap.io" } },
    missing: {
      "GET /api/domains": json({ data: [{ id: 1, demo: true }] }),
      "POST /api/domains": json(mailtrapDomain(false)),
    },
    there: (ok) => ({
      "GET /api/domains": json({ data: [mailtrapDomain(ok)] }),
      "GET /api/domains/435": json(mailtrapDomain(ok)),
    }),
    adds: "POST /api/domains",
    added: { domain: { domain_name: NAME } },
    checks: ["GET /api/domains/435"],
    records: (ok) => [
      cname("ve6wza2rbpe60x7z.example.com", "smtp.mailtrap.live", ok),
    ],
    note: "Mailtrap still needs your company details. Open the domain in Mailtrap.",
  },
  {
    id: "mailjet",
    missing: {
      "GET /v3/REST/sender?Limit=1000": json({ Data: [] }),
      "POST /v3/REST/sender": [
        201,
        { Data: [{ ID: 1234, Email: `*@${NAME}`, Status: "Inactive" }] },
      ],
      "GET /v3/REST/dns?Limit=1000":
        mailjetRows(false)["GET /v3/REST/dns?Limit=1000"] ?? [],
    } as Answers,
    there: mailjetRows,
    adds: "POST /v3/REST/sender",
    added: { Email: `*@${NAME}`, Name: NAME },
    checks: ["POST /v3/REST/dns/77/check"],
    records: (ok) => [
      txt("mailjet._0d4f.example.com", "0d4f", ok),
      txt("mailjet._domainkey.example.com", "k=rsa; p=MIGf", ok),
      txt(NAME, "v=spf1 include:spf.mailjet.com ?all", ok),
    ],
  },
  {
    id: "mailersend",
    missing: {
      ...mailersendDomain(false),
      "GET /v1/domains?limit=100&page=1": json({ data: [] }),
      "POST /v1/domains": [201, { data: { id: "dle1", name: NAME } }],
    },
    there: mailersendDomain,
    adds: "POST /v1/domains",
    added: { name: NAME },
    checks: ["GET /v1/domains/dle1/verify"],
    records: (ok) => [
      txt(NAME, "v=spf1 include:_spf.mailersend.net -all", ok),
      cname("ms1._domainkey.example.com", "ms1._domainkey.mailersend.net", ok),
      txt("_mailersend.example.com", "mailersend-domain-verification=3f9c", ok),
    ],
  },
  {
    id: "elasticemail",
    missing: {
      "GET /v4/domains": json([]),
      "POST /v4/domains": [201, elasticDomain(false)],
    },
    there: (ok) => ({
      "GET /v4/domains": json([elasticDomain(ok)]),
      "PUT /v4/domains/example.com/verification": json({}),
    }),
    adds: "POST /v4/domains",
    added: { Domain: NAME },
    checks: ["PUT /v4/domains/example.com/verification"],
    records: (ok) => [
      txt(NAME, "v=spf1 a mx include:_spf.elasticemail.com ~all", ok),
      txt("api._domainkey.example.com", "k=rsa;t=s;p=MIGf", ok),
      cname("tracking.example.com", "api.elasticemail.com", ok),
    ],
  },
  {
    id: "mandrill",
    missing: {
      "POST /api/1.4/senders/domains": json([]),
      "POST /api/1.4/senders/add-domain": json(mandrillDomain(false)),
    },
    there: (ok) => ({
      "POST /api/1.4/senders/domains": json([mandrillDomain(ok)]),
      "POST /api/1.4/senders/check-domain": json(mandrillDomain(ok)),
    }),
    adds: "POST /api/1.4/senders/add-domain",
    added: { key: "test-key", domain: NAME },
    checks: ["POST /api/1.4/senders/check-domain"],
    records: (ok) => [
      txt(NAME, "mandrill_verify.wtwm-d3lEsGLX6yeb24weA", ok),
      cname("mte1._domainkey.example.com", "dkim1.mandrillapp.com", ok),
      cname("mte2._domainkey.example.com", "dkim2.mandrillapp.com", ok),
      txt("_dmarc.example.com", "v=DMARC1; p=none", ok),
    ],
  },
  {
    id: "sparkpost",
    over: { config: { region: "eu" } },
    missing: {
      "GET /api/v1/sending-domains/example.com": [
        [404, { errors: [{ code: "1600", message: "resource not found" }] }],
        json({ results: sparkpostDomain(false) }),
      ],
      "POST /api/v1/sending-domains": json({ results: { domain: NAME } }),
    },
    there: (ok) => ({
      "GET /api/v1/sending-domains": json({
        results: [{ domain: NAME, ...sparkpostDomain(ok) }],
      }),
      "GET /api/v1/sending-domains/example.com": json({
        results: sparkpostDomain(ok),
      }),
      "POST /api/v1/sending-domains/example.com/verify": json({ results: {} }),
    }),
    adds: "POST /api/v1/sending-domains",
    added: { domain: NAME },
    checks: ["POST /api/v1/sending-domains/example.com/verify"],
    records: (ok) => [
      txt(
        "scph0316._domainkey.example.com",
        "v=DKIM1; k=rsa; h=sha256; p=MIGfMA0G",
        ok,
      ),
    ],
  },
  {
    id: "ses",
    over: { config: { region: "eu-west-1" } },
    missing: {
      "POST /v2/email/list-identities": json({ EmailIdentities: [] }),
      "POST /v2/email/identities": json(sesDomain(false)),
    },
    there: (ok) => ({
      "POST /v2/email/list-identities": json({
        EmailIdentities: [
          { IdentityType: "EMAIL_ADDRESS", IdentityName: "ada@example.org" },
          { IdentityType: "DOMAIN", IdentityName: NAME },
        ],
      }),
      "GET /v2/email/identities/example.com": json(sesDomain(ok)),
    }),
    adds: "POST /v2/email/identities",
    added: { EmailIdentity: NAME },
    checks: ["GET /v2/email/identities/example.com"],
    records: (ok) => [
      cname(
        "abc123._domainkey.example.com",
        "abc123.dkim.eu-west-1.amazonses.com",
        ok,
      ),
    ],
  },
];

describe.each(CASES)("$id domains", (one) => {
  const waiting = {
    name: NAME,
    verified: false,
    records: one.records(false),
    ...(one.note ? { note: one.note } : {}),
  };

  it("lists, adds once and checks", async () => {
    const start = fake(one.id, one.there(false), one.over);
    expect(await start.setup.domains?.(start.ctx)).toEqual([waiting]);
    expect(await start.setup.addDomain?.(start.ctx, NAME)).toEqual(waiting);
    expect(start.calls()).not.toContain(one.adds);

    const fresh = fake(one.id, one.missing, one.over);
    expect(await fresh.setup.addDomain?.(fresh.ctx, NAME)).toEqual(waiting);
    expect(fresh.sent.find(({ call }) => call === one.adds)?.body).toEqual(
      one.added,
    );

    const done = fake(one.id, one.there(true), one.over);
    expect(await done.setup.verifyDomain?.(done.ctx, NAME)).toEqual({
      name: NAME,
      verified: true,
      records: one.records(true),
    });
    for (const check of one.checks) expect(done.calls()).toContain(check);
    expect(await done.setup.domains?.(done.ctx)).toMatchObject([
      { name: NAME, verified: true },
    ]);
  });
});

/** What each service really answered to a fake key on 23 December 2026. */
const WRONG: [id: string, reason: string, status: number, body: unknown][] = [
  ["mailersend", "wrong_key", 401, { message: "Unauthenticated." }],
  ["mailtrap", "wrong_key", 401, { error: "Incorrect API token" }],
  [
    "smtp2go",
    "wrong_key",
    400,
    {
      request_id: "94b2944f-94aa-47e7-92b7-8c510f81a34a",
      data: {
        error:
          "An API User matching the passed 'api_key' was not found, Please check the key is correct and try again, The full API key can be found in the API Keys section in the admin console - Code(01JKVS9D5DPXZZZ0TM7KM84EGD)",
        error_code: "E_ApiResponseCodes.API_EXCEPTION",
      },
    },
  ],
  ["mailjet", "wrong_key", 401, null],
  ["elasticemail", "wrong_key", 400, { Error: "APIKey Expired" }],
  [
    "mandrill",
    "wrong_key",
    401,
    {
      status: "error",
      code: 401,
      name: "Invalid_Key",
      message: "Invalid API key",
    },
  ],
  // The same answer goes to a key that may only send.
  [
    "sparkpost",
    "no_permission",
    401,
    { errors: [{ message: "Unauthorized." }] },
  ],
  [
    "ses",
    "wrong_key",
    403,
    { message: "The security token included in the request is invalid." },
  ],
];

/** From the docs: the key is right, but may not do this. */
const LIMITED: typeof WRONG = [
  [
    "mailersend",
    "no_permission",
    403,
    { message: "This action is unauthorized." },
  ],
  [
    "smtp2go",
    "no_permission",
    400,
    {
      data: {
        error: "You do not have permission to access this API endpoint",
        error_code: "E_ApiResponseCodes.ENDPOINT_PERMISSION_DENIED",
      },
    },
  ],
  [
    "ses",
    "no_permission",
    403,
    { message: "User is not authorized to perform: ses:ListEmailIdentities" },
  ],
  ["mailjet", "no_permission", 403, null],
];

describe("keys", () => {
  it.each([...WRONG, ...LIMITED])(
    "%s says %s for %i",
    async (id, reason, status, body) => {
      const { setup, ctx } = fake(id, {});
      ctx.fetch = async () =>
        new Response(body === null ? null : JSON.stringify(body), { status });
      for (const run of [
        () => setup.domains?.(ctx),
        () => setup.addDomain?.(ctx, NAME),
        () => setup.verifyDomain?.(ctx, NAME),
        () => setup.addSender?.(ctx, "ada@example.com"),
        () => setup.addWebhook?.(ctx, HOOK),
      ]) {
        const asked = run();
        if (asked) await expect(asked).rejects.toMatchObject({ reason });
      }
    },
  );
});

type HookCase = {
  id: string;
  none: Answers;
  creates: string;
  body: object;
  secret: unknown;
  there: Answers;
  known?: string;
};

const withLogin = expect.stringMatching(
  /^https:\/\/sendpool:[0-9a-f]{48}@pool\.example\.net\/hooks\/providers\/one$/,
);

const HOOKS: HookCase[] = [
  {
    id: "mailersend",
    none: {
      "GET /v1/domains?limit=100&page=1": json({
        data: [
          { id: "trial", is_trial_domain: true },
          { id: "dle1", name: NAME },
        ],
      }),
      "GET /v1/webhooks?limit=100&domain_id=trial": json({ data: [] }),
      "GET /v1/webhooks?limit=100&domain_id=dle1": json({ data: [] }),
      "POST /v1/webhooks": [201, { data: { id: "p", secret: "sign-1" } }],
    },
    creates: "POST /v1/webhooks",
    body: { url: HOOK, domain_id: "dle1", enabled: true },
    secret: "sign-1",
    there: {
      "GET /v1/domains?limit=100&page=1": json({ data: [{ id: "dle1" }] }),
      "GET /v1/webhooks?limit=100&domain_id=dle1": json({
        data: [{ id: "p", url: HOOK, enabled: true, secret: "sign-1" }],
      }),
    },
    known: "sign-1",
  },
  {
    id: "mailtrap",
    none: {
      "GET /api/webhooks": json({ data: [] }),
      "POST /api/webhooks": json({ data: { id: 1, signing_secret: "a1b2" } }),
    },
    creates: "POST /api/webhooks",
    body: {
      webhook: expect.objectContaining({
        url: HOOK,
        webhook_type: "email_sending",
        sending_stream: "transactional",
      }),
    },
    secret: "a1b2",
    there: {
      "GET /api/webhooks": json({
        data: [
          { id: 1, url: HOOK, active: true, sending_stream: "transactional" },
        ],
      }),
    },
  },
  {
    id: "smtp2go",
    none: {
      "POST /v3/webhook/view": json({ data: [] }),
      "POST /v3/webhook/add": json({ data: { id: 4320 } }),
    },
    creates: "POST /v3/webhook/add",
    body: {
      url: HOOK,
      output_format: "json",
      auth_header_type: "bearer",
      auth_header_value: random,
    },
    secret: random,
    there: {
      "POST /v3/webhook/view": json({ data: { id: 4317, url: HOOK } }),
    },
  },
  {
    id: "elasticemail",
    none: {
      "GET /v4/webhook?limit=100": json([]),
      "POST /v4/webhook": [201, { WebhookID: "w" }],
    },
    creates: "POST /v4/webhook",
    body: {
      URL: expect.stringMatching(
        /\/hooks\/providers\/one\?token=[0-9a-f]{48}$/,
      ),
      NotificationForError: true,
      DeliveryMethod: "Get",
    },
    secret: random,
    there: {
      "GET /v4/webhook?limit=100": json([{ URL: `${HOOK}?token=theirs` }]),
    },
    known: "theirs",
  },
  {
    id: "mandrill",
    none: {
      "POST /api/1.4/webhooks/list": json([]),
      "POST /api/1.4/webhooks/add": json({ id: 1131, auth_key: "UHeOnT" }),
    },
    creates: "POST /api/1.4/webhooks/add",
    body: { url: HOOK },
    secret: "UHeOnT",
    there: {
      "POST /api/1.4/webhooks/list": json([
        { id: 1131, url: HOOK, auth_key: "UHeOnT" },
      ]),
    },
    known: "UHeOnT",
  },
  {
    id: "sparkpost",
    none: {
      "GET /api/v1/webhooks": json({ results: [] }),
      "POST /api/v1/webhooks": json({ results: { id: "12af" } }),
    },
    creates: "POST /api/v1/webhooks",
    body: {
      target: HOOK,
      auth_type: "basic",
      auth_credentials: { username: "sendpool", password: random },
    },
    secret: random,
    there: {
      "GET /api/v1/webhooks": json({
        results: [
          {
            target: HOOK,
            active: true,
            auth_credentials: { username: "u", password: "somepass" },
          },
        ],
      }),
    },
    known: "somepass",
  },
];

describe.each(HOOKS)("$id webhook", (one) => {
  it("registers the URL once", async () => {
    const fresh = fake(one.id, one.none);
    const made = await fresh.setup.addWebhook?.(fresh.ctx, HOOK);
    expect(made).toMatchObject({ existing: false, secret: one.secret });
    expect(fresh.sent.filter(({ call }) => call === one.creates)).toMatchObject(
      [{ body: one.body }],
    );

    const again = fake(one.id, one.there);
    const found = await again.setup.addWebhook?.(again.ctx, HOOK);
    expect(found?.existing).toBe(true);
    expect(found?.secret).toBe(one.known);
    expect(again.calls()).not.toContain(one.creates);
  });
});

describe("webhooks that differ", () => {
  const url = "GET /v3/REST/eventcallbackurl?Limit=1000";
  const create = "POST /v3/REST/eventcallbackurl";

  it("mailjet gets one row per free event and leaves the others alone", async () => {
    const start = fake("mailjet", {
      [url]: json({
        Data: [{ EventType: "open", Url: "https://other.example.com/x" }],
      }),
      [create]: [201, { Data: [{}] }],
    });
    const made = await start.setup.addWebhook?.(start.ctx, HOOK);
    expect(made).toEqual({
      existing: false,
      secret: random,
      problem: expect.stringContaining("another address: open."),
    });
    const posts = start.sent.filter(({ call }) => call === create);
    expect(posts).toHaveLength(6);
    for (const { body } of posts)
      expect(body).toMatchObject({ Url: withLogin });
  });

  it("mailjet finishes what stopped halfway, with the same secret", async () => {
    const start = fake("mailjet", {
      [url]: json({
        Data: ["open", "click", "bounce", "spam", "blocked", "unsub"].map(
          (EventType) => ({
            EventType,
            Url: HOOK.replace("https://", "https://sendpool:first@"),
          }),
        ),
      }),
      [create]: [201, { Data: [{}] }],
    });
    expect(await start.setup.addWebhook?.(start.ctx, HOOK)).toEqual({
      existing: false,
      secret: "first",
    });
    expect(start.sent.filter(({ call }) => call === create)).toHaveLength(1);
  });

  it("mailersend can't serve several domains with one secret", async () => {
    const { setup, ctx, calls } = fake("mailersend", {
      "GET /v1/domains?limit=100&page=1": json({
        data: [{ id: "a" }, { id: "b" }],
      }),
      "GET /v1/webhooks?limit=100&domain_id=a": json({ data: [] }),
      "GET /v1/webhooks?limit=100&domain_id=b": json({ data: [] }),
    });
    await expect(setup.addWebhook?.(ctx, HOOK)).rejects.toMatchObject({
      reason: "refused",
      message: expect.stringContaining("several domains"),
    });
    expect(calls()).not.toContain("POST /v1/webhooks");
  });

  it("mandrill's exact URL is kept, because it signs that", async () => {
    const { setup, ctx } = fake("mandrill", {
      "POST /api/1.4/webhooks/list": json([{ url: `${HOOK}/`, auth_key: "k" }]),
    });
    expect((await setup.addWebhook?.(ctx, HOOK))?.config).toEqual({
      webhookUrl: `${HOOK}/`,
    });
  });
});

describe("one address by email link", () => {
  const email = "ada@example.com";
  const waiting = { email, verified: false, confirm: "link" };

  it("mailjet and ses", async () => {
    const mailjet = fake("mailjet", {
      "GET /v3/REST/sender?Limit=1000": json({ Data: [] }),
      "POST /v3/REST/sender": [201, { Data: [{ ID: 1 }] }],
    });
    expect(await mailjet.setup.addSender?.(mailjet.ctx, email)).toEqual(
      waiting,
    );
    const ses = fake("ses", {
      "POST /v2/email/list-identities": json({
        EmailIdentities: [
          { IdentityName: email, VerificationStatus: "SUCCESS" },
        ],
      }),
    });
    expect(await ses.setup.addSender?.(ses.ctx, email)).toEqual({
      ...waiting,
      verified: true,
    });
    expect(ses.calls()).toHaveLength(1);
  });

  it("sparkpost mails a link once, for the whole domain", async () => {
    const path = "/api/v1/sending-domains/example.com";
    const first = fake("sparkpost", {
      [`GET ${path}`]: json({ results: sparkpostDomain(false) }),
      [`POST ${path}/verify`]: json({ results: {} }),
    });
    expect(await first.setup.addSender?.(first.ctx, email)).toEqual(waiting);
    expect(first.sent.at(-1)?.body).toEqual({
      verification_mailbox_verify: true,
      verification_mailbox: "ada",
    });
    const state = sparkpostDomain(false);
    const again = fake("sparkpost", {
      [`GET ${path}`]: json({
        results: {
          ...state,
          status: { ...state.status, verification_mailbox: "ada" },
        },
      }),
    });
    expect(await again.setup.addSender?.(again.ctx, email)).toEqual(waiting);
    expect(again.calls()).toEqual([`GET ${path}`]);
  });
});
