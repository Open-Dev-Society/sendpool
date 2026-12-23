import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  type AddressInfo,
  type Server,
  type Socket,
  createServer,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { fileURLToPath } from "node:url";

/**
 * A pretend SMTP relay for tests and for trying `wrangler dev` by hand. It never delivers.
 *
 * The password is "good". What it does depends on the message:
 *   RCPT unknown@  550 5.1.1    busy@  450 4.2.1    relay@  550 5.7.1
 *   MAIL blocked@  553 5.1.8    limited@  550 5.4.5
 *   Subject "spam"  554 5.6.0   "later"  451 4.3.0   "drop"  hangs up after the message
 *   Subject "stall"  takes the message and never answers
 */
export type FakeMessage = {
  user: string;
  secure: boolean;
  from: string;
  to: string[];
  raw: string;
};

export type FakeOptions = {
  tls?: boolean;
  /** Do not offer STARTTLS, like a relay whose offer was stripped on the way. */
  noStartTls?: boolean;
  /** Accept the connection and say nothing. */
  silent?: boolean;
  /** Stop answering at this command. HANDSHAKE: agree to STARTTLS, then never do it. */
  stallAt?: string;
  greeting?: string;
  /** The answer to a wrong password. */
  refusal?: string;
  port?: number;
};

export type Identity = { key: string; cert: string; ca: string };

/**
 * A throwaway CA and a localhost certificate from it. Needs the openssl command. Two
 * certificates, because workerd does not accept a CA as a server's own.
 */
export function throwawayIdentity(): Identity {
  const dir = mkdtempSync(join(tmpdir(), "sendpool-smtp-"));
  const openssl = (args: string) =>
    execFileSync("openssl", args.split(" "), { cwd: dir, stdio: "ignore" });
  const read = (name: string) => readFileSync(join(dir, name), "utf8");
  try {
    writeFileSync(
      join(dir, "ext"),
      "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n",
    );
    openssl(
      "req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=fake-smtp-ca -keyout ca.key -out ca.pem",
    );
    openssl(
      "req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout key.pem -out csr.pem",
    );
    openssl(
      "x509 -req -in csr.pem -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile ext -out cert.pem",
    );
    return { key: read("key.pem"), cert: read("cert.pem"), ca: read("ca.pem") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function fakeSmtp(
  identity: Identity,
  options: FakeOptions = {},
): Promise<{
  port: number;
  messages: FakeMessage[];
  /** Every command line received, with "TLS " in front once encrypted. */
  commands: string[];
  close: () => void;
}> {
  const messages: FakeMessage[] = [];
  const commands: string[] = [];
  const sockets = new Set<Socket>();

  const session = (raw: Socket, startSecure: boolean) => {
    let socket = raw;
    let secure = startSecure;
    let user = "";
    let authed = false;
    let login: string[] | null = null;
    let from = "";
    let to: string[] = [];
    let inData = false;
    let stalled = false;
    let buffer = "";
    const say = (line: string) => socket.write(`${line}\r\n`);

    const finish = (text: string) => {
      const subject = /^Subject: (.*)$/im.exec(text)?.[1]?.trim();
      if (subject === "drop") {
        messages.push({ user, secure, from, to, raw: text });
        return socket.destroy();
      }
      if (subject === "stall") return;
      if (subject === "spam") return say("554 5.6.0 Message looks like spam");
      if (subject === "later") return say("451 4.3.0 Try again later");
      messages.push({ user, secure, from, to, raw: text });
      say("250 2.0.0 Ok: queued as FAKE1");
    };
    const checkLogin = (name: string, password: string) => {
      user = name;
      authed = password === "good";
      say(
        authed
          ? "235 2.7.0 Accepted"
          : (options.refusal ?? "535 5.7.8 Bad credentials"),
      );
    };

    const command = (line: string) => {
      commands.push(`${secure ? "TLS " : ""}${line}`);
      if (login) {
        login.push(Buffer.from(line, "base64").toString());
        if (login.length === 1) return say("334 UGFzc3dvcmQ6");
        const [name = "", password = ""] = login;
        login = null;
        return checkLogin(name, password);
      }
      const verb = line.split(" ")[0]?.toUpperCase();
      stalled ||= verb === options.stallAt;
      if (stalled) return;
      const local = /<([^@>]*)/.exec(line)?.[1] ?? "";
      const address = /<([^>]*)>/.exec(line)?.[1] ?? "";
      if (verb === "EHLO") {
        const caps = ["fake", "PIPELINING", "8BITMIME", "SMTPUTF8"];
        if (secure) caps.push("AUTH PLAIN LOGIN");
        else if (!options.noStartTls) caps.push("STARTTLS");
        return caps.forEach((cap, i) =>
          say(`250${i === caps.length - 1 ? " " : "-"}${cap}`),
        );
      }
      if (verb === "STARTTLS") {
        if (options.noStartTls) return say("502 5.5.1 Not implemented");
        say("220 2.0.0 Ready");
        if (options.stallAt === "HANDSHAKE") return;
        raw.removeAllListeners("data");
        buffer = "";
        secure = true;
        socket = new TLSSocket(raw, {
          isServer: true,
          key: identity.key,
          cert: identity.cert,
        });
        socket.on("error", () => {});
        socket.on("data", onData);
        return;
      }
      if (verb === "AUTH") {
        const [, method = "", initial] = line.split(" ");
        if (method.toUpperCase() === "LOGIN") {
          login = [];
          return say("334 VXNlcm5hbWU6");
        }
        const [, name = "", password = ""] = Buffer.from(
          initial ?? "",
          "base64",
        )
          .toString()
          .split("\0");
        return checkLogin(name, password);
      }
      if (verb === "MAIL") {
        if (!authed) return say("530 5.7.0 Authentication required");
        if (local === "blocked") return say("553 5.1.8 Sender not allowed");
        if (local === "limited")
          return say("550 5.4.5 Daily user sending limit exceeded");
        from = address;
        to = [];
        return say("250 2.1.0 Ok");
      }
      if (verb === "RCPT") {
        if (!from) return say("503 5.5.1 MAIL first");
        if (local === "unknown") return say("550 5.1.1 No such user");
        if (local === "busy") return say("450 4.2.1 Mailbox busy");
        if (local === "relay") return say("550 5.7.1 Relaying denied");
        to.push(address);
        return say("250 2.1.5 Ok");
      }
      if (verb === "DATA") {
        if (!to.length) return say("503 5.5.1 No valid recipients");
        inData = true;
        return say("354 End data with <CR><LF>.<CR><LF>");
      }
      if (verb === "QUIT") {
        say("221 2.0.0 Bye");
        return socket.end();
      }
      say("502 5.5.1 Not implemented");
    };

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("latin1");
      for (;;) {
        const end = buffer.indexOf(inData ? "\r\n.\r\n" : "\r\n");
        if (end < 0) return;
        const part = buffer.slice(0, end);
        buffer = buffer.slice(end + (inData ? 5 : 2));
        if (inData) {
          inData = false;
          finish(part);
        } else command(part);
      }
    };
    socket.on("data", onData);
    if (!options.silent) say(options.greeting ?? "220 fake ESMTP");
  };

  const server: Server = createServer((raw) => {
    sockets.add(raw);
    raw.on("close", () => sockets.delete(raw));
    raw.on("error", () => {});
    if (!options.tls) return session(raw, false);
    const secured = new TLSSocket(raw, {
      isServer: true,
      key: identity.key,
      cert: identity.cert,
    });
    secured.on("error", () => {});
    secured.once("secure", () => session(secured, true));
  });
  await new Promise<void>((resolve) =>
    server.listen(options.port ?? 0, "127.0.0.1", resolve),
  );
  return {
    port: (server.address() as AddressInfo).port,
    messages,
    commands,
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}

// node packages/providers/src/fake-smtp.ts <folder for ca.pem> : STARTTLS on 2587, TLS on 2465
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ca = join(process.argv[2] ?? tmpdir(), "ca.pem");
  const identity = throwawayIdentity();
  writeFileSync(ca, identity.ca);
  const servers = [
    await fakeSmtp(identity, { port: 2587 }),
    await fakeSmtp(identity, { port: 2465, tls: true }),
  ];
  console.log(
    `Listening on 2587 and 2465. Trust it: NODE_EXTRA_CA_CERTS=${ca}`,
  );
  setInterval(() => {
    for (const { messages } of servers)
      for (const message of messages.splice(0))
        console.log(JSON.stringify(message));
  }, 200);
}
