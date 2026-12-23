import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { requireKey } from "../adapters/shared.ts";
import { asRecord, asString } from "../webhook.ts";
import {
  type Service,
  type ServiceSetup,
  type SetupDomain,
  caller,
  existing,
  list,
  notThere,
  present,
  record,
  saidNo,
  sameUrl,
  sharedSecret,
} from "./shared.ts";

const service: Service = {
  name: "SparkPost",
  needs:
    "SparkPost refused this key. It is wrong, or it may not use sending domains and webhooks. Allow both for the key in SparkPost.",
  base: (ctx) =>
    ctx.config.region === "eu"
      ? "https://api.eu.sparkpost.com"
      : "https://api.sparkpost.com",
  headers: (ctx) => ({ authorization: requireKey(ctx) }),
  // https://developers.sparkpost.com/api/#header-errors : 401 can mean either.
  wrongKey: () => false,
  limitedKey: (status) => status === 401 || status === 403,
};

const EVENTS = [
  "delivery",
  "delay",
  "bounce",
  "out_of_band",
  "policy_rejection",
  "generation_failure",
  "generation_rejection",
  "spam_complaint",
  "open",
  "click",
  "list_unsubscribe",
  "link_unsubscribe",
];

const path = (name: string) =>
  `/api/v1/sending-domains/${encodeURIComponent(name)}`;

function shape(name: string, value: unknown): SetupDomain {
  const { status, dkim } = asRecord(value);
  const state = asRecord(status);
  const { selector, public: key, signing_domain } = asRecord(dkim);
  return {
    name,
    verified:
      state.ownership_verified === true && state.compliance_status === "valid",
    records: present([
      selector && key
        ? record(name, {
            type: "TXT",
            name: `${selector}._domainkey.${asString(signing_domain) ?? name}`,
            value: `v=DKIM1; k=rsa; h=sha256; p=${key}`,
            ok: state.dkim_status === "valid",
          })
        : undefined,
    ]),
  };
}

const read = async (ctx: ProviderCallContext, name: string) =>
  asRecord(asRecord(await caller(ctx, service)("GET", path(name))).results);

/** https://developers.sparkpost.com/api/sending-domains/ */
async function add(ctx: ProviderCallContext, name: string) {
  const there = await read(ctx, name).catch(saidNo);
  if (there) return there;
  await caller(ctx, service)("POST", "/api/v1/sending-domains", {
    domain: name,
  });
  return read(ctx, name);
}

export const sparkpost: ServiceSetup = {
  async domains(ctx) {
    const { results } = asRecord(
      await caller(ctx, service)("GET", "/api/v1/sending-domains"),
    );
    const found: SetupDomain[] = [];
    for (const item of list(results)) {
      const name = asString(item.domain);
      if (!name) continue;
      const domain = shape(name, item);
      found.push(domain.verified ? domain : shape(name, await read(ctx, name)));
    }
    return found;
  },
  async addDomain(ctx, name) {
    return shape(name, await add(ctx, name));
  },
  async verifyDomain(ctx, name) {
    const there = await read(ctx, name).catch(saidNo);
    if (!there) throw notThere(service, name);
    await caller(ctx, service)("POST", `${path(name)}/verify`, {
      dkim_verify: true,
    }).catch(saidNo);
    return shape(name, await read(ctx, name));
  },
  /** A link sent to one mailbox proves the whole domain, without DNS. */
  async addSender(ctx, email) {
    const [mailbox, name = ""] = email.split("@");
    const domain = await add(ctx, name);
    const status = asRecord(domain.status);
    const { verified } = shape(name, domain);
    if (!verified && status.verification_mailbox !== mailbox)
      await caller(ctx, service)("POST", `${path(name)}/verify`, {
        verification_mailbox_verify: true,
        verification_mailbox: mailbox,
      });
    return { email, verified, confirm: "link" };
  },
  /** https://developers.sparkpost.com/api/webhooks/ : it tries the URL before it answers. */
  async addWebhook(ctx, url) {
    const call = caller({ ...ctx, timeoutMs: 30_000 }, service);
    const { results } = asRecord(await call("GET", "/api/v1/webhooks"));
    const there = list(results).find((hook) => sameUrl(hook.target, url));
    if (there)
      return existing(service, {
        secret: asString(asRecord(there.auth_credentials).password),
        enabled: there.active !== false,
        events: there.events,
        wanted: EVENTS,
      });
    const secret = sharedSecret(ctx);
    await call("POST", "/api/v1/webhooks", {
      name: "Sendpool",
      target: url,
      events: EVENTS,
      auth_type: "basic",
      auth_credentials: { username: "sendpool", password: secret },
    });
    return { existing: false, secret };
  },
};
