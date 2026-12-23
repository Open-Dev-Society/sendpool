import { brevo } from "./brevo.ts";
import { mailgun } from "./mailgun.ts";
import { postmark } from "./postmark.ts";
import { resend } from "./resend.ts";
import { sendgrid } from "./sendgrid.ts";
import type { ServiceSetup } from "./shared.ts";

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

const services: Record<string, ServiceSetup> = {
  resend,
  brevo,
  sendgrid,
  mailgun,
  postmark,
};

/** What Sendpool can set up at this service. An empty object when that is nothing. */
export function getSetup(kind: string): ServiceSetup {
  return Object.hasOwn(services, kind) ? (services[kind] ?? {}) : {};
}
