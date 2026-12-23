import tls from "node:tls";
import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  type FakeOptions,
  type Identity,
  fakeSmtp,
  throwawayIdentity,
} from "./fake-smtp.ts";
import { getAdapter } from "./index.ts";

type Answer = [status: number, body: unknown];
type Case = {
  id: string;
  config?: Record<string, string>;
  /** Method and URL of each call, in order. */
  calls: string[];
  good: Answer[];
  domains?: string[];
  /** What the service really answered to a fake key, or what its docs show. */
  bad: Answer;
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
    calls: ["GET https://api.brevo.com/v3/senders/domains"],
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
];

function run(item: Case, answers: Answer[]) {
  const calls: string[] = [];
  const ctx: ProviderCallContext = {
    providerId: "prov",
    secrets: { apiKey: "key", apiSecret: "secret" },
    config: item.config ?? {},
    now: new Date("2026-12-23T12:00:00.000Z"),
    fetch: async (url, init) => {
      const [status, body] = answers[calls.length] ?? [500, {}];
      calls.push(`${init?.method} ${url}`);
      return new Response(
        typeof body === "string" ? body : JSON.stringify(body),
        { status },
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

  it("calls a refused key wrong", async () => {
    await expect(run(item, [item.bad]).result).rejects.toMatchObject({
      kind: "auth",
    });
  });

  it("never calls a restricted key or an outage wrong", async () => {
    for (const answer of [...item.restricted, [503, "down"] as Answer]) {
      const error = await run(item, [answer]).result?.catch((e) => e);
      expect(error?.kind ?? "ok").not.toBe("auth");
    }
  });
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
        timeoutMs: 500,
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
