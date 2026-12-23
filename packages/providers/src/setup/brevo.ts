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
  sharedSecret,
} from "./shared.ts";

const service: Service = {
  name: "Brevo",
  needs: "Brevo doesn't let this key do that. Make a new API key in Brevo.",
  base: () => "https://api.brevo.com",
  headers: (ctx) => ({ "api-key": requireKey(ctx) }),
  // A known key used from an unknown IP address gets 401 too, with another message.
  wrongKey: (_, message) => /key not found/i.test(message),
};

/** Subscribed in camelCase, sent in snake_case: https://developers.brevo.com/docs/transactional-webhooks */
const EVENTS = [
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
];

const path = (name: string) =>
  `/v3/senders/domains/${encodeURIComponent(name)}`;

/** https://developers.brevo.com/reference/get-domain-configuration */
async function get(
  ctx: ProviderCallContext,
  name: string,
): Promise<SetupDomain> {
  const domain = asRecord(await caller(ctx, service)("GET", path(name)));
  return {
    name,
    verified: domain.verified === true && domain.authenticated === true,
    records: present(
      Object.values(asRecord(domain.dns_records)).map((value) => {
        const { host_name, status, ...item } = asRecord(value);
        return record(name, {
          type: item.type,
          name: host_name,
          value: item.value,
          ok: status === true,
        });
      }),
    ),
  };
}

/** Undefined when `error` is Brevo saying no. Anything else, such as a wrong key, goes on up. */
function saidNo(error: unknown): undefined {
  if (
    error instanceof SetupError &&
    ["refused", "not_found"].includes(error.reason)
  )
    return undefined;
  throw error;
}

/** https://developers.brevo.com/reference/get-senders */
async function sender(ctx: ProviderCallContext, email: string) {
  const { senders } = asRecord(
    await caller(ctx, service)("GET", "/v3/senders"),
  );
  return list(senders).find(
    (item) => asString(item.email)?.toLowerCase() === email,
  );
}

export const brevo: ServiceSetup = {
  /** https://developers.brevo.com/reference/get-domains */
  async domains(ctx) {
    const found: SetupDomain[] = [];
    const answer = await caller(ctx, service)("GET", "/v3/senders/domains");
    for (const domain of list(asRecord(answer).domains)) {
      const name = asString(domain.domain_name);
      if (!name) continue;
      found.push(
        domain.verified === true && domain.authenticated === true
          ? { name, verified: true, records: [] }
          : await get(ctx, name),
      );
    }
    return found;
  },
  /** https://developers.brevo.com/reference/create-domain */
  async addDomain(ctx, name) {
    const there = await get(ctx, name).catch(saidNo);
    if (there) return there;
    await caller(ctx, service)("POST", "/v3/senders/domains", { name });
    return get(ctx, name);
  },
  /**
   * https://developers.brevo.com/reference/authenticate-domain : a refusal is also how Brevo
   * says that a record is still missing, and the domain itself then shows which.
   */
  async verifyDomain(ctx, name) {
    await caller(ctx, service)("PUT", `${path(name)}/authenticate`).catch(
      saidNo,
    );
    const domain = await get(ctx, name).catch(saidNo);
    if (!domain) throw notThere(service, name);
    return domain;
  },
  /** https://developers.brevo.com/reference/create-sender : Brevo emails a 6-digit code. */
  async addSender(ctx, email) {
    const there = await sender(ctx, email);
    if (!there)
      await caller(ctx, service)("POST", "/v3/senders", { email, name: email });
    return { email, verified: there?.active === true, confirm: "code" };
  },
  /** https://developers.brevo.com/reference/validate-sender-by-otp */
  async confirmSender(ctx, email, code) {
    const there = await sender(ctx, email);
    if (!there) throw notThere(service, email);
    if (there.active !== true)
      await caller(ctx, service)(
        "PUT",
        `/v3/senders/${encodeURIComponent(String(there.id))}/validate`,
        { otp: Number(code) },
      );
    return { email, verified: true, confirm: "code" };
  },
  /**
   * https://developers.brevo.com/reference/get-webhooks
   * https://developers.brevo.com/reference/create-webhook
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const { webhooks } = asRecord(
      await call("GET", "/v3/webhooks?type=transactional"),
    );
    const there = list(webhooks).find((hook) => sameUrl(hook.url, url));
    if (there)
      return existing(service, {
        secret: asString(asRecord(there.auth).token),
        events: there.events,
        wanted: EVENTS,
      });
    const secret = sharedSecret(ctx);
    await call("POST", "/v3/webhooks", {
      url,
      description: "Sendpool",
      type: "transactional",
      events: EVENTS,
      auth: { type: "bearer", token: secret },
    });
    return { existing: false, secret };
  },
};
