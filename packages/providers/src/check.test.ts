import tls from "node:tls";
import type {
  AccountPlan,
  ProviderCallContext,
} from "@opendevsociety/sendpool-core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  type FakeOptions,
  type Identity,
  fakeSmtp,
  throwawayIdentity,
} from "./fake-smtp.ts";
import { getAdapter, listAdapters } from "./index.ts";

type Answer = [status: number, body: unknown, headers?: Record<string, string>];
type Case = {
  id: string;
  config?: Record<string, string>;
  /** Method and URL of each call, in order. */
  calls: string[];
  good: Answer[];
  domains?: string[];
  /** Other answers about the plan, laid over `good`, and what they mean. */
  plans?: [answers: Answer[], plan: AccountPlan | undefined][];
  /** What the service really answered to a fake key on 23 December 2026. */
  bad: Answer;
  /** The docs don't let a wrong key be told from a limited one, so it is never "wrong". */
  unclear?: true;
  /** Valid keys that can't read: never "wrong". */
  restricted: Answer[];
};

const CASES: Case[] = [
  {
    id: "resend",
    calls: ["GET https://api.resend.com/domains?limit=100"],
    good: [
      [
        200,
        {
          data: [
            { name: "example.com", status: "verified" },
            { name: "new.example.com", status: "pending" },
          ],
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [
            200,
            { data: [] },
            { "x-resend-daily-quota": "0", "x-resend-monthly-quota": "7" },
          ],
        ],
        { free: true },
      ],
      [
        [[200, { data: [] }, { "x-resend-monthly-quota": "7" }]],
        { free: false },
      ],
    ],
    bad: [
      400,
      {
        statusCode: 400,
        message: "API key is invalid",
        name: "validation_error",
      },
    ],
    restricted: [
      [
        401,
        {
          name: "restricted_api_key",
          message: "This API key is restricted to only send emails.",
        },
      ],
    ],
  },
  {
    id: "brevo",
    calls: [
      "GET https://api.brevo.com/v3/senders/domains",
      "GET https://api.brevo.com/v3/account",
    ],
    good: [
      [
        200,
        {
          domains: [
            { domain_name: "example.com", verified: true, authenticated: true },
            {
              domain_name: "half.example.com",
              verified: true,
              authenticated: false,
            },
          ],
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, {}],
          [
            200,
            {
              plan: [
                { credits: 250, creditsType: "sendLimit", type: "free" },
                { credits: 15, creditsType: "sendLimit", type: "sms" },
              ],
            },
          ],
        ],
        { free: true },
      ],
      [
        [
          [200, {}],
          [
            200,
            {
              plan: [
                { credits: 9000, type: "subscription" },
                { credits: 0, type: "free" },
              ],
            },
          ],
        ],
        { free: false },
      ],
      [
        [
          [200, {}],
          [200, { plan: [{ credits: 15, type: "sms" }] }],
        ],
        undefined,
      ],
    ],
    bad: [401, { message: "Key not found", code: "unauthorized" }],
    restricted: [
      [403, { message: "Permission denied", code: "permission_denied" }],
      [
        401,
        {
          message: "We have detected you are using an unrecognised IP address",
          code: "unauthorized",
        },
      ],
    ],
  },
  {
    id: "ses",
    config: { region: "eu-west-1" },
    calls: [
      "POST https://email.eu-west-1.amazonaws.com/v2/email/list-identities",
      "GET https://email.eu-west-1.amazonaws.com/v2/email/account",
    ],
    good: [
      [
        200,
        {
          EmailIdentities: [
            {
              IdentityName: "example.com",
              VerificationStatus: "SUCCESS",
              SendingEnabled: true,
            },
            {
              IdentityName: "ada@example.org",
              VerificationStatus: "SUCCESS",
              SendingEnabled: true,
            },
            {
              IdentityName: "new.example.com",
              VerificationStatus: "PENDING",
              SendingEnabled: false,
            },
          ],
        },
      ],
    ],
    domains: ["example.com", "ada@example.org"],
    plans: [
      [
        [
          [200, {}],
          [
            200,
            {
              ProductionAccessEnabled: true,
              SendQuota: {
                Max24HourSend: 50000,
                MaxSendRate: 14,
                SentLast24Hours: 3,
              },
            },
          ],
        ],
        { daily: 50000 },
      ],
      [
        [
          [200, {}],
          [200, { SendQuota: { Max24HourSend: -1 } }],
        ],
        undefined,
      ],
    ],
    bad: [
      403,
      { message: "The security token included in the request is invalid." },
    ],
    restricted: [
      [
        403,
        {
          Message:
            "User: arn:aws:iam::123456789012:user/mail is not authorized to perform: ses:ListEmailIdentities",
        },
      ],
    ],
  },
  {
    id: "postmark",
    calls: ["GET https://api.postmarkapp.com/server"],
    good: [[200, { ID: 1, Name: "Production" }]],
    bad: [
      401,
      {
        ErrorCode: 10,
        Message: "Request does not contain a valid Server token.",
      },
    ],
    restricted: [[403, { ErrorCode: 0, Message: "Forbidden" }]],
  },
  {
    id: "mailgun",
    config: { domain: "mg.example.com", region: "eu" },
    calls: [
      "GET https://api.eu.mailgun.net/v4/domains?state=active&limit=1000",
      "GET https://api.eu.mailgun.net/v5/accounts/limit/custom/monthly",
    ],
    good: [
      [
        200,
        {
          items: [
            { name: "mg.example.com", state: "active", is_disabled: false },
            { name: "off.example.com", state: "active", is_disabled: true },
          ],
        },
      ],
    ],
    domains: ["mg.example.com"],
    plans: [
      [
        [
          [200, {}],
          [200, { limit: 5000, current: 12, period: "m" }],
        ],
        { monthly: 5000 },
      ],
      [
        [
          [200, {}],
          [404, { message: "No threshold for account" }],
        ],
        undefined,
      ],
    ],
    bad: [401, { message: "Invalid private key" }],
    unclear: true,
    restricted: [
      [401, "Forbidden"],
      [403, { message: "Forbidden" }],
    ],
  },
  {
    id: "sendgrid",
    calls: [
      "GET https://api.sendgrid.com/v3/scopes",
      "GET https://api.sendgrid.com/v3/whitelabel/domains",
      "GET https://api.sendgrid.com/v3/user/account",
      "GET https://api.sendgrid.com/v3/user/credits",
    ],
    good: [
      [200, { scopes: ["mail.send", "whitelabel.read"] }],
      [
        200,
        [
          { domain: "example.com", valid: true },
          { domain: "new.example.com", valid: false },
        ],
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, { scopes: [] }],
          [200, { reputation: 100, type: "free" }],
          [200, { remain: 90, total: 100, reset_frequency: "daily" }],
        ],
        { free: true, daily: 100 },
      ],
      [
        [
          [200, { scopes: [] }],
          [200, { reputation: 100, type: "paid" }],
          [200, { remain: 200, total: 50000, reset_frequency: "monthly" }],
        ],
        { free: false, monthly: 50000 },
      ],
      [
        [
          [200, { scopes: [] }],
          [403, {}],
          [200, { total: 100, reset_frequency: "weekly" }],
        ],
        undefined,
      ],
    ],
    bad: [401, { errors: [{ field: null, message: "unauthorized" }] }],
    restricted: [
      [200, { scopes: ["mail.send"] }],
      [403, { errors: [{ field: null, message: "access forbidden" }] }],
    ],
  },
  {
    id: "mailersend",
    calls: [
      "GET https://api.mailersend.com/v1/domains?limit=100",
      "GET https://api.mailersend.com/v1/account",
    ],
    good: [
      [
        200,
        {
          data: [
            { name: "example.com", is_verified: true },
            { name: "new.example.com", is_verified: false },
          ],
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, {}],
          [
            200,
            {
              data: {
                plan_type: "free",
                status: "approved",
                emails: { sent: 3, limit: 500 },
              },
            },
          ],
        ],
        { free: true, monthly: 500 },
      ],
      [
        [
          [200, {}],
          [
            200,
            {
              data: {
                plan_type: "starter",
                status: "approved",
                emails: { sent: 12000, limit: -1 },
              },
            },
          ],
        ],
        { free: false },
      ],
      [
        [
          [200, {}],
          [
            200,
            {
              data: {
                plan_type: "sandbox",
                status: "pending",
                emails: { sent: 3, limit: 100 },
              },
            },
          ],
        ],
        undefined,
      ],
    ],
    bad: [401, { message: "Unauthenticated." }],
    restricted: [[403, { message: "This action is unauthorized. #MS40301" }]],
  },
  {
    id: "smtp2go",
    calls: [
      "POST https://api.smtp2go.com/v3/api_keys/permissions",
      "POST https://api.smtp2go.com/v3/domain/view",
      "POST https://api.smtp2go.com/v3/stats/email_cycle",
    ],
    good: [
      [200, { data: ["/email/send", "/domain/view", "/stats/email_cycle"] }],
      [
        200,
        {
          data: {
            domains: [
              {
                domain: {
                  fulldomain: "example.com",
                  dkim_verified: true,
                  rpath_verified: true,
                },
              },
              {
                domain: {
                  fulldomain: "new.example.com",
                  dkim_verified: false,
                  rpath_verified: true,
                },
              },
            ],
          },
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, { data: ["/stats/email_cycle"] }],
          [
            200,
            {
              data: { cycle_used: 1, cycle_remaining: 9999, cycle_max: 10000 },
            },
          ],
        ],
        { monthly: 10000 },
      ],
    ],
    bad: [
      400,
      {
        request_id: "4281b69d-54d9-4d48-ba60-75ae9562ef7d",
        data: {
          error:
            "An API User matching the passed 'api_key' was not found, Please check the key is correct and try again",
          error_code: "E_ApiResponseCodes.API_EXCEPTION",
        },
      },
    ],
    restricted: [
      [200, { data: ["/email/send"] }],
      [
        400,
        {
          data: {
            error: "You do not have permission to access this API endpoint",
            error_code: "E_ApiResponseCodes.ENDPOINT_PERMISSION_DENIED",
          },
        },
      ],
    ],
  },
  {
    id: "mailjet",
    calls: [
      "GET https://api.mailjet.com/v3/REST/sender?Status=Active&Limit=100",
    ],
    good: [
      [
        200,
        {
          Data: [
            { Email: "*@example.com", Status: "Active" },
            { Email: "ada@example.org", Status: "Active" },
            { Email: "x@example.net", Status: "Inactive" },
          ],
        },
      ],
    ],
    domains: ["example.com", "ada@example.org"],
    bad: [401, ""],
    restricted: [[403, { ErrorMessage: "Operation not allowed" }]],
  },
  {
    id: "mailtrap",
    config: { baseUrl: "https://bulk.api.mailtrap.io" },
    calls: [
      "GET https://mailtrap.io/api/domains",
      "GET https://mailtrap.io/api/billing/usage",
    ],
    good: [
      [
        200,
        {
          data: [
            {
              domain_name: "example.com",
              dns_verified: true,
              compliance_status: "compliant",
            },
            {
              domain_name: "new.example.com",
              dns_verified: true,
              compliance_status: "under_review",
            },
          ],
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, {}],
          [
            200,
            {
              billing: {
                cycle_start: "2026-12-01T00:00:00Z",
                cycle_end: "2027-01-01T00:00:00Z",
              },
              sending: {
                plan: { name: "Free" },
                usage: { sent_messages_count: { current: 5, limit: 4000 } },
              },
            },
          ],
        ],
        { free: true, monthly: 4000 },
      ],
      [
        [
          [200, {}],
          [
            200,
            {
              billing: {
                cycle_start: "2026-01-01T00:00:00Z",
                cycle_end: "2027-01-01T00:00:00Z",
              },
              sending: {
                plan: { name: "Business" },
                usage: { sent_messages_count: { current: 5, limit: 1200000 } },
              },
            },
          ],
        ],
        undefined,
      ],
    ],
    bad: [401, { error: "Incorrect API token" }],
    restricted: [[403, { errors: "Access forbidden" }]],
  },
  {
    id: "elasticemail",
    calls: [
      "GET https://api.elasticemail.com/v4/domains",
      "GET https://api.elasticemail.com/v4/account",
    ],
    good: [
      [
        200,
        [
          { Domain: "example.com", Spf: true, Dkim: true },
          { Domain: "new.example.com", Spf: true, Dkim: false },
        ],
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, []],
          [200, { Sending: { DailySendLimit: 100000 } }],
        ],
        { daily: 100000 },
      ],
    ],
    bad: [400, { Error: "APIKey Expired" }],
    restricted: [[400, { Error: "Access Denied." }]],
  },
  {
    id: "plunk",
    calls: ["POST https://next-api.useplunk.com/v1/verify"],
    good: [[200, { success: true, data: { valid: true } }]],
    bad: [
      401,
      {
        success: false,
        error: { code: "INVALID_API_KEY", message: "Invalid secret API key." },
      },
    ],
    restricted: [
      [
        403,
        {
          success: false,
          error: {
            code: "API_KEY_PERMISSION_DENIED",
            message: "This API key needs emails: read.",
          },
        },
      ],
    ],
  },
  {
    id: "mandrill",
    calls: ["POST https://mandrillapp.com/api/1.4/senders/domains"],
    good: [
      [
        200,
        [
          {
            domain: "example.com",
            valid_signing: true,
            verified_at: "2026-01-01 00:00:00",
          },
          {
            domain: "new.example.com",
            valid_signing: false,
            verified_at: null,
          },
        ],
      ],
    ],
    domains: ["example.com"],
    bad: [
      401,
      {
        status: "error",
        code: 401,
        name: "Invalid_Key",
        message: "Invalid API key",
      },
    ],
    restricted: [
      [
        401,
        {
          status: "error",
          message: "This key does not have permission to call senders/domains",
        },
      ],
      [
        401,
        {
          status: "error",
          message: "IP does not have permission to use this key",
        },
      ],
    ],
  },
  {
    id: "sparkpost",
    config: { region: "eu" },
    calls: [
      "GET https://api.eu.sparkpost.com/api/v1/sending-domains?ownership_verified=true",
      "GET https://api.eu.sparkpost.com/api/v1/account?include=usage",
    ],
    good: [
      [
        200,
        {
          results: [
            {
              domain: "example.com",
              status: { ownership_verified: true, compliance_status: "valid" },
            },
            {
              domain: "held.example.com",
              status: {
                ownership_verified: true,
                compliance_status: "pending",
              },
            },
          ],
        },
      ],
    ],
    domains: ["example.com"],
    plans: [
      [
        [
          [200, {}],
          [
            200,
            {
              results: {
                subscription: { plan_volume: 500000 },
                usage: {
                  day: { limit: 50000, used: 8367 },
                  month: { limit: 500000, used: 40321 },
                },
              },
            },
          ],
        ],
        { monthly: 500000, daily: 50000 },
      ],
      [
        [
          [200, {}],
          [200, { results: { subscription: { plan_volume: 500000 } } }],
        ],
        undefined,
      ],
    ],
    bad: [401, { errors: [{ message: "Unauthorized." }] }],
    unclear: true,
    restricted: [[403, { errors: [{ message: "Forbidden." }] }]],
  },
];

function run(item: Case, answers: Answer[]) {
  const calls: string[] = [];
  const ctx: ProviderCallContext = {
    providerId: "prov",
    secrets: { apiKey: "key", apiSecret: "secret" },
    config: item.config ?? {},
    now: new Date("2026-12-23T12:00:00.000Z"),
    fetch: async (url, init) => {
      const [status, body, headers] = answers[calls.length] ?? [500, {}];
      calls.push(`${init?.method} ${url}`);
      return new Response(
        typeof body === "string" ? body : JSON.stringify(body),
        { status, headers },
      );
    },
  };
  return { calls, result: getAdapter(item.id).check?.(ctx) };
}

describe.each(CASES)("$id check", (item) => {
  it("accepts a good key and lists what is verified", async () => {
    const { calls, result } = run(item, item.good);
    expect((await result)?.domains).toEqual(item.domains);
    expect(calls).toEqual(item.calls);
  });

  it("reports the plan only as far as the service states it", async () => {
    for (const [answers, plan] of item.plans ?? [])
      expect((await run(item, answers).result)?.plan).toEqual(plan);
    // The key works, but nothing else could be read.
    const [first] = item.good as [Answer];
    expect((await run(item, [first]).result)?.plan).toBeUndefined();
  });

  it("calls a refused key wrong", async () => {
    await expect(run(item, [item.bad]).result).rejects.toMatchObject({
      kind: item.unclear ? "permanent" : "auth",
    });
  });

  it("never calls a restricted key or an outage wrong", async () => {
    for (const answer of [...item.restricted, [503, "down"] as Answer]) {
      const error = await run(item, [answer]).result?.catch((e) => e);
      expect(error?.kind ?? "ok").not.toBe("auth");
    }
  });
});

it("leaves check out only where no key could prove itself", () => {
  const tested = ["smtp", ...CASES.map(({ id }) => id)];
  expect(
    listAdapters().flatMap(({ id, check }) =>
      Boolean(check) === tested.includes(id) ? [] : [id],
    ),
  ).toEqual([]);
});

it("keeps a good key good when the second read fails", async () => {
  for (const id of ["sendgrid", "smtp2go"]) {
    const item = CASES.find((each) => each.id === id) as Case;
    const [first] = item.good as [Answer];
    expect(await run(item, [first, [401, "no"]]).result).toEqual({
      domains: [],
    });
  }
});

describe("smtp check", () => {
  let identity: Identity;
  let close = () => {};
  beforeAll(() => {
    identity = throwawayIdentity();
    tls.setDefaultCACertificates([identity.ca]);
  });
  afterEach(() => close());

  async function check(password: string, options: FakeOptions = {}) {
    const server = await fakeSmtp(identity, options);
    close = server.close;
    const result = await getAdapter("smtp")
      .check?.({
        providerId: "relay",
        secrets: { apiKey: "ada", apiSecret: password },
        config: {
          host: "localhost",
          port: String(server.port),
          security: options.tls ? "tls" : "starttls",
        },
        fetch,
        // Long enough for a busy machine. Only the silent relays use it up.
        timeoutMs: 2000,
      })
      .catch((error) => error.kind);
    return { result, server };
  }

  it.each([{ tls: false }, { tls: true }])(
    "logs in and quits without sending %o",
    async (options) => {
      const { result, server } = await check("good", options);
      expect(result).toEqual({});
      await expect
        .poll(() => server.commands.join("\n"))
        .toMatch(/TLS AUTH(.|\n)*TLS QUIT/);
      expect(server.commands.join("\n")).not.toMatch(/MAIL|RCPT|DATA/);
    },
  );

  it.each([
    ["538 5.7.8 Authentication credentials invalid", "auth"],
    ["535 5.7.139 SmtpClientAuthentication is disabled", "permanent"],
    ["504 5.5.4 Unrecognized authentication type", "permanent"],
    ["454 4.7.0 Temporary authentication failure", "retryable"],
  ])("reads the login reply %s", async (refusal, kind) => {
    expect((await check("bad", { refusal })).result).toBe(kind);
  });

  it("tells a wrong password from a relay it can't log in to", async () => {
    expect((await check("bad")).result).toBe("auth");
    for (const options of [
      { noStartTls: true },
      { silent: true },
      { stallAt: "AUTH" },
      { greeting: "554 5.7.1 Go away" },
    ])
      expect((await check("good", options)).result).not.toBe("auth");
  });
});
