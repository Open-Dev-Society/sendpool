import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { requireKey } from "../adapters/shared.ts";
import { basicAuth } from "../http.ts";
import { asRecord, asString } from "../webhook.ts";
import {
  type Service,
  type ServiceSetup,
  type SetupDomain,
  caller,
  list,
  notThere,
  present,
  record,
  saidNo,
  sameUrl,
  sharedSecret,
} from "./shared.ts";

const service: Service = {
  name: "Mailjet",
  needs: "Mailjet doesn't let this API key do that. Use the main API key.",
  base: () => "https://api.mailjet.com",
  headers: (ctx) => ({
    authorization: basicAuth(requireKey(ctx), ctx.secrets.apiSecret ?? ""),
  }),
  wrongKey: (status) => status === 401,
};

const EVENTS = ["open", "click", "bounce", "spam", "blocked", "unsub", "sent"];

/** One Mailjet resource: https://dev.mailjet.com/openapi/openapi-mailjet */
const rows = async (
  ctx: ProviderCallContext,
  path: string,
  body?: Record<string, unknown>,
) =>
  list(
    asRecord(
      await caller(ctx, service)(
        body ? "POST" : "GET",
        `/v3/REST/${path}`,
        body,
      ),
    ).Data,
  );

type Row = Record<string, unknown>;

/** A domain is the sender "*@example.com" and, for its DNS records, a row of its own. */
function shape(name: string, sender?: Row, dns?: Row): SetupDomain {
  const owned = sender?.Status === "Active";
  return {
    name,
    verified: owned,
    records: present([
      record(name, {
        type: "TXT",
        name: dns?.OwnerShipTokenRecordName,
        value: dns?.OwnerShipToken,
        ok: owned,
      }),
      record(name, {
        type: "TXT",
        name: dns?.DKIMRecordName,
        value: dns?.DKIMRecordValue,
        ok: dns?.DKIMStatus === "OK",
      }),
      record(name, {
        type: "TXT",
        name: name,
        value: dns?.SPFRecordValue,
        ok: dns?.SPFStatus === "OK",
      }),
    ]),
  };
}

const senders = (ctx: ProviderCallContext) => rows(ctx, "sender?Limit=1000");
const named = (list: Row[], email: string) =>
  list.find(
    (item) =>
      asString(item.Email)?.toLowerCase() === email &&
      item.Status !== "Deleted",
  );
const dnsOf = async (ctx: ProviderCallContext, name: string) =>
  (await rows(ctx, "dns?Limit=1000")).find(({ Domain }) => Domain === name);

export const mailjet: ServiceSetup = {
  async domains(ctx) {
    const found = await senders(ctx);
    const dns = await rows(ctx, "dns?Limit=1000");
    return found.flatMap((sender) => {
      const name = /^\*@(.+)$/.exec(asString(sender.Email) ?? "")?.[1];
      return name && sender.Status !== "Deleted"
        ? shape(
            name,
            sender,
            dns.find(({ Domain }) => Domain === name),
          )
        : [];
    });
  },
  async addDomain(ctx, name) {
    const email = `*@${name}`;
    const sender =
      named(await senders(ctx), email) ??
      (await rows(ctx, "sender", { Email: email, Name: name }))[0];
    return shape(name, sender, await dnsOf(ctx, name));
  },
  /** https://dev.mailjet.com/docs/email-api/senders-domains/sender-validation */
  async verifyDomain(ctx, name) {
    const email = `*@${name}`;
    const sender = named(await senders(ctx), email);
    if (!sender) throw notThere(service, name);
    const dns = await dnsOf(ctx, name);
    if (sender.Status !== "Active")
      await rows(ctx, `sender/${sender.ID}/validate`, {}).catch(saidNo);
    if (dns) await rows(ctx, `dns/${dns.ID}/check`, {}).catch(saidNo);
    return shape(
      name,
      named(await senders(ctx), email),
      await dnsOf(ctx, name),
    );
  },
  async senders(ctx) {
    return (await senders(ctx))
      .filter(({ Status }) => Status === "Active")
      .flatMap(({ Email }) => asString(Email) ?? [])
      .filter((email) => !email.startsWith("*"));
  },
  /** Adding an address makes Mailjet email it a link, which asks for the Mailjet login. */
  async addSender(ctx, email) {
    const there = named(await senders(ctx), email);
    if (!there) await rows(ctx, "sender", { Email: email, Name: email });
    return { email, verified: there?.Status === "Active", confirm: "link" };
  },
  /**
   * https://dev.mailjet.com/docs/email-api/webhooks/webhooks-overview : one row per event, one
   * main address each, and the login goes into the URL.
   */
  async addWebhook(ctx, url) {
    const main = (await rows(ctx, "eventcallbackurl?Limit=1000")).filter(
      ({ IsBackup }) => IsBackup !== true,
    );
    const ours = main.filter(({ Url }) => sameUrl(Url, url));
    const taken = main.filter((row) => !ours.includes(row));
    const free = EVENTS.filter(
      (event) => !main.some(({ EventType }) => EventType === event),
    );
    // Events added now must carry the same secret as the ones that are there.
    let known: string | undefined;
    for (const { Url } of ours)
      known ||= decodeURIComponent(new URL(String(Url)).password);
    const secret =
      known ||
      (ours.length ? ctx.secrets.webhookSecret : sharedSecret(ctx)) ||
      undefined;
    const target = new URL(url);
    if (secret) {
      target.username = "sendpool";
      target.password = secret;
    }
    for (const EventType of free)
      await rows(ctx, "eventcallbackurl", {
        EventType,
        IsBackup: false,
        Status: "alive",
        Url: target.toString(),
      });
    const busy = EVENTS.filter((event) =>
      taken.some(({ EventType }) => EventType === event),
    );
    const dead = ours.some(({ Status }) => Status === "dead");
    return {
      existing: free.length === 0,
      ...(secret && (free.length || known) ? { secret } : {}),
      ...(busy.length
        ? {
            problem: `Mailjet already sends these events to another address: ${busy.join(", ")}. Change that in Mailjet if Sendpool should get them.`,
          }
        : dead
          ? {
              problem:
                "Mailjet turned this webhook off, because Sendpool didn't answer it. Turn it on there.",
            }
          : {}),
    };
  },
};
