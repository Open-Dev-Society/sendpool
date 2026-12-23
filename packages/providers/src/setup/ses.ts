import {
  type ProviderCallContext,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";
import { signSesRequest } from "../adapters/ses.ts";
import { endpoint, requestJson } from "../http.ts";
import { asRecord, asString } from "../webhook.ts";
import {
  type Service,
  type ServiceSetup,
  type SetupDomain,
  SetupError,
  explain,
  list,
  notThere,
  present,
  record,
} from "./shared.ts";

const service: Service = {
  name: "Amazon SES",
  needs:
    "This AWS user may not do that. Allow it ses:ListEmailIdentities, ses:GetEmailIdentity and ses:CreateEmailIdentity.",
  base: (ctx) =>
    `https://email.${ctx.config.region || "us-east-1"}.amazonaws.com`,
  headers: () => ({}),
  // https://docs.aws.amazon.com/ses/latest/APIReference-V2/CommonErrors.html
  wrongKey: (_, message) =>
    /security token included in the request is (invalid|expired)|signature we calculated does not match/i.test(
      message,
    ),
};

/** Like caller() in shared.ts, with each request signed. */
async function call(
  ctx: ProviderCallContext,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const url = new URL(endpoint(ctx.config.baseUrl, service.base(ctx), path));
  try {
    const { json } = await requestJson({
      providerId: ctx.providerId,
      url: url.toString(),
      method,
      headers: await signSesRequest({
        method,
        url,
        body: rawBody,
        accessKeyId: ctx.secrets.apiKey,
        secretAccessKey: ctx.secrets.apiSecret ?? "",
        region: ctx.config.region || "us-east-1",
        now: ctx.now ?? new Date(),
      }),
      ...(body === undefined ? {} : { rawBody }),
      fetch: ctx.fetch,
      timeoutMs: ctx.timeoutMs,
    });
    return asRecord(json);
  } catch (error) {
    throw error instanceof ProviderSendError
      ? explain(error, ctx, service)
      : error;
  }
}

/** https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_ListEmailIdentities.html */
async function all(ctx: ProviderCallContext) {
  const found: Record<string, unknown>[] = [];
  let NextToken: string | undefined;
  do {
    const page = await call(ctx, "POST", "/v2/email/list-identities", {
      PageSize: 1000,
      ...(NextToken ? { NextToken } : {}),
    });
    found.push(...list(page.EmailIdentities));
    NextToken = asString(page.NextToken);
  } while (NextToken);
  return found;
}

const find = async (ctx: ProviderCallContext, name: string) =>
  (await all(ctx)).find(
    ({ IdentityName }) => asString(IdentityName)?.toLowerCase() === name,
  );

/**
 * Easy DKIM: three CNAMEs, made from the tokens.
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_DkimAttributes.html
 */
function shape(name: string, identity: Record<string, unknown>): SetupDomain {
  const { Tokens, Status, SigningHostedZone } = asRecord(
    identity.DkimAttributes,
  );
  return {
    name,
    verified: identity.VerifiedForSendingStatus === true,
    records: present(
      (Array.isArray(Tokens) ? Tokens : []).map((token) =>
        record(name, {
          type: "CNAME",
          name: `${token}._domainkey`,
          value: `${token}.${asString(SigningHostedZone) ?? "dkim.amazonses.com"}`,
          ok: Status === "SUCCESS",
        }),
      ),
    ),
  };
}

/** https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_GetEmailIdentity.html */
const get = async (ctx: ProviderCallContext, name: string) =>
  shape(
    name,
    await call(ctx, "GET", `/v2/email/identities/${encodeURIComponent(name)}`),
  );

/** https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_CreateEmailIdentity.html */
const create = (ctx: ProviderCallContext, EmailIdentity: string) =>
  call(ctx, "POST", "/v2/email/identities", { EmailIdentity });

/**
 * No addWebhook: SES only reports through Amazon SNS, which takes a topic, a subscription and
 * either a configuration set or a setting per identity, with rights on a second AWS service.
 */
export const ses: ServiceSetup = {
  async domains(ctx) {
    const found: SetupDomain[] = [];
    for (const item of await all(ctx)) {
      const name = asString(item.IdentityName);
      if (!name || item.IdentityType === "EMAIL_ADDRESS" || name.includes("@"))
        continue;
      found.push(
        item.VerificationStatus === "SUCCESS" && item.SendingEnabled === true
          ? { name, verified: true, records: [] }
          : await get(ctx, name),
      );
    }
    return found;
  },
  async addDomain(ctx, name) {
    return (await find(ctx, name))
      ? get(ctx, name)
      : shape(name, await create(ctx, name));
  },
  /** SES looks at DNS by itself and has no call for it, so this reads where it stands. */
  async verifyDomain(ctx, name) {
    try {
      return await get(ctx, name);
    } catch (error) {
      if (error instanceof SetupError && error.reason === "not_found")
        throw notThere(service, name);
      throw error;
    }
  },
  async senders(ctx) {
    return (await all(ctx))
      .filter(
        (item) =>
          item.VerificationStatus === "SUCCESS" && item.SendingEnabled === true,
      )
      .flatMap(({ IdentityName }) => asString(IdentityName) ?? [])
      .filter((name) => name.includes("@"));
  },
  /** AWS emails the address a link. */
  async addSender(ctx, email) {
    const there = await find(ctx, email);
    if (!there) await create(ctx, email);
    return {
      email,
      verified: there?.VerificationStatus === "SUCCESS",
      confirm: "link",
    };
  },
};
