import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { requireKey } from "../adapters/shared.ts";
import { basicAuth } from "../http.ts";
import { asRecord, asString } from "../webhook.ts";
import {
  type Service,
  type ServiceSetup,
  type SetupDomain,
  SetupError,
  caller,
  existing,
  list,
  notThere,
  present,
  record,
  saidNo,
  sameUrl,
} from "./shared.ts";

const service: Service = {
  name: "Mailgun",
  needs:
    "Mailgun refused this key. It is wrong, or it is a sending key, which can only send. Use an account API key to do this here.",
  base: (ctx) =>
    ctx.config.region === "eu"
      ? "https://api.eu.mailgun.net"
      : "https://api.mailgun.net",
  headers: (ctx) => ({ authorization: basicAuth("api", requireKey(ctx)) }),
  // Both get 401 "Invalid private key", so it never claims to know which.
  wrongKey: () => false,
  limitedKey: (status) => status === 401 || status === 403,
};

/** "failed" arrives for both kinds of failure. */
const EVENTS = [
  "delivered",
  "opened",
  "clicked",
  "unsubscribed",
  "complained",
  "permanent_fail",
  "temporary_fail",
];

const path = (name: string) => `/v4/domains/${encodeURIComponent(name)}`;

/** Only what sending needs: receiving_dns_records would move the domain's incoming mail. */
function shape(value: unknown): SetupDomain {
  const answer = asRecord(value);
  const domain = asRecord(answer.domain);
  const name = asString(domain.name) ?? "";
  return {
    name,
    verified: domain.state === "active" && domain.is_disabled !== true,
    records: present(
      list(answer.sending_dns_records).map((item) =>
        record(name, {
          type: item.record_type,
          name: item.name,
          value: item.value,
          priority: item.priority,
          ok: item.valid === "valid",
        }),
      ),
    ),
  };
}

/** https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/get-v4-domains-name */
const get = async (ctx: ProviderCallContext, name: string) =>
  shape(await caller(ctx, service)("GET", path(name)));

export const mailgun: ServiceSetup = {
  /** https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/get-v4-domains */
  async domains(ctx) {
    const answer = await caller(ctx, service)("GET", "/v4/domains?limit=1000");
    const found: SetupDomain[] = [];
    for (const domain of list(asRecord(answer).items)) {
      const name = asString(domain.name);
      if (!name) continue;
      const waiting = domain.state === "unverified";
      found.push(waiting ? await get(ctx, name) : shape({ domain }));
    }
    return found;
  },
  /** https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/post-v4-domains */
  async addDomain(ctx, name) {
    const there = await get(ctx, name).catch(saidNo);
    if (there) return there;
    const form = new FormData();
    form.set("name", name);
    return shape(await caller(ctx, service)("POST", "/v4/domains", form));
  },
  /** https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domains/put-v4-domains-name-verify */
  async verifyDomain(ctx, name) {
    try {
      return shape(await caller(ctx, service)("PUT", `${path(name)}/verify`));
    } catch (error) {
      if (error instanceof SetupError && error.reason === "not_found")
        throw notThere(service, name);
      throw error;
    }
  },
  /**
   * For the one domain this service sends from.
   * https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domain-webhooks/get-v3-domains--domain--webhooks
   * https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/domain-webhooks/post-v4-domains--domain--webhooks
   * https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/account-webhooks/get-v1-webhooks
   * https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/account-management/get-v5-accounts-http_signing_key
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const domain = encodeURIComponent(ctx.config.domain ?? "");
    const { webhooks } = asRecord(
      await call("GET", `/v3/domains/${domain}/webhooks`),
    );
    // A key can be allowed one of these and not the other.
    const optional = (error: unknown) => {
      if (error instanceof SetupError) return undefined;
      throw error;
    };
    const everywhere = list(
      asRecord(await call("GET", "/v1/webhooks").catch(optional)).webhooks,
    ).find((hook) => sameUrl(hook.url, url));
    const events = Object.entries(asRecord(webhooks))
      .filter(([, hook]) => {
        const { urls } = asRecord(hook);
        return Array.isArray(urls) && urls.some((item) => sameUrl(item, url));
      })
      .map(([name]) => name)
      .concat(
        Array.isArray(everywhere?.event_types)
          ? everywhere.event_types.map(String)
          : [],
      );
    const { http_signing_key } = asRecord(
      await call("GET", "/v5/accounts/http_signing_key").catch(optional),
    );
    const secret = asString(http_signing_key);
    const unsigned =
      secret || ctx.secrets.webhookSecret
        ? {}
        : {
            problem:
              "Mailgun didn't share its HTTP webhook signing key. Copy it from Mailgun into the webhook secret, so that nobody else can send events here.",
          };
    if (events.length)
      return {
        ...unsigned,
        ...existing(service, { secret, events, wanted: EVENTS }),
      };
    await call(
      "POST",
      `/v4/domains/${domain}/webhooks`,
      new URLSearchParams([
        ["url", url],
        ...EVENTS.map((event): [string, string] => ["event_types", event]),
      ]),
    );
    return { existing: false, ...(secret ? { secret } : {}), ...unsigned };
  },
};
