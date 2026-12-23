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
  name: "Elastic Email",
  needs:
    "Elastic Email doesn't let this key do that. Use a key with full access to do this here.",
  base: () => "https://api.elasticemail.com",
  headers: (ctx) => ({ "x-elasticemail-apikey": requireKey(ctx) }),
  wrongKey: (_, message) => /api ?key expired/i.test(message),
  limitedKey: (status, message) =>
    status === 401 || status === 403 || /access denied/i.test(message),
};

const EVENTS = [
  "NotificationForSent",
  "NotificationForOpened",
  "NotificationForClicked",
  "NotificationForUnsubscribed",
  "NotificationForAbuseReport",
  "NotificationForError",
];

/**
 * https://docs.elasticemail.com/knowledge-base/domains/verify-your-domain : the API gives the
 * DKIM key of the domain. The other two are the same for everyone, and come from that page.
 */
function shape(value: unknown): SetupDomain {
  const domain = asRecord(value);
  const name = asString(domain.Domain) ?? "";
  const dkim = asRecord(domain.DKIMRecord);
  return {
    name,
    verified: domain.Spf === true && domain.Dkim === true,
    records: present([
      record(name, {
        type: "TXT",
        name: "@",
        value: "v=spf1 a mx include:_spf.elasticemail.com ~all",
        ok: domain.Spf === true,
      }),
      record(name, {
        type: "TXT",
        name: dkim.HostName || "api._domainkey",
        value: dkim.RecordValue,
        ok: domain.Dkim === true,
      }),
      record(name, {
        type: "CNAME",
        name: `tracking.${name}`,
        value: "api.elasticemail.com",
        ok: domain.IsRewriteDomainValid === true,
      }),
    ]),
  };
}

const path = (name: string) => `/v4/domains/${encodeURIComponent(name)}`;

/** https://api.elasticemail.com/public/v4/swagger : domains and webhook. */
const find = async (ctx: ProviderCallContext, name: string) =>
  list(await caller(ctx, service)("GET", "/v4/domains")).find(
    ({ Domain }) => asString(Domain)?.toLowerCase() === name,
  );

export const elasticemail: ServiceSetup = {
  async domains(ctx) {
    return list(await caller(ctx, service)("GET", "/v4/domains"))
      .filter(({ IsMarkedForDeletion }) => IsMarkedForDeletion !== true)
      .map(shape);
  },
  async addDomain(ctx, name) {
    return shape(
      (await find(ctx, name)) ??
        (await caller(ctx, service)("POST", "/v4/domains", { Domain: name })),
    );
  },
  async verifyDomain(ctx, name) {
    const there = await find(ctx, name);
    if (!there) throw notThere(service, name);
    // The body is how links are tracked, so it sends back what is set.
    const { Type } = there;
    await caller(ctx, service)(
      "PUT",
      `${path(name)}/verification`,
      Type ?? "Http",
    ).catch(saidNo);
    return shape((await find(ctx, name)) ?? there);
  },
  /**
   * https://docs.elasticemail.com/docs/webhooks : signing and POST need a PRO plan, which the
   * key doesn't show, so this uses what every plan has: a GET, with the secret in the address.
   */
  async addWebhook(ctx, url) {
    const call = caller(ctx, service);
    const address = (value: unknown) => String(value).split("?")[0];
    const there = list(await call("GET", "/v4/webhook?limit=100")).find(
      (hook) => sameUrl(address(hook.URL), url),
    );
    if (there)
      return existing(service, {
        secret:
          new URL(String(there.URL)).searchParams.get("token") ?? undefined,
        enabled: there.IsEnabled !== false,
        events: EVENTS.filter((event) => there[event] === true),
        wanted: EVENTS,
      });
    const secret = sharedSecret(ctx);
    const target = new URL(url);
    target.searchParams.set("token", secret);
    await call("POST", "/v4/webhook", {
      Name: "Sendpool",
      URL: target.toString(),
      NotifyOncePerEmail: false,
      ...Object.fromEntries(EVENTS.map((event) => [event, true])),
      DeliveryMethod: "Get",
    });
    return { existing: false, secret };
  },
};
