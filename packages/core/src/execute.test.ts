import { describe, expect, it } from "vitest";
import { executeRoute } from "./execute.ts";
import {
  type OutboundEmail,
  ProviderSendError,
  type SendExecutor,
} from "./types.ts";

const email: OutboundEmail = {
  from: "app@example.com",
  to: ["person@example.com"],
  cc: [],
  bcc: [],
  subject: "Hello",
  text: "Hello",
  headers: {},
  tags: [],
  attachments: [],
};

function executor(
  handlers: Record<string, () => Promise<{ providerMessageId: string }>>,
): SendExecutor & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async send(providerId) {
      calls.push(providerId);
      const handler = handlers[providerId];
      if (!handler) throw new Error(`unexpected ${providerId}`);
      return handler();
    },
  };
}

describe("executeRoute", () => {
  it("stops at the first provider that accepts", async () => {
    const send = executor({
      a: async () => ({ providerMessageId: "a1" }),
      b: async () => ({ providerMessageId: "b1" }),
    });
    const result = await executeRoute(["a", "b"], email, send);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.providerId).toBe("a");
    expect(send.calls).toEqual(["a"]);
  });

  it("fails over a 429 and a timeout, and stops on a permanent error", async () => {
    const rateLimited = executor({
      a: async () => {
        throw new ProviderSendError("daily quota", "a", true, "retryable", 429);
      },
      b: async () => {
        throw new ProviderSendError("timed out", "b", true, "timeout");
      },
      c: async () => ({ providerMessageId: "c1" }),
    });
    const failedOver = await executeRoute(["a", "b", "c"], email, rateLimited);
    expect(failedOver.ok).toBe(true);
    expect(rateLimited.calls).toEqual(["a", "b", "c"]);

    const permanent = executor({
      a: async () => {
        throw new ProviderSendError(
          "bad from address",
          "a",
          false,
          "permanent",
          422,
        );
      },
      b: async () => ({ providerMessageId: "b1" }),
    });
    const stopped = await executeRoute(["a", "b"], email, permanent);
    expect(stopped.ok).toBe(false);
    expect(permanent.calls).toEqual(["a"]);
  });

  it("returns a failure when every provider rejects the send", async () => {
    const send = executor({
      a: async () => {
        throw new ProviderSendError("down", "a", true, "retryable", 503);
      },
    });
    const result = await executeRoute(["a"], email, send);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.attempts).toHaveLength(1);
  });

  it("fails when the plan produced no providers", async () => {
    const send = executor({});
    const result = await executeRoute([], email, send);
    expect(result.ok).toBe(false);
    expect(send.calls).toEqual([]);
  });
});
