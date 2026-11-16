import { describe, expect, it } from "vitest";
import { normalizeBatch, normalizeEmail, recipientCount } from "./normalize.ts";

describe("normalizeEmail", () => {
  it("accepts a Resend-shaped payload and a sendpool block", () => {
    const result = normalizeEmail({
      from: "Ada <ada@example.com>",
      to: "one@example.com",
      cc: ["two@example.com"],
      subject: "Hi",
      html: "<p>Hi</p>",
      reply_to: "reply@example.com",
      tags: [{ name: "stream", value: "receipts" }],
      sendpool: { strategy: "cost", provider: "ses", fallback: ["postmark"] },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email.to).toEqual(["one@example.com"]);
    expect(result.email.cc).toEqual(["two@example.com"]);
    expect(result.email.replyTo).toBe("reply@example.com");
    expect(result.options).toEqual({
      strategy: "cost",
      provider: "ses",
      fallback: ["postmark"],
    });
    expect(recipientCount(result.email)).toBe(2);
  });

  it("rejects react email, schedules, and missing content", () => {
    expect(normalizeEmail({ react: "nope" }).ok).toBe(false);
    expect(
      normalizeEmail({
        from: "a@b.co",
        to: "c@d.co",
        subject: "s",
        text: "t",
        scheduled_at: "tomorrow",
      }).ok,
    ).toBe(false);
    expect(
      normalizeEmail({ from: "a@b.co", to: "c@d.co", subject: "s" }).ok,
    ).toBe(false);
    expect(
      normalizeEmail({
        from: "a@b.co",
        to: "c@d.co",
        subject: "s",
        text: "t",
        sendpool: { strategy: "random" },
      }).ok,
    ).toBe(false);
  });

  it("normalizes a batch and rejects an object body", () => {
    const batch = normalizeBatch([
      { from: "a@b.co", to: ["c@d.co"], subject: "s", text: "t" },
      { from: "a@b.co", to: ["e@f.co"], subject: "s", html: "<p>t</p>" },
    ]);
    expect(batch.ok).toBe(true);
    expect(normalizeBatch({ emails: [] }).ok).toBe(false);
  });
});
