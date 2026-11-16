import {
  type NormalizedEvent,
  type ProviderAdapter,
  ProviderSendError,
  localPart,
  newId,
  parseAddress,
} from "@opendevsociety/sendpool-core";

const TRIGGERS: Record<
  string,
  { type: NormalizedEvent["type"]; suppress: boolean; reason: string }
> = {
  bounce: { type: "bounced", suppress: true, reason: "mock hard bounce" },
  complaint: { type: "complained", suppress: true, reason: "mock complaint" },
  unsubscribe: {
    type: "unsubscribed",
    suppress: true,
    reason: "mock unsubscribe",
  },
  defer: { type: "deferred", suppress: false, reason: "mock deferral" },
};

/**
 * Sandbox provider. No network. `config.failMode` is `never` (default), `always-429`,
 * `always-500`, or `timeout`. Recipients whose local part is bounce, complaint,
 * unsubscribe, or defer produce a synthetic event after the send is accepted.
 */
export const mock: ProviderAdapter = {
  id: "mock",
  async send(email, ctx) {
    const mode = ctx.config.failMode || "never";
    if (mode === "always-429") {
      throw new ProviderSendError(
        "mock provider is rate limited",
        ctx.providerId,
        true,
        "retryable",
        429,
      );
    }
    if (mode === "always-500") {
      throw new ProviderSendError(
        "mock provider is unavailable",
        ctx.providerId,
        true,
        "retryable",
        500,
      );
    }
    if (mode === "timeout") {
      throw new ProviderSendError(
        "mock provider timed out",
        ctx.providerId,
        true,
        "timeout",
      );
    }
    const providerMessageId = newId("mock");
    const syntheticEvents: NormalizedEvent[] = [];
    for (const recipient of [...email.to, ...email.cc, ...email.bcc]) {
      const trigger = TRIGGERS[localPart(recipient)];
      if (!trigger) continue;
      syntheticEvents.push({
        type: trigger.type,
        email: parseAddress(recipient).email.toLowerCase(),
        reason: trigger.reason,
        suppress: trigger.suppress,
        providerMessageId,
      });
    }
    return { providerMessageId, syntheticEvents };
  },
  parseWebhook() {
    return [];
  },
};
