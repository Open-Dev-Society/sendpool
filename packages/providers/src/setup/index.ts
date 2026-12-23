import { brevo } from "./brevo.ts";
import { elasticemail } from "./elasticemail.ts";
import { mailersend } from "./mailersend.ts";
import { mailgun } from "./mailgun.ts";
import { mailjet } from "./mailjet.ts";
import { mailtrap } from "./mailtrap.ts";
import { mandrill } from "./mandrill.ts";
import { postmark } from "./postmark.ts";
import { resend } from "./resend.ts";
import { sendgrid } from "./sendgrid.ts";
import { ses } from "./ses.ts";
import type { ServiceSetup } from "./shared.ts";
import { smtp2go } from "./smtp2go.ts";
import { sparkpost } from "./sparkpost.ts";

export {
  type DnsRecord,
  type ServiceSetup,
  type SetupDomain,
  SetupError,
  type SetupSender,
  type WebhookSetup,
  isMailboxDomain,
  parseDomain,
  parseEmail,
} from "./shared.ts";

/**
 * Left out: ZeptoMail's domain calls want an OAuth token, not the key that sends
 * (https://www.zoho.com/zeptomail/help/api/add-domain.html). Plunk's want a project id that the
 * key doesn't give, and its webhooks are workflows (https://docs.useplunk.com/api-reference/endpoints.md).
 */
const services: Record<string, ServiceSetup> = {
  resend,
  brevo,
  sendgrid,
  mailgun,
  postmark,
  elasticemail,
  mailersend,
  mailjet,
  mailtrap,
  mandrill,
  ses,
  smtp2go,
  sparkpost,
};

/** What Sendpool can set up at this service. An empty object when that is nothing. */
export function getSetup(kind: string): ServiceSetup {
  return Object.hasOwn(services, kind) ? (services[kind] ?? {}) : {};
}
