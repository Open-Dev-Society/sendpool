import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { requireKey } from "../adapters/shared.ts";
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
  sameUrl,
} from "./shared.ts";

const service: Service = {
  name: "MailerSend",
  needs:
    "MailerSend doesn't let this token do that. Use a token with full access to do this here.",
  base: () => "https://api.mailersend.com",
  headers: (ctx) => ({ authorization: `Bearer ${requireKey(ctx)}` }),
  wrongKey: (status) => status === 401,
  // The plan's webhook limit is a 403 too.
  limitedKey: (status, message) => status === 403 && !/limit/i.test(message),
};

const EVENTS = [
  "activity.delivered",
  "activity.soft_bounced",
  "activity.hard_bounced",
  "activity.opened",
  "activity.clicked",
  "activity.unsubscribed",
  "activity.spam_complaint",
];

/** What /verify calls each of the records in /dns-records. */
const CHECKS: Record<string, string> = {
  spf: "spf",
  dkim_ms1: "dkim",
  dkim_ms2: "dkim",
  ownership: "ownership",
  return_path: "rp_cname",
  custom_tracking: "cname",
};

/** https://developers.mailersend.com/api/v1/domains.html#get-a-list-of-domains */
async function all(ctx: ProviderCallContext) {
  const found: Record<string, unknown>[] = [];
  for (let page = 1; ; page++) {
    const { data } = asRecord(
      await caller(ctx, service)("GET", `/v1/domains?limit=100&page=${page}`),
    );
    found.push(...list(data));
    if (list(data).length < 100) return found;
  }
}

const find = async (ctx: ProviderCallContext, name: string) =>
  (await all(ctx)).find((domain) => domain.name === name);

/**
 * https://developers.mailersend.com/api/v1/domains.html#get-dns-records
 * https://developers.mailersend.com/api/v1/domains.html#get-verification-status : checks DNS now.
 */
async function check(
  ctx: ProviderCallContext,
  domain: Record<string, unknown>,
): Promise<SetupDomain> {
  const call = caller(ctx, service);
  const name = asString(domain.name) ?? "";
  const path = `/v1/domains/${encodeURIComponent(String(domain.id))}`;
  const status = asRecord(asRecord(await call("GET", `${path}/verify`)).data);
  const records = asRecord(
    asRecord(await call("GET", `${path}/dns-records`)).data,
  );
  return {
    name,
    verified:
      domain.is_verified === true ||
      ["spf", "dkim", "ownership"].every((key) => status[key] === true),
    records: present(
      Object.entries(CHECKS).map(([key, check]) => {
        const { type, hostname, value } = asRecord(records[key]);
        return record(name, {
          type,
          name: hostname,
          value,
          ok: status[check] === true,
        });
      }),
    ),
  };
}

export const mailersend: ServiceSetup = {
  async domains(ctx) {
    const found: SetupDomain[] = [];
    for (const domain of await all(ctx))
      found.push(
        domain.is_verified === true
          ? { name: asString(domain.name) ?? "", verified: true, records: [] }
          : await check(ctx, domain),
      );
    return found;
  },
  /** https://developers.mailersend.com/api/v1/domains.html#add-a-domain */
  async addDomain(ctx, name) {
    const there =
      (await find(ctx, name)) ??
      asRecord(
        asRecord(await caller(ctx, service)("POST", "/v1/domains", { name }))
          .data,
      );
    return check(ctx, there);
  },
  async verifyDomain(ctx, name) {
    const there = await find(ctx, name);
    if (!there) throw notThere(service, name);
    return check(ctx, there);
  },
  /**
   * https://developers.mailersend.com/api/v1/webhooks.html : each webhook belongs to one domain
   * and has its own secret. Sendpool keeps one secret per service, so it can serve one domain.
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const domains = await all(ctx);
    const own = domains.filter(({ is_trial_domain }) => !is_trial_domain);
    const usable = own.length ? own : domains;
    for (const domain of domains) {
      const { data } = asRecord(
        await call(
          "GET",
          `/v1/webhooks?limit=100&domain_id=${encodeURIComponent(String(domain.id))}`,
        ),
      );
      const there = list(data).find((hook) => sameUrl(hook.url, url));
      if (there)
        return existing(service, {
          secret: asString(there.secret),
          enabled: there.enabled !== false,
          events: there.events,
          wanted: EVENTS,
        });
    }
    if (usable.length !== 1)
      throw new SetupError(
        "refused",
        usable.length
          ? "This MailerSend account has several domains, and each needs a webhook of its own. Add one in MailerSend for the domain you send from."
          : "Add a domain in MailerSend first. Its webhooks belong to a domain.",
      );
    const made = asRecord(
      asRecord(
        await call("POST", "/v1/webhooks", {
          url,
          name: "Sendpool",
          events: EVENTS,
          enabled: true,
          domain_id: usable[0]?.id,
        }),
      ).data,
    );
    return { existing: false, secret: asString(made.secret) };
  },
};
