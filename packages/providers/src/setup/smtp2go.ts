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
  sharedSecret,
} from "./shared.ts";

const service: Service = {
  name: "SMTP2GO",
  needs:
    "SMTP2GO doesn't let this key do that. In SMTP2GO, allow the key to use sender domains and webhooks.",
  base: () => "https://api.smtp2go.com",
  headers: (ctx) => ({ "x-smtp2go-api-key": requireKey(ctx) }),
  // Both answer 400.
  wrongKey: (status, message) =>
    status === 401 || /'api_key'( parameter)? was not found/i.test(message),
  limitedKey: (_, message) =>
    /do not have permission to access this api endpoint/i.test(message),
};

const EVENTS = [
  "delivered",
  "unsubscribe",
  "spam",
  "bounce",
  "reject",
  "click",
  "open",
];

const data = async (ctx: ProviderCallContext, path: string, body = {}) =>
  asRecord(await caller(ctx, service)("POST", `/v3${path}`, body)).data;

/** Every domain call answers with the same list. */
function shapes(value: unknown): SetupDomain[] {
  return list(asRecord(value).domains).map((item) => {
    const domain = asRecord(item.domain);
    const name = asString(domain.fulldomain) ?? "";
    const cname = (selector: string, target: unknown, ok: unknown) =>
      record(name, {
        type: "CNAME",
        name: selector,
        value: target,
        ok: ok === true,
      });
    return {
      name,
      verified: domain.dkim_verified === true && domain.rpath_verified === true,
      records: present([
        domain.dkim_selector
          ? cname(
              `${domain.dkim_selector}._domainkey`,
              domain.dkim_value,
              domain.dkim_verified,
            )
          : undefined,
        domain.rpath_selector
          ? cname(
              String(domain.rpath_selector),
              domain.rpath_value,
              domain.rpath_verified,
            )
          : undefined,
        ...list(item.trackers).map((tracker) =>
          cname(
            asString(tracker.fulldomain) ?? "",
            tracker.cname_value,
            tracker.cname_verified,
          ),
        ),
      ]),
    };
  });
}

/** https://developers.smtp2go.com/reference/view-sender-domains */
const find = async (ctx: ProviderCallContext, name: string) =>
  shapes(await data(ctx, "/domain/view")).find(
    (domain) => domain.name === name,
  );

export const smtp2go: ServiceSetup = {
  async domains(ctx) {
    return shapes(await data(ctx, "/domain/view"));
  },
  /** https://developers.smtp2go.com/reference/add-sender-domain */
  async addDomain(ctx, name) {
    const there = await find(ctx, name);
    if (there) return there;
    const made = shapes(await data(ctx, "/domain/add", { domain: name }));
    const added =
      made.find((domain) => domain.name === name) ?? (await find(ctx, name));
    if (!added) throw notThere(service, name);
    return added;
  },
  /** https://developers.smtp2go.com/reference/verify-a-sender-domain */
  async verifyDomain(ctx, name) {
    if (!(await find(ctx, name))) throw notThere(service, name);
    const checked = shapes(await data(ctx, "/domain/verify", { domain: name }));
    const domain =
      checked.find((domain) => domain.name === name) ?? (await find(ctx, name));
    if (!domain) throw notThere(service, name);
    return domain;
  },
  /**
   * https://developers.smtp2go.com/reference/view-webhook : the docs show one, not in a list.
   * https://developers.smtp2go.com/reference/add-webhook
   */
  async addWebhook(ctx, url) {
    const seen = await data(ctx, "/webhook/view");
    const hooks = Array.isArray(seen)
      ? list(seen)
      : list(asRecord(seen).webhooks).concat(asRecord(seen));
    const there = hooks.find((hook) => sameUrl(hook.url, url));
    if (there)
      return existing(service, { events: there.events, wanted: EVENTS });
    const secret = sharedSecret(ctx);
    await data(ctx, "/webhook/add", {
      url,
      events: EVENTS,
      output_format: "json",
      auth_header_type: "bearer",
      auth_header_value: secret,
    });
    return { existing: false, secret };
  },
};
