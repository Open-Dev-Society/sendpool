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
  secretFields: CatalogField[];
  configFields: CatalogField[];
  /** Only set when the 16 Nov 2026 provider notes found an explicit extra-account restriction. */
  tosNote?: string;
  /** Official free-plan ceilings as of 16 November 2026. A button in the dashboard can copy them in. They are not applied automatically. */
  preset?: {
    daily?: number;
    monthly?: number;
    asOf: string;
    source: string;
    note: string;
  };
};

const webhook: CatalogField = {
  key: "webhookSecret",
  label: "Webhook secret",
  hint: "Optional. Resend: the whsec signing secret. Mailgun: the HTTP webhook signing key. Other providers: a shared secret Sendpool requires on X-Sendpool-Webhook-Secret, Authorization: Bearer, or HTTP basic auth.",
};

const apiKey = (placeholder: string, hint?: string): CatalogField => ({
  key: "apiKey",
  label: "API key",
  placeholder,
  hint,
  required: true,
});

const AS_OF = "2026-11-16";

export const catalog: CatalogEntry[] = [
  {
    id: "resend",
    name: "Resend",
    summary: "Transactional email. The Sendpool send API matches this shape.",
    docsUrl: "https://resend.com/docs/api-reference/emails/send-email",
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
      note: "Free transactional plan. The daily window resets at 00:00 UTC.",
    },
  },
  {
    id: "ses",
    name: "Amazon SES",
    summary: "SES API v2 SendEmail, signed with AWS Signature Version 4.",
    docsUrl:
      "https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html",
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
      note: "Sandbox ceiling only. Production quotas are account-specific. There is no reliable SES-specific monthly free quota on the current pricing page.",
    },
  },
  {
    id: "postmark",
    name: "Postmark",
    summary: "Server API token. Message stream defaults to outbound.",
    docsUrl: "https://postmarkapp.com/developer/api/email-api",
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
      note: "Free Developer plan. No daily cap was stated on the pricing page.",
    },
  },
  {
    id: "mailgun",
    name: "Mailgun",
    summary: "Messages API. Use the EU region if the domain lives in the EU.",
    docsUrl:
      "https://documentation.mailgun.com/docs/mailgun/api-reference/openapi-final/tag/Messages/",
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
      asOf: AS_OF,
      source:
        "https://help.mailgun.com/hc/en-us/articles/203068914-What-does-the-Free-plan-offer",
      note: "Free plan. No separate monthly cap was stated.",
    },
  },
  {
    id: "sendgrid",
    name: "Twilio SendGrid",
    summary:
      "Mail Send v3. The free plan is a 60-day trial, not a permanent allowance.",
    docsUrl:
      "https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send",
    secretFields: [apiKey("SG...."), webhook],
    configFields: [],
    tosNote:
      "Twilio's acceptable use policy forbids bypassing service limitations. SendGrid retired its permanent free plan on 27 May 2025.",
    preset: {
      daily: 100,
      asOf: AS_OF,
      source: "https://www.twilio.com/en-us/changelog/sendgrid-free-plan",
      note: "60-day trial only. Do not treat this as an ongoing monthly ceiling.",
    },
  },
  {
    id: "brevo",
    name: "Brevo",
    summary: "Transactional SMTP API.",
    docsUrl: "https://developers.brevo.com/reference/sendtransacemail",
    secretFields: [apiKey("xkeysib-..."), webhook],
    configFields: [],
    preset: {
      daily: 300,
      asOf: AS_OF,
      source:
        "https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan",
      note: "Free plan. Unused daily sends do not roll over. No separate monthly cap was stated.",
    },
  },
  {
    id: "mailersend",
    name: "MailerSend",
    summary:
      "Email API. A successful send returns 202 and an x-message-id header.",
    docsUrl: "https://developers.mailersend.com/api/v1/email",
    secretFields: [apiKey("mlsn...."), webhook],
    configFields: [],
    tosNote: "MailerSend's terms forbid creating multiple accounts.",
    preset: {
      daily: 100,
      monthly: 500,
      asOf: AS_OF,
      source: "https://www.mailersend.com/help/plans-features-and-limits",
      note: "Free plan, per 30-day period for the monthly figure.",
    },
  },
  {
    id: "smtp2go",
    name: "SMTP2GO",
    summary: "Email API v3.",
    docsUrl: "https://developers.smtp2go.com/reference/send-standard-email",
    secretFields: [apiKey("api-..."), webhook],
    configFields: [],
    tosNote:
      "SMTP2GO says businesses must not create more than 10 free-plan accounts.",
    preset: {
      daily: 200,
      monthly: 1000,
      asOf: AS_OF,
      source:
        "https://support.smtp2go.com/hc/en-gb/articles/223087947-Free-Plan",
      note: "Free plan. Until a sender domain is verified there is also a 25 email per hour cap, which Sendpool does not track separately.",
    },
  },
  {
    id: "mailjet",
    name: "Mailjet",
    summary: "Send API v3.1. Needs both the public key and the secret key.",
    docsUrl: "https://dev.mailjet.com/email/guides/send-api-v31/",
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
      source:
        "https://documentation.mailjet.com/hc/en-us/articles/19154256993051-Understanding-Mailjet-Free-Plan-Limits",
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
    secretFields: [apiKey("..."), webhook],
    configFields: [],
    tosNote:
      "Elastic Email allows only one account to receive free email credits.",
    preset: {
      daily: 100,
      asOf: AS_OF,
      source:
        "https://help.elasticemail.com/en/articles/3331811-elastic-email-pricing-plans",
      note: "Free plan. Attachments count toward the daily 100 on Elastic Email's side. No separate monthly cap was stated.",
    },
  },
  {
    id: "plunk",
    name: "Plunk",
    summary:
      "Hosted Plunk public API. cc and bcc are refused so they are not silently merged into To.",
    docsUrl: "https://docs.useplunk.com/api-reference/public-api/sendEmail",
    secretFields: [apiKey("sk_..."), webhook],
    configFields: [],
    preset: {
      monthly: 1000,
      asOf: AS_OF,
      source: "https://docs.useplunk.com/concepts/billing",
      note: "Hosted free plan. Sends and inbound share the allowance. No daily cap was found on the official pages.",
    },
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
