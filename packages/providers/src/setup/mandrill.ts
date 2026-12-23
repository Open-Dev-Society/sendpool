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
  sameUrl,
} from "./shared.ts";

const service: Service = {
  name: "Mandrill",
  needs:
    "Mandrill doesn't let this key do that. Use a key that may call senders and webhooks.",
  base: () => "https://mandrillapp.com",
  headers: () => ({}),
  // A key limited to some calls gets 401 as well, with another message.
  wrongKey: (_, message) => /invalid api key/i.test(message),
  limitedKey: (status) => status === 401 || status === 403,
};

/** All the API offers that adapters/mandrill.ts reads. It has no event for "delivered". */
const EVENTS = [
  "hard_bounce",
  "soft_bounce",
  "open",
  "click",
  "spam",
  "unsub",
  "reject",
];

const call = (ctx: ProviderCallContext, path: string, body = {}) =>
  caller(ctx, service)("POST", `/api/1.4${path}`, {
    key: requireKey(ctx),
    ...body,
  });

/** The records are fixed: https://mailchimp.com/developer/transactional/docs/authentication-delivery */
function shape(value: unknown): SetupDomain {
  const domain = asRecord(value);
  const name = asString(domain.domain) ?? "";
  const key = asString(domain.verify_txt_key);
  const valid = (part: unknown) => asRecord(part).valid === true;
  return {
    name,
    verified: Boolean(domain.valid_signing && domain.verified_at),
    records: present([
      record(name, {
        type: "TXT",
        name: "@",
        value: key ? `mandrill_verify.${key}` : undefined,
        ok: Boolean(domain.verified_at),
      }),
      record(name, {
        type: "CNAME",
        name: "mte1._domainkey",
        value: "dkim1.mandrillapp.com",
        ok: valid(domain.dkim),
      }),
      record(name, {
        type: "CNAME",
        name: "mte2._domainkey",
        value: "dkim2.mandrillapp.com",
        ok: valid(domain.dkim2),
      }),
      record(name, {
        type: "TXT",
        name: "_dmarc",
        value: "v=DMARC1; p=none",
        ok: valid(domain.dmarc),
      }),
    ]),
  };
}

/** https://mailchimp.com/developer/transactional/api/senders/list-sender-domains/ */
const find = async (ctx: ProviderCallContext, name: string) =>
  list(await call(ctx, "/senders/domains")).find(
    ({ domain }) => domain === name,
  );

export const mandrill: ServiceSetup = {
  async domains(ctx) {
    return list(await call(ctx, "/senders/domains")).map(shape);
  },
  /** https://mailchimp.com/developer/transactional/api/senders/add-sender-domain/ */
  async addDomain(ctx, name) {
    return shape(
      (await find(ctx, name)) ??
        (await call(ctx, "/senders/add-domain", { domain: name })),
    );
  },
  /** https://mailchimp.com/developer/transactional/api/senders/check-domain-settings/ */
  async verifyDomain(ctx, name) {
    // check-domain adds a domain it doesn't know.
    if (!(await find(ctx, name))) throw notThere(service, name);
    return shape(await call(ctx, "/senders/check-domain", { domain: name }));
  },
  /**
   * https://mailchimp.com/developer/transactional/api/webhooks/
   * It signs the URL too, so Sendpool has to keep exactly the one that is registered.
   */
  async addWebhook(ctx, url) {
    const there = list(await call(ctx, "/webhooks/list")).find((hook) =>
      sameUrl(hook.url, url),
    );
    if (there)
      return {
        ...existing(service, {
          secret: asString(there.auth_key),
          events: there.events,
          wanted: EVENTS,
        }),
        config: { webhookUrl: String(there.url) },
      };
    const made = asRecord(
      await call(ctx, "/webhooks/add", {
        url,
        description: "Sendpool",
        events: EVENTS,
      }),
    );
    return {
      existing: false,
      secret: asString(made.auth_key),
      config: { webhookUrl: url },
    };
  },
};
