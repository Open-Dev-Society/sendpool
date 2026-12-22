import type { ProviderAdapter } from "@opendevsociety/sendpool-core";
import { brevo } from "./adapters/brevo.ts";
import { elasticemail } from "./adapters/elasticemail.ts";
import { mailersend } from "./adapters/mailersend.ts";
import { mailgun } from "./adapters/mailgun.ts";
import { mailjet } from "./adapters/mailjet.ts";
import { mailtrap } from "./adapters/mailtrap.ts";
import { mandrill } from "./adapters/mandrill.ts";
import { mock } from "./adapters/mock.ts";
import { plunk } from "./adapters/plunk.ts";
import { postmark } from "./adapters/postmark.ts";
import { resend } from "./adapters/resend.ts";
import { sendgrid } from "./adapters/sendgrid.ts";
import { ses } from "./adapters/ses.ts";
import { smtp } from "./adapters/smtp.ts";
import { smtp2go } from "./adapters/smtp2go.ts";
import { sparkpost } from "./adapters/sparkpost.ts";
import { zeptomail } from "./adapters/zeptomail.ts";

export {
  catalog,
  catalogEntry,
  type CatalogEntry,
  type CatalogField,
} from "./catalog.ts";
export { smtpTarget } from "./adapters/smtp.ts";
export type { SmtpService } from "./smtp-services.ts";
export { deriveSigningKey, sha256Hex } from "./adapters/ses.ts";

const adapters: Record<string, ProviderAdapter> = {
  resend,
  ses,
  postmark,
  mailgun,
  sendgrid,
  brevo,
  mailersend,
  smtp2go,
  mailjet,
  mailtrap,
  elasticemail,
  plunk,
  mandrill,
  sparkpost,
  zeptomail,
  smtp,
  mock,
};

export function listAdapters(): ProviderAdapter[] {
  return Object.values(adapters);
}

export function getAdapter(kind: string): ProviderAdapter {
  const adapter = adapters[kind];
  if (!adapter) throw new Error(`Unknown provider kind: ${kind}`);
  return adapter;
}
