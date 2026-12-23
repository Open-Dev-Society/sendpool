import { requireKey } from "../adapters/shared.ts";
import { asRecord, asString } from "../webhook.ts";
import {
  type Service,
  type ServiceSetup,
  SetupError,
  caller,
  existing,
  list,
  sameUrl,
  sharedSecret,
} from "./shared.ts";

const service: Service = {
  name: "Postmark",
  needs: "Postmark doesn't let this token do that. Use a server API token.",
  base: () => "https://api.postmarkapp.com",
  headers: (ctx) => ({ "x-postmark-server-token": requireKey(ctx) }),
  wrongKey: (status) => status === 401,
};

const EVENTS = [
  "Delivery",
  "Bounce",
  "SpamComplaint",
  "Open",
  "Click",
  "SubscriptionChange",
];

/**
 * No domains or senders: https://postmarkapp.com/developer/api/domains-api and
 * https://postmarkapp.com/developer/api/signatures-api need the account token, which opens every
 * server of the account and which Sendpool never asks for.
 */
export const postmark: ServiceSetup = {
  /** https://postmarkapp.com/developer/api/webhooks-api */
  async addWebhook(ctx, url) {
    const stream = ctx.config.messageStream || "outbound";
    // It tries every event on the URL before it answers.
    const call = caller({ ...ctx, timeoutMs: 45_000 }, service);
    const { Webhooks } = asRecord(
      await call(
        "GET",
        `/webhooks?MessageStream=${encodeURIComponent(stream)}`,
      ),
    );
    const there = list(Webhooks).find((hook) => sameUrl(hook.Url, url));
    if (there) {
      const triggers = asRecord(there.Triggers);
      return {
        ...existing(service, {
          secret: asString(asRecord(there.HttpAuth).Password),
          events: EVENTS.filter(
            (event) => asRecord(triggers[event]).Enabled === true,
          ),
          wanted: EVENTS,
        }),
        ...(there.Status === "unverified"
          ? {
              problem:
                "Postmark paused this webhook, because Sendpool didn't answer it. Verify it again in Postmark.",
            }
          : {}),
      };
    }
    const secret = sharedSecret(ctx);
    try {
      await call("POST", "/webhooks", {
        Url: url,
        MessageStream: stream,
        HttpAuth: { Username: "sendpool", Password: secret },
        Triggers: Object.fromEntries(
          EVENTS.map((event) => [event, { Enabled: true }]),
        ),
      });
    } catch (error) {
      if (
        error instanceof SetupError &&
        /triggers verified/.test(error.message)
      )
        throw new SetupError(
          "refused",
          `Postmark couldn't reach ${url}. Check that this address opens from the internet.`,
        );
      throw error;
    }
    return { existing: false, secret };
  },
};
