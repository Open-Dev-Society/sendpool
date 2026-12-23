import { useEffect, useRef, useState } from "react";
import { type ProviderRecord, api } from "./api.ts";
import { DocLink } from "./docs.tsx";
import { Field, Icon, text } from "./ui.tsx";

type Domain = {
  name: string;
  verified: boolean;
  /** What the service waits for besides DNS. */
  note?: string;
  records: {
    type: string;
    name: string;
    value: string;
    priority?: number;
    ok?: boolean;
  }[];
};
type Sender = { email: string; verified: boolean; confirm: "code" | "link" };
export type Senders =
  | { supported: false }
  | {
      supported: true;
      senders: boolean;
      /** Single addresses it has confirmed. Null when it won't say. */
      addresses: string[] | null;
      data: Domain[];
    };

const pathOf = (provider: ProviderRecord) =>
  `/v1/providers/${encodeURIComponent(provider.id)}`;

/** What is left to verify, or null for nothing, and an address that works already. */
export async function unverified(
  provider: ProviderRecord,
): Promise<{ known: (Senders & { supported: true }) | null; from: string }> {
  const nothing = { known: null, from: "" };
  if (provider.kind === "smtp" || provider.kind === "mock") return nothing;
  // A key that may not read this can still send, so a refusal is not a no.
  const found = await api<Senders>(`${pathOf(provider)}/domains`).catch(
    () => null,
  );
  if (!found?.supported) return nothing;
  const ready = found.data.find((domain) => domain.verified);
  const from = found.addresses?.[0] ?? (ready ? `hello@${ready.name}` : "");
  return { known: from || !found.addresses ? null : found, from };
}

const tracking = new Map<string, Promise<void>>();

/** A second click waits for the first: two at once could register the webhook twice. */
export function track(provider: ProviderRecord): Promise<void> {
  const running =
    tracking.get(provider.id) ??
    turnOn(provider).finally(() => tracking.delete(provider.id));
  tracking.set(provider.id, running);
  return running;
}

async function turnOn(provider: ProviderRecord) {
  const answer = await api<{ supported: boolean; problem?: string }>(
    `${pathOf(provider)}/webhook`,
    { method: "POST" },
  );
  if (!answer.supported)
    throw new Error(
      `${provider.name} can't turn this on from here. Copy the webhook URL and add it there.`,
    );
  if (answer.problem) throw new Error(answer.problem);
}

/** Shown only when a service has no verified address or domain to send from. */
export function Verify({
  provider,
  known,
  onReady,
  onSkip,
}: {
  provider: ProviderRecord;
  known: Senders & { supported: true };
  onReady: (from: string) => void;
  onSkip: () => void;
}) {
  const [email, setEmail] = useState("");
  const [domain, setDomain] = useState<Domain | null>(
    // With several half-done domains, only the person knows which one they mean.
    (known.data.length === 1 && known.data[0]) || null,
  );
  const [sender, setSender] = useState<Sender | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  /** Nothing went wrong, it just isn't there yet. */
  const [notYet, setNotYet] = useState("");
  const base = pathOf(provider);

  /** Counts screens. An answer to a question from an earlier one is dropped. */
  const screen = useRef(0);
  const form = useRef<HTMLFormElement>(null);
  const leave = () => {
    screen.current++;
    setBusy(false);
    setProblem("");
    setNotYet("");
  };
  useEffect(
    () => () => {
      screen.current++;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new screen starts at its first box
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input")?.focus();
  }, [domain, sender]);

  /** The task says what to do with its answer, so that a late one can be ignored. */
  const attempt = async (task: () => Promise<() => void>) => {
    if (busy) return;
    const now = ++screen.current;
    setBusy(true);
    setProblem("");
    setNotYet("");
    let then: () => void;
    try {
      then = await task();
    } catch (err) {
      then = () =>
        setProblem(
          err instanceof TypeError
            ? "Can't reach Sendpool."
            : err instanceof Error
              ? err.message
              : "Request failed.",
        );
    }
    if (now !== screen.current) return;
    setBusy(false);
    then();
  };
  const askSender = async () => {
    const answer = await api<{ sender: Sender }>(`${base}/senders`, {
      method: "POST",
      body: { email },
    });
    return () => {
      if (answer.sender.verified) onReady(email);
      else if (sender)
        setNotYet("Not confirmed yet. Open the link in that email first.");
      else setSender(answer.sender);
    };
  };
  const showRecords = async () => {
    const name = email.split("@").pop() ?? "";
    const answer = await api<{ domain: Domain }>(`${base}/domains`, {
      method: "POST",
      body: { name },
    });
    return () =>
      answer.domain.verified ? onReady(email) : setDomain(answer.domain);
  };
  const checkRecords = async (name: string) => {
    let now = (
      await api<{ domain: Domain }>(
        `${base}/domains/${encodeURIComponent(name)}/verify`,
        { method: "POST" },
      )
    ).domain;
    // Some services look the records up after they have answered.
    for (let tries = 0; !now.verified && tries < 3; tries++) {
      await new Promise((done) => setTimeout(done, 2000));
      const list = await api<Senders>(`${base}/domains`);
      now =
        (list.supported && list.data.find((item) => item.name === name)) || now;
    }
    return () => {
      if (now.verified) {
        onReady(email.endsWith(`@${name}`) ? email : `hello@${name}`);
        return;
      }
      if (now.records.length) setDomain(now);
      setNotYet("Not found yet. New records can take a few hours to show up.");
    };
  };

  const trouble =
    problem || notYet ? (
      <p className={problem ? "notice bad" : "notice"} role="alert">
        {problem || notYet}
      </p>
    ) : null;
  const skip = (
    <button type="button" className="link" onClick={onSkip}>
      Skip
    </button>
  );

  if (domain)
    return (
      <div className="fields">
        <p className="full">
          Add these DNS records where you manage <b>{domain.name}</b>.{" "}
          <DocLink page="verify" section="Add the DNS records">
            Where is that?
          </DocLink>
        </p>
        <p className="full hint">
          If a name is refused or ends up doubled, leave {domain.name} out of
          it.
        </p>
        <ul className="records full">
          {domain.records.map((record) => (
            <li key={`${record.type} ${record.name} ${record.value}`}>
              <strong>
                {record.type}
                {record.ok ? <Icon name="check" /> : null}
                {record.ok ? <span className="sr">Found</span> : null}
              </strong>
              <Copy label="Name" value={record.name} />
              <Copy label="Value" value={record.value} />
              {record.priority === undefined ? null : (
                <Copy label="Priority" value={String(record.priority)} />
              )}
              {!record.ok &&
              record.name === domain.name &&
              /^v=spf1\b/i.test(record.value) ? (
                // Two SPF records on one name break both, and the email that already works.
                <p className="hint">
                  If {domain.name} already has a record that starts with v=spf1,
                  add the new part to it. A second one stops both.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        {domain.note ? <p className="notice">{domain.note}</p> : null}
        {trouble}
        <div className="actions full">
          {skip}
          <button
            type="button"
            onClick={() => {
              leave();
              setDomain(null);
            }}
          >
            Use another address
          </button>
          <button
            type="button"
            className="primary"
            aria-disabled={busy}
            onClick={() => attempt(() => checkRecords(domain.name))}
          >
            {busy ? "Checking" : "Check records"}
          </button>
        </div>
      </div>
    );

  if (sender)
    return (
      <form
        key="confirm"
        ref={form}
        className="fields"
        onSubmit={(event) => {
          event.preventDefault();
          const code = text(
            new FormData(event.currentTarget).get("code"),
          ).replace(/\s/g, "");
          attempt(async () => {
            if (sender.confirm === "link") return askSender();
            const answer = await api<{ sender: Sender }>(
              `${base}/senders/${encodeURIComponent(sender.email)}/confirm`,
              { method: "POST", body: { code } },
            );
            return () =>
              answer.sender.verified
                ? onReady(sender.email)
                : setNotYet("That code didn't work.");
          });
        }}
      >
        <p className="full">
          {sender.confirm === "link" ? "Open the link" : "Find the code"} in the
          email from {provider.name} to <b>{sender.email}</b>.
        </p>
        {sender.confirm === "code" ? (
          <Field label="Code from the email" full>
            <input
              name="code"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
            />
          </Field>
        ) : null}
        {trouble}
        <div className="actions full">
          {skip}
          <button
            type="button"
            onClick={() => {
              leave();
              setSender(null);
            }}
          >
            Back
          </button>
          <button type="submit" className="primary" aria-disabled={busy}>
            {busy ? "Checking" : "Confirm address"}
          </button>
        </div>
      </form>
    );

  return (
    <form
      key="ask"
      ref={form}
      className="fields"
      onSubmit={(event) => {
        event.preventDefault();
        attempt(known.senders ? askSender : showRecords);
      }}
    >
      <p className="full">
        {provider.name} has to confirm that the address is yours.{" "}
        <DocLink page="verify" section="Who needs this">
          Do I need this?
        </DocLink>
      </p>
      <Field label="Address to send from" full>
        <input
          type="email"
          data-first
          required
          placeholder="hello@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value.trim())}
        />
      </Field>
      {trouble}
      <div className="actions full">
        {skip}
        {known.senders ? (
          // Not a submit button: Enter must never add a domain to someone's account.
          <button
            type="button"
            aria-disabled={busy}
            onClick={() => {
              if (form.current?.reportValidity()) attempt(showRecords);
            }}
          >
            Verify the whole domain
          </button>
        ) : null}
        <button type="submit" className="primary" aria-disabled={busy}>
          {busy
            ? "Asking"
            : known.senders
              ? "Email me a confirmation"
              : "Show DNS records"}
        </button>
      </div>
    </form>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={value}
      aria-label={`Copy ${label.toLowerCase()} ${value}`}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      <small>{label}</small>
      <code>{value}</code>
      <Icon name={copied ? "check" : "copy"} />
      <span className="sr" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}
