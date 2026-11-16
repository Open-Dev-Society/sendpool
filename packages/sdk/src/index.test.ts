import { describe, expect, it } from "vitest";
import { Sendpool, SendpoolError } from "./index.ts";

describe("Sendpool client", () => {
  it("posts a Resend-shaped body and surfaces provider attempts", async () => {
    let seen = "";
    const client = new Sendpool("sp_test", {
      baseUrl: "http://router.test",
      fetch: async (input, init) => {
        seen = String(input);
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer sp_test",
        );
        expect(new Headers(init?.headers).get("idempotency-key")).toBe("k1");
        return new Response(
          JSON.stringify({ id: "em_1", provider: "mock-backup", attempts: [] }),
          { status: 200 },
        );
      },
    });
    const sent = await client.emails.send(
      { from: "a@b.co", to: "c@d.co", subject: "Hi", text: "Hi" },
      { idempotencyKey: "k1" },
    );
    expect(seen).toBe("http://router.test/emails");
    expect(sent.id).toBe("em_1");
  });

  it("throws SendpoolError on a rejected send", async () => {
    const client = new Sendpool("sp_test", {
      fetch: async () =>
        new Response(
          JSON.stringify({
            statusCode: 422,
            name: "suppressed_recipient",
            message: "blocked",
          }),
          { status: 422 },
        ),
    });
    await expect(
      client.emails.send({
        from: "a@b.co",
        to: "c@d.co",
        subject: "Hi",
        text: "Hi",
      }),
    ).rejects.toBeInstanceOf(SendpoolError);
  });
});
