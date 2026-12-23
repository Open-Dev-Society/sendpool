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
  name: "SendGrid",
  needs:
    "SendGrid doesn't let this key do that. Use a key with full access to do this here.",
  base: () => "https://api.sendgrid.com",
  headers: (ctx) => ({ authorization: `Bearer ${requireKey(ctx)}` }),
  wrongKey: (status) => status === 401,
};

/** The switches for the events adapters/sendgrid.ts understands. */
const EVENTS = [
  "delivered",
  "bounce",
  "dropped",
  "deferred",
  "open",
  "click",
  "spam_report",
  "unsubscribe",
  "group_unsubscribe",
];

function shape(value: unknown): SetupDomain {
  const domain = asRecord(value);
  const name = asString(domain.domain) ?? "";
  return {
    name,
    verified: domain.valid === true,
    records: present(
      Object.values(asRecord(domain.dns)).map((value) => {
        const { type, host, data, valid } = asRecord(value);
        return record(name, {
          type,
          name: host,
          value: data,
          ok: valid === true,
        });
      }),
    ),
  };
}

/** https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/list-all-authenticated-domains */
async function all(ctx: ProviderCallContext, query = "") {
  const found: Record<string, unknown>[] = [];
  for (;;) {
    const page = list(
      await caller(ctx, service)(
        "GET",
        `/v3/whitelabel/domains?limit=50&offset=${found.length}${query}`,
      ),
    );
    found.push(...page);
    if (page.length < 50) return found;
  }
}

/** One domain can be there more than once. The one that works counts. */
async function find(ctx: ProviderCallContext, name: string) {
  const same = (await all(ctx, `&domain=${encodeURIComponent(name)}`)).filter(
    ({ domain }) => domain === name,
  );
  return same.find(({ valid }) => valid === true) ?? same[0];
}

/** https://www.twilio.com/docs/sendgrid/api-reference/sender-verification/get-all-verified-senders */
async function findSender(
  ctx: ProviderCallContext,
  wanted: (item: Record<string, unknown>) => boolean,
) {
  let after = "";
  for (;;) {
    const { results } = asRecord(
      await caller(ctx, service)(
        "GET",
        `/v3/verified_senders?limit=50${after}`,
      ),
    );
    const page = list(results);
    const match = page.find(wanted);
    const last = asString(page.at(-1)?.id);
    if (match || page.length < 50 || !last) return match;
    after = `&lastSeenID=${encodeURIComponent(last)}`;
  }
}

export const sendgrid: ServiceSetup = {
  async domains(ctx) {
    return (await all(ctx)).map(shape);
  },
  /** https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/authenticate-a-domain */
  async addDomain(ctx, name) {
    return shape(
      (await find(ctx, name)) ??
        (await caller(ctx, service)("POST", "/v3/whitelabel/domains", {
          domain: name,
        })),
    );
  },
  /** https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/validate-a-domain-authentication */
  async verifyDomain(ctx, name) {
    const there = await find(ctx, name);
    if (!there) throw notThere(service, name);
    const path = `/v3/whitelabel/domains/${encodeURIComponent(String(there.id))}`;
    const call = caller(ctx, service);
    await call("POST", `${path}/validate`);
    return shape(await call("GET", path));
  },
  /** The first one is enough to send from. */
  async senders(ctx) {
    const one = await findSender(ctx, ({ verified }) => verified === true);
    return [asString(one?.from_email) ?? []].flat();
  },
  /** https://www.twilio.com/docs/sendgrid/api-reference/sender-verification/create-verified-sender-request */
  async addSender(ctx, email) {
    const there = await findSender(
      ctx,
      (item) => asString(item.from_email)?.toLowerCase() === email,
    );
    if (!there)
      await caller(ctx, service)("POST", "/v3/verified_senders", {
        nickname: email,
        from_email: email,
        reply_to: email,
      });
    return { email, verified: there?.verified === true, confirm: "link" };
  },
  /**
   * https://www.twilio.com/docs/sendgrid/api-reference/webhooks/get-all-event-webhooks
   * https://www.twilio.com/docs/sendgrid/api-reference/webhooks/create-an-event-webhook
   * https://www.twilio.com/docs/sendgrid/api-reference/webhooks/toggle-signature-verification-for-an-event-webhook
   * SendGrid can't send a shared secret, so the secret is the public key of its signature.
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const path = "/v3/user/webhooks/event/settings";
    const { webhooks } = asRecord(await call("GET", `${path}/all`));
    const there = list(webhooks).find((hook) => sameUrl(hook.url, url));
    if (there) {
      const secret = asString(there.public_key);
      return {
        ...(secret
          ? {}
          : {
              problem:
                "This webhook isn't signed. Turn on signature verification for it in SendGrid, then try again.",
            }),
        ...existing(service, {
          secret,
          enabled: there.enabled === true,
          events: EVENTS.filter((event) => there[event] === true),
          wanted: EVENTS,
        }),
      };
    }
    const made = asRecord(
      await call("POST", path, {
        enabled: true,
        url,
        friendly_name: "Sendpool",
        processed: false,
        group_resubscribe: false,
        ...Object.fromEntries(EVENTS.map((event) => [event, true])),
      }),
    );
    const signed = asRecord(
      await call(
        "PATCH",
        `${path}/signed/${encodeURIComponent(String(made.id))}`,
        { enabled: true },
      ),
    );
    return { existing: false, secret: asString(signed.public_key) };
  },
};
