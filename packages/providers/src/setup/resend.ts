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
  name: "Resend",
  needs:
    "This Resend key can only send. Use a full access key to do this here.",
  base: () => "https://api.resend.com",
  headers: (ctx) => ({ authorization: `Bearer ${requireKey(ctx)}` }),
  // https://resend.com/docs/api-reference/errors : 403 also means "registered already".
  wrongKey: (_, message) => /api key is (invalid|not active)/i.test(message),
  limitedKey: (_, message) => /restricted to only send/i.test(message),
};

/** The events adapters/resend.ts understands. https://resend.com/docs/webhooks/event-types */
const EVENTS = [
  "email.delivered",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
  "email.delivery_delayed",
  "email.failed",
  "email.suppressed",
];

/** https://resend.com/docs/api-reference/pagination */
async function all(
  ctx: ProviderCallContext,
  path: string,
): Promise<Record<string, unknown>[]> {
  const call = caller(ctx, service);
  const items: Record<string, unknown>[] = [];
  let after = "";
  for (;;) {
    const page = asRecord(await call("GET", `${path}?limit=100${after}`));
    const data = list(page.data);
    items.push(...data);
    const last = asString(data.at(-1)?.id);
    if (page.has_more !== true || !last) return items;
    after = `&after=${encodeURIComponent(last)}`;
  }
}

function shape(value: unknown): SetupDomain {
  const domain = asRecord(value);
  const name = asString(domain.name) ?? "";
  const records = list(domain.records);
  // "partially_verified" and a re-check in progress can still send.
  const sending = records.filter(({ record }) =>
    ["DKIM", "SPF"].includes(String(record)),
  );
  return {
    name,
    verified:
      domain.status === "verified" ||
      (sending.length > 0 &&
        sending.every(({ status }) => status === "verified")),
    records: present(
      records.map((item) =>
        record(name, {
          type: item.type,
          name: item.name,
          value: item.value,
          priority: item.priority,
          ok: item.status === "verified",
        }),
      ),
    ),
  };
}

const get = async (ctx: ProviderCallContext, id: unknown) =>
  shape(
    await caller(ctx, service)(
      "GET",
      `/domains/${encodeURIComponent(String(id))}`,
    ),
  );

const find = async (ctx: ProviderCallContext, name: string) =>
  (await all(ctx, "/domains")).find((domain) => domain.name === name);

export const resend: ServiceSetup = {
  /**
   * https://resend.com/docs/api-reference/domains/list-domains
   * https://resend.com/docs/api-reference/domains/get-domain
   */
  async domains(ctx) {
    const found: SetupDomain[] = [];
    for (const domain of await all(ctx, "/domains"))
      found.push(
        domain.status === "verified"
          ? shape(domain)
          : await get(ctx, domain.id),
      );
    return found;
  },
  /** https://resend.com/docs/api-reference/domains/create-domain */
  async addDomain(ctx, name) {
    const there = await find(ctx, name);
    return there
      ? get(ctx, there.id)
      : shape(await caller(ctx, service)("POST", "/domains", { name }));
  },
  /** https://resend.com/docs/api-reference/domains/verify-domain : the check goes on after this. */
  async verifyDomain(ctx, name) {
    const there = await find(ctx, name);
    if (!there) throw notThere(service, name);
    await caller(ctx, service)(
      "POST",
      `/domains/${encodeURIComponent(String(there.id))}/verify`,
    );
    return get(ctx, there.id);
  },
  /**
   * https://resend.com/docs/api-reference/webhooks/list-webhooks
   * https://resend.com/docs/api-reference/webhooks/get-webhook
   * https://resend.com/docs/api-reference/webhooks/create-webhook
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const there = (await all(ctx, "/webhooks")).find(({ endpoint }) =>
      sameUrl(endpoint, url),
    );
    if (there) {
      const hook = asRecord(
        await call("GET", `/webhooks/${encodeURIComponent(String(there.id))}`),
      );
      return existing(service, {
        secret: asString(hook.signing_secret),
        enabled: hook.status !== "disabled",
        events: hook.events,
        wanted: EVENTS,
      });
    }
    const made = asRecord(
      await call("POST", "/webhooks", { endpoint: url, events: EVENTS }),
    );
    return { existing: false, secret: asString(made.signing_secret) };
  },
};
