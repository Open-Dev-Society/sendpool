import { EventEmitter } from "node:events";
import type { Socket } from "node:net";
import tls from "node:tls";
import {
  type OutboundEmail,
  type ProviderCallContext,
  bytesToBase64,
  executeRoute,
  utf8,
} from "@opendevsociety/sendpool-core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { smtp, smtpTarget, whenReady } from "./adapters/smtp.ts";
import { catalogEntry } from "./catalog.ts";
import {
  type FakeOptions,
  type Identity,
  fakeSmtp,
  throwawayIdentity,
} from "./fake-smtp.ts";

const base: OutboundEmail = {
  from: "Ada <ada@example.com>",
  to: ["one@example.com"],
  cc: [],
  bcc: [],
  subject: "Hello",
  text: "Hello",
  html: "<p>Hello</p>",
  headers: {},
  tags: [],
  attachments: [],
};

let identity: Identity;
let running: Awaited<ReturnType<typeof fakeSmtp>>[] = [];

beforeAll(() => {
  identity = throwawayIdentity();
  tls.setDefaultCACertificates([identity.ca]);
});

afterEach(() => {
  for (const server of running) server.close();
  running = [];
});

async function start(options: FakeOptions = {}) {
  const server = await fakeSmtp(identity, options);
  running.push(server);
  const ctx = (extra: Partial<ProviderCallContext> = {}) => ({
    providerId: "relay",
    secrets: { apiKey: "ada", apiSecret: "good" },
    config: {
      host: "localhost",
      port: String(server.port),
      security: options.tls ? "tls" : "starttls",
    },
    fetch,
    timeoutMs: 2_000,
    ...extra,
  });
  return { server, ctx };
}

describe("smtp send", () => {
  it.each([{ tls: false }, { tls: true }])(
    "logs in and delivers only over TLS %o",
    async (options) => {
      const { server, ctx } = await start(options);
      const result = await smtp.send(
        {
          ...base,
          bcc: ["hidden@example.com"],
          subject: "Přílišné ☕ účtenka",
          replyTo: "Help <help@example.com>",
          headers: { "X-Entity": "42" },
          attachments: [
            {
              filename: "účet.txt",
              content: bytesToBase64(utf8("total: 5 €")),
              contentType: "text/plain",
            },
          ],
        },
        ctx(),
      );
      const [message] = server.messages;
      expect(message).toMatchObject({
        user: "ada",
        secure: true,
        from: "ada@example.com",
        to: ["one@example.com", "hidden@example.com"],
      });
      const raw = message?.raw ?? "";
      const subject = [
        ...(/^Subject: ((?:.*\r\n[ \t])*.*)/m
          .exec(raw)?.[1]
          ?.matchAll(/=\?UTF-8\?([BQ])\?([^?]*)\?=/gi) ?? []),
      ]
        .map(([, how, text = ""]) =>
          how?.toUpperCase() === "B"
            ? Buffer.from(text, "base64").toString("latin1")
            : text
                .replaceAll("_", " ")
                .replace(/=(..)/g, (_, code: string) =>
                  String.fromCharCode(Number.parseInt(code, 16)),
                ),
        )
        .join("");
      expect(Buffer.from(subject, "latin1").toString()).toBe(
        "Přílišné ☕ účtenka",
      );
      expect(raw).toContain(bytesToBase64(utf8("total: 5 €")));
      expect(raw).toContain("X-Entity: 42");
      expect(raw).toContain("Reply-To: Help <help@example.com>");
      expect(raw).not.toContain("hidden@example.com");
      expect(raw).toContain(`Message-ID: <${result.providerMessageId}>`);
      expect(result.syntheticEvents).toEqual([]);
    },
  );

  it("never logs in or sends without TLS", async () => {
    const { server, ctx } = await start({ noStartTls: true });
    await expect(smtp.send(base, ctx())).rejects.toMatchObject({
      retryable: true,
    });
    expect(server.commands.join("\n")).not.toMatch(/AUTH|MAIL|DATA/);
  });

  it("refuses a certificate it cannot verify", async () => {
    const { server, ctx } = await start({ tls: true });
    tls.setDefaultCACertificates([]);
    try {
      await expect(smtp.send(base, ctx())).rejects.toMatchObject({
        kind: "timeout",
        retryable: true,
      });
    } finally {
      tls.setDefaultCACertificates([identity.ca]);
    }
    expect(server.commands).toEqual([]);
  });

  it("maps a bad password to auth", async () => {
    const { ctx } = await start();
    await expect(
      smtp.send(base, ctx({ secrets: { apiKey: "ada", apiSecret: "bad" } })),
    ).rejects.toMatchObject({ kind: "auth", retryable: true, status: 535 });
  });

  it.each([
    [{ to: ["busy@example.com"] }, "retryable", true, 450],
    [{ subject: "later" }, "retryable", true, 451],
    [{ from: "limited@example.com" }, "retryable", true, 550],
    [{ to: ["unknown@example.com"] }, "permanent", false, 550],
    [{ from: "blocked@example.com" }, "permanent", false, 553],
    [{ subject: "spam" }, "permanent", false, 554],
  ])("maps the reply to %o", async (change, kind, retryable, status) => {
    const { server, ctx } = await start();
    await expect(
      smtp.send({ ...base, ...change }, ctx()),
    ).rejects.toMatchObject({ kind, retryable, status });
    expect(server.messages).toEqual([]);
  });

  it("fails over when the relay turns the connection away", async () => {
    const { ctx } = await start({ greeting: "554 5.3.2 Not today" });
    await expect(smtp.send(base, ctx())).rejects.toMatchObject({
      kind: "retryable",
      retryable: true,
    });
  });

  it("times out on a silent relay and on a refused connection", async () => {
    const { server, ctx } = await start({ silent: true });
    const timeout = { kind: "timeout", retryable: true };
    await expect(
      smtp.send(base, ctx({ timeoutMs: 200 })),
    ).rejects.toMatchObject(timeout);
    server.close();
    await expect(smtp.send(base, ctx())).rejects.toMatchObject(timeout);
  });

  it.each([
    [{ tls: true, stallAt: "EHLO" }],
    [{ stallAt: "STARTTLS" }],
    [{ stallAt: "HANDSHAKE" }],
    [{ stallAt: "AUTH" }],
    [{ tls: true, stallAt: "MAIL" }],
  ])("gives up on a relay that goes quiet %o", async (options) => {
    const { ctx } = await start(options);
    await expect(
      smtp.send(base, ctx({ timeoutMs: 200 })),
    ).rejects.toMatchObject({ kind: "timeout", retryable: true });
  });

  it("gives up on TLS that is never answered", async () => {
    const { ctx } = await start({ silent: true });
    const call = ctx({ timeoutMs: 200 });
    call.config = { ...call.config, security: "tls" };
    await expect(smtp.send(base, call)).rejects.toMatchObject({
      kind: "timeout",
      retryable: true,
    });
  });

  it("treats a connection lost after the message as a timeout", async () => {
    const { server, ctx } = await start();
    await expect(
      smtp.send({ ...base, subject: "drop" }, ctx()),
    ).rejects.toMatchObject({ kind: "timeout", retryable: true });
    // The relay did take it. That is the documented double-send risk.
    expect(server.messages).toHaveLength(1);
  });

  it("does not fail over after a partial rejection", async () => {
    const first = await start();
    const second = await start();
    const email = {
      ...base,
      to: ["one@example.com", "unknown@example.com"],
      cc: ["busy@example.com", "relay@example.com"],
    };
    const result = await executeRoute(["first", "second"], email, {
      send: (id, message) =>
        smtp.send(message, id === "first" ? first.ctx() : second.ctx()),
    });
    expect(result).toMatchObject({
      ok: true,
      providerId: "first",
      syntheticEvents: [
        { type: "bounced", email: "unknown@example.com", suppress: true },
        { type: "bounced", email: "busy@example.com", suppress: false },
        { type: "bounced", email: "relay@example.com", suppress: false },
      ],
    });
    expect(first.server.messages[0]?.to).toEqual(["one@example.com"]);
    expect(second.server.commands).toEqual([]);
  });

  it("keeps one entry to one mailbox and headers to one line", async () => {
    const { server, ctx } = await start();
    await expect(
      smtp.send({ ...base, to: ["one@example.com, two@example.com"] }, ctx()),
    ).rejects.toMatchObject({ kind: "permanent", retryable: false });
    await smtp.send(
      {
        ...base,
        subject: "Hi\r\nBcc: evil@example.com",
        headers: { "X-A": "1\r\nX-Evil: 2" },
      },
      ctx(),
    );
    expect(server.messages[0]?.to).toEqual(["one@example.com"]);
    expect(server.messages[0]?.raw).not.toMatch(/^(Bcc|X-Evil):/im);
  });
});

describe("connecting", () => {
  /** Like a workerd socket: destroying it emits nothing. */
  function mute() {
    let destroyed = 0;
    const socket = Object.assign(new EventEmitter(), {
      destroy: () => {
        destroyed++;
      },
    });
    const results: (Error | null)[] = [];
    const wait = (ms: number) =>
      whenReady(socket as unknown as Socket, "connect", ms, (error) =>
        results.push(error),
      );
    return { socket, results, wait, destroyed: () => destroyed };
  }
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

  it("times out by itself, once, and drops a late connection", async () => {
    const { socket, results, wait, destroyed } = mute();
    wait(10);
    await pause(30);
    expect(results).toEqual([expect.any(Error)]);
    expect(destroyed()).toBe(1);
    // An unheard "error" would throw here.
    socket.emit("error", new Error("late"));
    socket.emit("connect");
    expect(results).toHaveLength(1);
    expect(destroyed()).toBe(2);
  });

  it("hands a connected socket over and stops the timer", async () => {
    const { socket, results, wait, destroyed } = mute();
    wait(10);
    socket.emit("connect");
    await pause(30);
    expect(results).toEqual([null]);
    expect(destroyed()).toBe(0);
    expect(socket.listenerCount("error")).toBe(0);
  });
});

describe("smtp settings", () => {
  it("picks TLS from the port and never offers plaintext", () => {
    expect(smtpTarget({ host: "mail.example.com" })).toEqual({
      host: "mail.example.com",
      port: 587,
      security: "starttls",
    });
    expect(smtpTarget({ host: "10.0.0.5", port: "465" }).security).toBe("tls");
    expect(smtpTarget({ host: "::1", port: "25" }).security).toBe("starttls");
    expect(() => smtpTarget({ host: "a.example", security: "none" })).toThrow(
      "tls or starttls",
    );
  });

  it("connects to a named service, and lets typed values win", () => {
    expect(smtpTarget({ service: "gmail" })).toEqual({
      host: "smtp.gmail.com",
      port: 587,
      security: "starttls",
    });
    expect(smtpTarget({ service: "gmail", port: "465" }).security).toBe("tls");
    expect(smtpTarget({ service: "mailcow", host: "mx.a.example" }).host).toBe(
      "mx.a.example",
    );
    expect(() => smtpTarget({ service: "mailcow" })).toThrow("needs a host");
  });

  it("lists only complete, dated services", () => {
    const services = catalogEntry("smtp")?.services ?? [];
    expect(new Set(services.map(({ id }) => id)).size).toBe(services.length);
    for (const service of services) {
      const { id, host, port, security } = service;
      expect(
        smtpTarget({ service: id, ...(host ? {} : { host: "a.example" }) }),
      ).toEqual({ host: host ?? "a.example", port, security });
      expect(service.docsUrl).toMatch(/^https:\/\//);
      expect(service.asOf).toMatch(/^\d{4}-\d\d-\d\d$/);
    }
  });

  it.each([
    {},
    { host: "https://mail.example.com" },
    { host: "mail.example.com:587" },
    { host: "mail example.com" },
    { host: "user@mail.example.com" },
    { host: "mail.example.com", port: "0" },
    { host: "mail.example.com", port: "65536" },
    { host: "mail.example.com", port: "58 7" },
    { service: "no-such-service" },
  ])("rejects %o", (config) => {
    expect(() => smtpTarget(config as Record<string, string>)).toThrow();
  });
});
