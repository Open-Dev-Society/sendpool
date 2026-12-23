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
  name: "Mailtrap",
  needs:
    "Mailtrap doesn't let this token do that. Use a token with admin access to the account.",
  base: () => "https://mailtrap.io",
  headers: (ctx) => ({ authorization: `Bearer ${requireKey(ctx)}` }),
  wrongKey: (status) => status === 401,
};

const EVENTS = [
  "delivery",
  "soft_bounce",
  "bounce",
  "suspension",
  "unsubscribe",
  "open",
  "spam_complaint",
  "click",
  "reject",
];

const bulk = (ctx: ProviderCallContext) =>
  /^https:\/\/bulk\.api\.mailtrap\.io/.test(ctx.config.baseUrl?.trim() ?? "");

/** config.baseUrl names the sending host. Everything here is on another one. */
function api(ctx: ProviderCallContext) {
  const { baseUrl = "", ...config } = ctx.config;
  const sending = /^https:\/\/(send|bulk)\.api\.mailtrap\.io\/?$/.test(
    baseUrl.trim(),
  );
  return caller({ ...ctx, config: sending ? config : ctx.config }, service);
}

/** What compliance_status means for the person, once DNS is done. */
const WAITING: Record<string, string> = {
  missing_company_info: "Mailtrap still needs your company details.",
  awaiting_questionnaire: "Mailtrap still has questions about your sending.",
  awaiting_card_verification:
    "Mailtrap still needs a card to check who you are.",
  under_review: "Mailtrap is still reviewing this domain.",
  non_compliant: "Mailtrap didn't approve this domain.",
  suspended: "Mailtrap suspended this domain.",
};

function shape(value: unknown): SetupDomain {
  const domain = asRecord(value);
  const name = asString(domain.domain_name) ?? "";
  const waiting = WAITING[String(domain.compliance_status)];
  return {
    name,
    verified:
      domain.dns_verified === true && domain.compliance_status === "compliant",
    records: present(
      list(domain.dns_records)
        .filter(({ key }) => key !== "inbound_mx")
        .map((item) =>
          record(name, {
            type: item.type,
            // The full name. "name" is only the part before the domain.
            name: item.domain ?? item.name,
            value: item.value,
            ok: item.status === "pass",
          }),
        ),
    ),
    ...(waiting ? { note: `${waiting} Open the domain in Mailtrap.` } : {}),
  };
}

/** https://docs.mailtrap.io/developers/email-sending/domains/list-domains */
const all = async (ctx: ProviderCallContext) =>
  list(asRecord(await api(ctx)("GET", "/api/domains")).data);

const find = async (ctx: ProviderCallContext, name: string) =>
  (await all(ctx)).find((domain) => domain.domain_name === name);

export const mailtrap: ServiceSetup = {
  async domains(ctx) {
    return (await all(ctx)).filter(({ demo }) => demo !== true).map(shape);
  },
  /** https://docs.mailtrap.io/developers/email-sending/domains/create-domain */
  async addDomain(ctx, name) {
    return shape(
      (await find(ctx, name)) ??
        (await api(ctx)("POST", "/api/domains", {
          domain: { domain_name: name },
        })),
    );
  },
  /**
   * https://docs.mailtrap.io/developers/email-sending/domains/get-domain : no call asks for a
   * check, Mailtrap makes them by itself. This reads where it stands.
   */
  async verifyDomain(ctx, name) {
    const there = await find(ctx, name);
    if (!there) throw notThere(service, name);
    return shape(
      await api(ctx)(
        "GET",
        `/api/domains/${encodeURIComponent(String(there.id))}`,
      ),
    );
  },
  /**
   * https://docs.mailtrap.io/developers/email-sending/webhooks/list-webhooks
   * https://docs.mailtrap.io/developers/email-sending/webhooks/create-a-webhook
   */
  async addWebhook(ctx, url) {
    const call = api(ctx);
    const stream = bulk(ctx) ? "bulk" : "transactional";
    const { data } = asRecord(await call("GET", "/api/webhooks"));
    const there = list(data).find(
      (hook) =>
        sameUrl(hook.url, url) &&
        (!hook.sending_stream || hook.sending_stream === stream),
    );
    if (there)
      return {
        // Mailtrap only gives the secret when it makes the webhook.
        ...(ctx.secrets.webhookSecret
          ? {}
          : {
              problem:
                "Copy this webhook's signing secret from Mailtrap into the webhook secret, so that nobody else can send events here.",
            }),
        ...existing(service, {
          enabled: there.active !== false,
          events: there.event_types,
          wanted: EVENTS,
        }),
      };
    const made = asRecord(
      asRecord(
        await call("POST", "/api/webhooks", {
          webhook: {
            url,
            webhook_type: "email_sending",
            active: true,
            payload_format: "json",
            sending_stream: stream,
            event_types: EVENTS,
          },
        }),
      ).data,
    );
    return { existing: false, secret: asString(made.signing_secret) };
  },
};
