import {
  type OutboundEmail,
  type ProviderCallContext,
  ProviderSendError,
  parseAddress,
} from "@opendevsociety/sendpool-core";

export function people(
  addresses: string[],
): { email: string; name?: string }[] {
  return addresses.map((address) => parseAddress(address));
}

export function requireKey(ctx: ProviderCallContext): string {
  if (!ctx.secrets.apiKey) {
    throw new ProviderSendError(
      "Missing API key.",
      ctx.providerId,
      true,
      "auth",
    );
  }
  return ctx.secrets.apiKey;
}

export function idempotency(ctx: ProviderCallContext): string | undefined {
  return ctx.idempotencyKey;
}

export function attachmentList(
  email: OutboundEmail,
): OutboundEmail["attachments"] {
  return email.attachments;
}
