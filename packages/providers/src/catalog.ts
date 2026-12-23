import { type SmtpService, smtpServices } from "./smtp-services.ts";

export type CatalogField = {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
};

export type CatalogEntry = {
  id: string;
  name: string;
  summary: string;
  docsUrl: string;
  /**
   * Where a signed-in user creates the key, as linked from the service's own docs. The
   * dashboard's home page when the docs only describe the clicks from there.
   */
  keyUrl?: string;
  /** What to open from keyUrl, in the service's own menu names. Absent when keyUrl is the exact page. */
  keyPath?: string;
  /** What every new key starts with, only if the service's own docs show it. No two entries may clash. */
  keyPrefix?: string;
  secretFields: CatalogField[];
  configFields: CatalogField[];
  /** Only set when an official page, last read 22 December 2026, restricts extra accounts or bypassing limits. */
  tosNote?: string;
  /** Official free-plan ceilings as of each entry's `asOf` date. The connect form offers them as the "Free plan" choice. */
  preset?: {
    daily?: number;
    monthly?: number;
    asOf: string;
    source: string;
    note: string;
    /** A trial or a sandbox: real limits, but not a free plan. */
    trial?: boolean;
  };
  /** Named services this entry can connect to. Only on `smtp`: `config.service` holds the id. */
  services?: SmtpService[];
};

const webhook: CatalogField = {
  key: "webhookSecret",
  label: "Webhook secret",
  hint: "Optional. The secret the service signs its webhooks with. Resend: the whsec signing secret. SendGrid: the verification key. Mailgun: the HTTP webhook signing key. MailerSend, Mailtrap, Elastic Email: the signing secret. Mandrill: the webhook key. ZeptoMail: the authentication key. Other services: a shared secret, as the password in the webhook's URL or as Authorization: Bearer.",
};

const apiKey = (placeholder: string, hint?: string): CatalogField => ({
  key: "apiKey",
  label: "API key",
  placeholder,
  hint,
  required: true,
});

const AS_OF = "2026-12-22";

export const catalog: CatalogEntry[] = [
  {
    id: "resend",
    name: "Resend",
    summary: "Transactional email. The Sendpool send API matches this shape.",
    docsUrl: "https://resend.com/docs/api-reference/emails/send-email",
    // https://resend.com/docs/api-reference/errors
    keyUrl: "https://resend.com/api-keys",
    keyPrefix: "re_",
    secretFields: [apiKey("re_..."), webhook],
    configFields: [],
    tosNote:
      "Resend forbids creating or using multiple accounts to circumvent quotas.",
    preset: {
      daily: 100,
      monthly: 3000,
      asOf: AS_OF,
      source:
        "https://resend.com/docs/knowledge-base/account-quotas-and-limits",
      note: "Free transactional plan. Received emails share both quotas. The daily window resets at 00:00 UTC.",
    },
  },
  {
    id: "ses",
    name: "Amazon SES",
    summary: "SES API v2 SendEmail, signed with AWS Signature Version 4.",
    docsUrl:
      "https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html",
    // https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_identifiers.html
    keyUrl: "https://console.aws.amazon.com/iam/",
    keyPath: "Open Users, pick a user, then Security credentials.",
    keyPrefix: "AKIA",
    secretFields: [
      {
        key: "apiKey",
        label: "Access key ID",
        placeholder: "AKIA...",
        required: true,
      },
      { key: "apiSecret", label: "Secret access key", required: true },
      webhook,
    ],
    configFields: [
      {
        key: "region",
        label: "Region",
        placeholder: "us-east-1",
        required: true,
        hint: "Sandbox accounts can send 200 messages per rolling 24 hours, and only to verified identities.",
      },
      {
        key: "configurationSet",
        label: "Configuration set",
        hint: "Optional. Used for SES event destinations.",
      },
    ],
    preset: {
      daily: 200,
      asOf: AS_OF,
      source:
        "https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html",
      trial: true,
      note: "Sandbox ceiling only. Production quotas are account-specific. There is no reliable SES-specific monthly free quota on the current pricing page.",
    },
  },
  {
    id: "postmark",
    name: "Postmark",
    summary: "Server API token. Message stream defaults to outbound.",
    docsUrl: "https://postmarkapp.com/developer/api/email-api",
    // https://postmarkapp.com/support/article/1008-what-are-the-account-and-server-api-tokens
    keyUrl: "https://account.postmarkapp.com",
    keyPath: "Open your server, then API Tokens.",
    secretFields: [apiKey("server token"), webhook],
    configFields: [
      {
        key: "messageStream",
        label: "Message stream",
        placeholder: "outbound",
      },
    ],
    preset: {
      monthly: 100,
      asOf: AS_OF,
      source: "https://postmarkapp.com/pricing",
      note: "Free Developer plan. The pricing page lists the daily email limit as unlimited.",
    },
  },
  {
    id: "mailgun",
    name: "Mailgun",
    summary: "Messages API. Use the EU region if the domain lives in the EU.",
    docsUrl:
      "https://documentation.mailgun.com/docs/mailgun/api-reference/openapi-final/tag/Messages/",
    // https://github.com/mailgun/mailgun-mcp-server
    keyUrl: "https://app.mailgun.com/settings/api_security",
    secretFields: [apiKey("key-..."), webhook],
    configFields: [
      {
        key: "domain",
        label: "Sending domain",
        placeholder: "mg.example.com",
        required: true,
      },
      {
        key: "region",
        label: "Region",
        options: [
          { value: "us", label: "United States" },
          { value: "eu", label: "European Union" },
        ],
      },
    ],
    tosNote:
      "Mailgun's acceptable use policy allows one free account per company, per email platform, without written consent.",
    preset: {
      daily: 100,
      monthly: 3000,
      asOf: AS_OF,
      source: "https://www.mailgun.com/pricing/",
      note: "Free plan.",
    },
  },
  {
    id: "sendgrid",
    name: "Twilio SendGrid",
    summary:
      "Mail Send v3. The free plan is a 60-day trial, not a permanent allowance.",
    docsUrl:
      "https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send",
    // https://www.twilio.com/docs/verify/email
    keyUrl: "https://app.sendgrid.com/settings/api_keys",
    keyPrefix: "SG.",
    secretFields: [apiKey("SG...."), webhook],
    configFields: [],
    tosNote:
      "Twilio's acceptable use policy forbids bypassing service limitations. SendGrid retired its permanent free plan on 27 May 2025.",
    preset: {
      daily: 100,
      asOf: AS_OF,
      source: "https://www.twilio.com/en-us/products/email-api/pricing",
      trial: true,
      note: "60-day trial only. Do not treat this as an ongoing monthly ceiling.",
    },
  },
  {
    id: "brevo",
    name: "Brevo",
    summary: "Transactional SMTP API.",
    docsUrl: "https://developers.brevo.com/reference/sendtransacemail",
    // https://developers.brevo.com/docs/v0-integration
    keyUrl: "https://app.brevo.com/settings/keys/api",
    keyPrefix: "xkeysib-",
    secretFields: [apiKey("xkeysib-..."), webhook],
    configFields: [],
    preset: {
      daily: 300,
      asOf: AS_OF,
      source: "https://www.brevo.com/pricing/",
      note: "Free plan, once Brevo approves the account for sending. No separate monthly cap was stated. Unused daily sends do not roll over, as read on 16 November 2026; that help page could not be re-read.",
    },
  },
  {
    id: "mailersend",
    name: "MailerSend",
    summary:
      "Email API. A successful send returns 202 and an x-message-id header.",
    docsUrl: "https://developers.mailersend.com/api/v1/email",
    // https://www.mailersend.com/help/managing-api-tokens and https://developers.mailersend.com/tools/cli
    keyUrl: "https://app.mailersend.com/domains",
    keyPath: "Open Developer Tools, then API tokens.",
    keyPrefix: "mlsn.",
    secretFields: [apiKey("mlsn...."), webhook],
    configFields: [],
    tosNote:
      "MailerSend's terms forbid creating multiple accounts unless MailerSend allows it.",
    preset: {
      daily: 100,
      monthly: 500,
      asOf: AS_OF,
      source: "https://www.mailersend.com/help/plans-features-and-limits",
      note: "Free plan, once MailerSend approves the account. The monthly figure is per 30-day period.",
    },
  },
  {
    id: "smtp2go",
    name: "SMTP2GO",
    summary: "Email API v3.",
    docsUrl: "https://developers.smtp2go.com/reference/send-standard-email",
    // https://developers.smtp2go.com/docs/getting-started
    keyUrl: "https://app.smtp2go.com/",
    keyPath: "Open Sending, then API Keys.",
    keyPrefix: "api-",
    secretFields: [apiKey("api-..."), webhook],
    configFields: [],
    tosNote:
      "SMTP2GO says businesses must not create more than 10 free-plan accounts.",
    preset: {
      daily: 200,
      monthly: 1000,
      asOf: AS_OF,
      source: "https://developers.smtp2go.com/docs/rate-limiting",
      note: "Free plan. Until a sender domain is verified there is also a 25 email per hour cap, which Sendpool does not track separately.",
    },
  },
  {
    id: "mailjet",
    name: "Mailjet",
    summary: "Send API v3.1. Needs both the public key and the secret key.",
    docsUrl: "https://dev.mailjet.com/email/guides/send-api-v31/",
    keyUrl: "https://app.mailjet.com/account/apikeys",
    secretFields: [
      { key: "apiKey", label: "API key", required: true },
      { key: "apiSecret", label: "Secret key", required: true },
      webhook,
    ],
    configFields: [],
    tosNote:
      "Mailjet uses the Sinch acceptable use policy: one free account per platform without written consent.",
    preset: {
      daily: 200,
      monthly: 6000,
      asOf: AS_OF,
      source: "https://www.mailjet.com/pricing/",
      note: "Free plan.",
    },
  },
  {
    id: "mailtrap",
    name: "Mailtrap",
    summary:
      "Email Sending transactional stream. Point base URL at the bulk host for the bulk stream.",
    docsUrl:
      "https://docs.mailtrap.io/developers/email-sending/transactional/send-transactional-email",
    keyUrl: "https://mailtrap.io/api-tokens",
    secretFields: [apiKey("token"), webhook],
    configFields: [
      {
        key: "baseUrl",
        label: "API base URL",
        placeholder: "https://send.api.mailtrap.io",
        hint: "Leave blank for the transactional stream. Use https://bulk.api.mailtrap.io for the bulk stream.",
      },
    ],
    preset: {
      daily: 150,
      monthly: 4000,
      asOf: AS_OF,
      source: "https://docs.mailtrap.io/account-and-organization/billing/plans",
      note: "Email Sending free plan. Inbound shares the monthly quota on Mailtrap's side.",
    },
  },
  {
    id: "elasticemail",
    name: "Elastic Email",
    summary: "REST API v4 transactional endpoint.",
    docsUrl: "https://elasticemail.com/developers/api-documentation/rest-api",
    // https://docs.elasticemail.com/docs/create-api-key
    keyUrl: "https://app.elasticemail.com/marketing/settings/new/manage-api",
    secretFields: [apiKey("..."), webhook],
    configFields: [],
    tosNote:
      "Elastic Email allows only one account to receive free email credits.",
    preset: {
      daily: 100,
      monthly: 3000,
      asOf: AS_OF,
      source: "https://elasticemail.com/email-api-pricing",
      note: "Free plan. Each attachment counts as one more email toward the daily 100 on Elastic Email's side.",
    },
  },
  {
    id: "plunk",
    name: "Plunk",
    summary:
      "Hosted Plunk public API. cc and bcc are refused so they are not silently merged into To.",
    docsUrl: "https://docs.useplunk.com/api-reference/public-api/sendEmail",
    // https://docs.useplunk.com/api-keys . New keys start sk_plunk_, older ones just sk_.
    keyUrl: "https://next-app.useplunk.com",
    keyPath: "Open Settings, then General, then API keys.",
    keyPrefix: "sk_",
    secretFields: [apiKey("sk_..."), webhook],
    configFields: [],
    preset: {
      monthly: 1000,
      asOf: AS_OF,
      source: "https://docs.useplunk.com/billing",
      note: "Hosted free plan. Sends and inbound share the allowance. No daily cap was found on the official pages.",
    },
  },
  {
    id: "mandrill",
    name: "Mailchimp Transactional (Mandrill)",
    summary: "Messages API. Each recipient gets its own message id.",
    docsUrl: "https://mailchimp.com/developer/transactional/api/messages/send/",
    // NOTE: the "md-" in the placeholder is not on any official page that was read, so there is no keyPrefix.
    keyUrl: "https://mandrillapp.com/settings",
    secretFields: [apiKey("md-..."), webhook],
    configFields: [
      {
        key: "webhookUrl",
        label: "Webhook URL",
        placeholder: "https://sendpool.example.com/hooks/providers/mandrill",
        hint: "Needed with a webhook secret: Mandrill signs the URL exactly as you typed it there.",
      },
    ],
  },
  {
    id: "sparkpost",
    name: "SparkPost",
    summary: "Transmissions API. Pick the region the account was opened in.",
    docsUrl: "https://developers.sparkpost.com/api/transmissions/",
    // https://developers.sparkpost.com/api/ . EU accounts: app.eu.sparkpost.com
    keyUrl: "https://app.sparkpost.com/account/api-keys",
    secretFields: [apiKey("API key"), webhook],
    configFields: [
      {
        key: "region",
        label: "Region",
        options: [
          { value: "us", label: "United States" },
          { value: "eu", label: "European Union" },
        ],
      },
    ],
  },
  {
    id: "zeptomail",
    name: "Zoho ZeptoMail",
    summary:
      "Email API, now documented as Zoho CPaaS. Accounts outside the US data centre can use SMTP instead.",
    docsUrl: "https://www.zoho.com/cpaas/help/api/email-sending.html",
    // https://www.zoho.com/cpaas/help/api/api-authentication.html
    keyUrl: "https://cpaas.zoho.com/",
    keyPath: "Open your Agent, then SMTP/API.",
    secretFields: [apiKey("Zoho-enczapikey ..."), webhook],
    configFields: [
      {
        key: "baseUrl",
        label: "API base URL",
        placeholder: "https://cpaas.zoho.com",
        hint: "Leave blank for the US data centre.",
      },
    ],
  },
  {
    id: "smtp",
    name: "SMTP",
    summary:
      "Any service with an SMTP login. Pick it by name, or enter your own host. No delivery events: bounces go to the From mailbox.",
    docsUrl:
      "https://github.com/Open-Dev-Society/sendpool/blob/main/docs/connect.md#any-smtp-service",
    secretFields: [
      {
        key: "apiKey",
        label: "Username",
        required: true,
        hint: "Often the full email address. Some services use a fixed word or an API key.",
      },
      {
        key: "apiSecret",
        label: "Password",
        required: true,
        hint: "Mailbox providers usually want an app password, not your own.",
      },
    ],
    configFields: [
      {
        key: "service",
        label: "Service",
        options: [
          { value: "", label: "Other (enter a host)" },
          ...smtpServices.map(({ id, name }) => ({ value: id, label: name })),
        ],
      },
      {
        key: "host",
        label: "Host",
        placeholder: "smtp.example.com",
        hint: "Leave blank to use the named service's host.",
      },
      {
        key: "port",
        label: "Port",
        placeholder: "587",
        hint: "Leave blank for the service's port, or 587. Cloudflare Workers cannot connect to port 25.",
      },
      {
        key: "security",
        label: "Security",
        options: [
          { value: "", label: "Automatic" },
          { value: "starttls", label: "STARTTLS (usually 587)" },
          { value: "tls", label: "TLS from the start (usually 465)" },
        ],
        hint: "Always encrypted. Sendpool never logs in over plaintext.",
      },
    ],
    services: smtpServices,
  },
  {
    id: "mock",
    name: "Mock",
    summary:
      "Local sandbox. Accepts mail without a network call, or fails on purpose so you can watch failover.",
    docsUrl: "https://github.com/Open-Dev-Society",
    secretFields: [],
    configFields: [
      {
        key: "failMode",
        label: "Failure mode",
        options: [
          { value: "never", label: "Accept every message" },
          { value: "always-429", label: "Always rate limit (429)" },
          { value: "always-500", label: "Always fail (500)" },
          { value: "timeout", label: "Always time out" },
        ],
      },
    ],
  },
];

export function catalogEntry(id: string): CatalogEntry | undefined {
  return catalog.find((entry) => entry.id === id);
}
