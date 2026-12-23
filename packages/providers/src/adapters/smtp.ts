import net from "node:net";
import tls from "node:tls";
import {
  type NormalizedEvent,
  type OutboundEmail,
  type ProviderAdapter,
  type ProviderCallContext,
  type ProviderErrorKind,
  ProviderSendError,
  parseAddress,
} from "@opendevsociety/sendpool-core";
import nodemailer, { type NodemailerError } from "nodemailer";
import { smtpServices } from "../smtp-services.ts";
import { event } from "../webhook.ts";
import { requireKey } from "./shared.ts";

/** Time to connect, get the greeting and finish TLS. */
const CONNECT_TIMEOUT_MS = 10_000;
/**
 * Silence allowed once connected. Longer than connecting on purpose: relays scan content
 * after DATA, and giving up there can deliver the message twice.
 */
const IDLE_TIMEOUT_MS = 30_000;

const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$/i;
const IPV6 = /^[0-9a-f:]*:[0-9a-f:.]+$/i;

export type SmtpTarget = {
  host: string;
  port: number;
  /** "tls" encrypts from the first byte. "starttls" upgrades before login or fails. */
  security: "tls" | "starttls";
};

/** Values typed on the provider win over the named service's. Throws a plain Error. */
export function smtpTarget(config: Record<string, string>): SmtpTarget {
  const service = config.service
    ? smtpServices.find((item) => item.id === config.service)
    : undefined;
  if (config.service && !service)
    throw new Error(`Unknown SMTP service: ${config.service}.`);
  const host = config.host?.trim() || service?.host;
  if (!host)
    throw new Error(
      service
        ? `${service.name} needs a host: enter your server's name.`
        : "SMTP needs a host.",
    );
  if (!HOSTNAME.test(host) && !IPV6.test(host))
    throw new Error("SMTP host must be a host name or an IP address.");
  const rawPort = config.port?.trim() || String(service?.port ?? 587);
  const port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : 0;
  if (port < 1 || port > 65535)
    throw new Error("SMTP port must be a number from 1 to 65535.");
  const security =
    config.security?.trim() ||
    (service && port === service.port
      ? service.security
      : port === 465
        ? "tls"
        : "starttls");
  if (security !== "tls" && security !== "starttls")
    throw new Error("SMTP security must be tls or starttls.");
  return { host, port, security };
}

/**
 * Any SMTP relay. nodemailer builds the MIME message and speaks SMTP on Node and, with
 * nodejs_compat, on Cloudflare Workers.
 *
 * There is no plaintext mode: requireTLS makes a relay without STARTTLS an error, and
 * certificates are always verified (NODE_EXTRA_CA_CERTS adds a private CA on Node).
 *
 * Losing the connection after the message went out is ambiguous, like an HTTP timeout: the
 * relay may have accepted it, and failover can then deliver it twice.
 */
export const smtp: ProviderAdapter = {
  id: "smtp",
  async send(email, ctx) {
    const transport = relay(ctx);
    try {
      const info = await transport.sendMail(message(email));
      return {
        providerMessageId: info.messageId.replace(/^<|>$/g, ""),
        syntheticEvents: rejections(info.rejectedErrors ?? []),
      };
    } catch (error) {
      throw smtpError(error as NodemailerError, ctx);
    } finally {
      transport.close();
    }
  },
  /** Connects, logs in and quits. Nothing is sent. */
  async check(ctx) {
    const transport = relay(ctx);
    try {
      await transport.verify();
      return {};
    } catch (error) {
      const {
        code,
        responseCode = 0,
        response = "",
      } = error as NodemailerError;
      const { message, retryable, kind } = smtpError(
        error as NodemailerError,
        ctx,
      );
      // Not proof of a wrong password: a login method the relay doesn't have, and Microsoft's
      // 5.7.139, which also means SMTP logins are switched off for the mailbox. 5.7.8 always is
      // (RFC 4954), even next to an odd code such as Yandex's 538.
      const refused =
        code === "EAUTH" &&
        responseCode >= 500 &&
        (/\b5\.7\.8\b/.test(response) ||
          (![502, 503, 504, 530, 538].includes(responseCode) &&
            !/\b5\.7\.139\b/.test(response)));
      throw new ProviderSendError(
        message,
        ctx.providerId,
        retryable,
        refused ? "auth" : kind === "auth" ? "permanent" : kind,
        responseCode || undefined,
      );
    } finally {
      transport.close();
    }
  },
  // SMTP has no webhooks. Bounces go to the From mailbox.
  parseWebhook() {
    return [];
  },
};

function relay(ctx: ProviderCallContext) {
  const user = requireKey(ctx);
  const pass = ctx.secrets.apiSecret;
  if (!pass)
    throw new ProviderSendError(
      "Missing SMTP password.",
      ctx.providerId,
      true,
      "auth",
    );
  let target: SmtpTarget;
  try {
    target = smtpTarget(ctx.config);
  } catch (error) {
    // This provider is set up wrong, the message is fine: let the next one try.
    throw new ProviderSendError(
      error instanceof Error ? error.message : "Invalid SMTP settings.",
      ctx.providerId,
      true,
      "auth",
    );
  }
  const connectMs = ctx.timeoutMs ?? CONNECT_TIMEOUT_MS;
  return nodemailer.createTransport({
    host: target.host,
    port: target.port,
    secure: target.security === "tls",
    requireTLS: target.security === "starttls",
    auth: { user, pass },
    // Without this nodemailer skips the login when a relay does not advertise AUTH.
    forceAuth: true,
    connectionTimeout: connectMs,
    greetingTimeout: connectMs,
    getSocket: (_options, callback) =>
      dial(target, connectMs, (error, connection) =>
        connection
          ? callback(null, {
              connection,
              secured: target.security === "tls",
            })
          : callback(error),
      ),
    socketTimeout: ctx.timeoutMs ?? IDLE_TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

/**
 * Connect by name and let the runtime resolve it. nodemailer would look the name up itself
 * and hand over a list of addresses, and Workers only ever tries the first: a relay whose
 * IPv6 address does not answer could not be reached. nodemailer does the STARTTLS upgrade.
 */
function dial(
  { host, port, security }: SmtpTarget,
  timeoutMs: number,
  done: Dialled,
): void {
  const address = { host, port, autoSelectFamilyAttemptTimeout: 2_500 };
  const implicit = security === "tls";
  let socket: net.Socket;
  try {
    socket = implicit
      ? tls.connect({
          ...address,
          servername: net.isIP(host) ? undefined : host,
        })
      : net.connect(address);
  } catch (error) {
    done(error as Error);
    return;
  }
  // "secureConnect" comes only after the certificate has been verified.
  whenReady(socket, implicit ? "secureConnect" : "connect", timeoutMs, done);
}

type Dialled = (error: Error | null, socket?: net.Socket) => void;

/**
 * Calls `done` exactly once: ready, failed or out of time. The timer reports by itself,
 * because on Workers a socket destroyed while connecting emits nothing at all.
 */
export function whenReady(
  socket: net.Socket,
  ready: "connect" | "secureConnect",
  timeoutMs: number,
  done: Dialled,
): void {
  let settled = false;
  const settle = (error: Error | null) => {
    if (settled) {
      // Connected after we gave up. Errors that late have nobody to go to.
      if (!error) socket.destroy();
      return;
    }
    settled = true;
    clearTimeout(timer);
    if (error) {
      done(error);
      socket.destroy();
      return;
    }
    socket.off("error", settle);
    done(null, socket);
  };
  const timer = setTimeout(
    () => settle(new Error("Connecting to the SMTP server timed out.")),
    timeoutMs,
  );
  socket.on("error", settle);
  socket.once(ready, () => settle(null));
}

function message(email: OutboundEmail) {
  return {
    from: mailbox(email.from),
    to: email.to.map(mailbox),
    cc: email.cc.map(mailbox),
    bcc: email.bcc.map(mailbox),
    replyTo: email.replyTo ? mailbox(email.replyTo) : undefined,
    subject: email.subject,
    text: email.text,
    html: email.html,
    headers: email.headers,
    attachments: email.attachments.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content,
      encoding: "base64" as const,
      contentType: attachment.contentType,
    })),
  };
}

/** An object holds one mailbox. A string could smuggle in a second one after a comma. */
function mailbox(address: string): { name: string; address: string } {
  const parsed = parseAddress(address);
  return { name: parsed.name ?? "", address: parsed.email };
}

/**
 * The relay took the message for some recipients and refused others. That is a success, or
 * failover would send again to the ones already served. The refused ones become events.
 */
function rejections(errors: NodemailerError[]): NormalizedEvent[] {
  return errors.map((error) =>
    event("bounced", {
      email: error.recipient,
      reason: error.response ?? error.message,
      // Only "no such mailbox" condemns the address itself. Relay policy does not.
      suppress: /^5\d\d[ -]5\.1\.(1|10)\b/.test(error.response ?? ""),
    }),
  );
}

function smtpError(
  error: NodemailerError,
  ctx: ProviderCallContext,
): ProviderSendError {
  const { kind, retryable } = classify(error);
  return new ProviderSendError(
    error.message,
    ctx.providerId,
    retryable,
    kind,
    error.responseCode,
  );
}

function classify(error: NodemailerError): {
  kind: ProviderErrorKind;
  retryable: boolean;
} {
  const status = error.responseCode ?? 0;
  const reply = error.response ?? "";
  if (!status) {
    if (error.code === "EAUTH") return { kind: "auth", retryable: true };
    // Refused before anything was sent: an address or a message no relay would take.
    if (error.code === "EENVELOPE" || error.code === "EMESSAGE")
      return { kind: "permanent", retryable: false };
    return { kind: "timeout", retryable: true };
  }
  if (status < 500) return { kind: "retryable", retryable: true };
  if (error.code === "EAUTH" || [530, 534, 535, 538].includes(status))
    return { kind: "auth", retryable: true };
  // The account's own sending limit, such as Gmail's "550 5.4.5 Daily user sending limit
  // exceeded". Another provider can still take the message.
  if (
    /\b5\.4\.5\b|\b(hourly|daily|monthly|sending|rate)\b.*\b(limit|quota)/i.test(
      reply,
    )
  )
    return { kind: "retryable", retryable: true };
  if (error.code === "EENVELOPE" || error.code === "EMESSAGE")
    return { kind: "permanent", retryable: false };
  // Turned away at the greeting, EHLO or STARTTLS: the relay never saw the message.
  return { kind: "retryable", retryable: true };
}
