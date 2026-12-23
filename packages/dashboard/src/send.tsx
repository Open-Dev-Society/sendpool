import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { parseAddress } from "../../core/src/address.ts";
import type { Shell } from "./App.tsx";
import {
  KeyRejected,
  NotFound,
  type ProviderRecord,
  type SendEvent,
  type SendRecord,
  api,
  seedOf,
} from "./api.ts";
import { DocLink } from "./docs.tsx";
import { STRATEGY } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import { Bar, Empty, Icon, usd } from "./ui.tsx";

/** What can be known about an email, the most telling first, and its tone. */
const STATE: Record<string, [string, string]> = {
  complained: ["Marked as spam", "bad"],
  bounced: ["Bounced", "bad"],
  unsubscribed: ["Unsubscribed", "warn"],
  clicked: ["Clicked", "good"],
  opened: ["Opened", "good"],
  delivered: ["Delivered", "good"],
  deferred: ["Delayed", "warn"],
  sent: ["Accepted", "good"],
  pending: ["Sending", "off"],
  failed: ["Not sent", "bad"],
};
const stateName = (state: string) => STATE[state]?.[0] ?? state;
const toneOf = (state: string) => STATE[state]?.[1] ?? "off";
/** Webhooks can arrive out of order, so rank decides, not time. */
const furthest = (states: string[]) =>
  Object.keys(STATE).find((state) => states.includes(state)) ?? "sent";

const bare = (address: string) => parseAddress(address).email.toLowerCase();
const took = (ms: number) =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const stamp = (value: string) =>
  new Date(value).toLocaleString("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

/** One email: the way it went, what happened to it, and its facts. */
export function SendPage({ overview, run, id }: Shell & { id: string }) {
  const [send, setSend] = useState<SendRecord | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const load = async () => {
    try {
      setSend(await api<SendRecord>(`/emails/${encodeURIComponent(id)}`));
      setProblem(null);
    } catch (err) {
      setProblem(err);
      throw err;
    }
  };
  // Follows the app's own refresh, so a delivery shows up while you watch.
  // biome-ignore lint/correctness/useExhaustiveDependencies: overview is the tick
  useEffect(() => {
    load().catch((err: unknown) => {
      // run() is what signs out. Other problems are shown on the page itself.
      if (err instanceof KeyRejected) run(() => Promise.reject(err));
    });
  }, [overview]);

  const known = send ?? overview.sends.find((item) => item.id === id);
  const bar = {
    back: ["Sends", "#/sends"] as [string, string],
    title: (
      <span className="subject" title={known?.subject}>
        {known?.subject ?? "Email"}
      </span>
    ),
  };
  if (!send)
    return (
      <>
        <Bar {...bar} />
        {problem instanceof NotFound ? (
          <Empty>
            <p>No email with the ID {id}</p>
          </Empty>
        ) : problem ? (
          <Empty>
            <p>Sendpool couldn't load this email.</p>
            <button type="button" className="primary" onClick={() => run(load)}>
              Try again
            </button>
          </Empty>
        ) : (
          <Bones />
        )}
      </>
    );

  const events = send.events ?? [];
  const people = [...send.to, ...send.cc, ...send.bcc];
  const states = people.map((person) =>
    furthest([
      send.status,
      ...events
        .filter(
          (event) =>
            people.length === 1 ||
            (event.email && bare(event.email) === bare(person)),
        )
        .map((event) => event.type),
    ]),
  );
  return (
    <>
      <Bar {...bar} />
      <Journey
        send={send}
        people={people}
        states={states}
        providers={overview.providers}
      />
      <div className="lower record">
        <Story send={send} events={events} providers={overview.providers} />
        <Facts send={send} run={run} />
      </div>
    </>
  );
}

/** When a stop lights up: the light reaches one after the other. */
const step = (index: number) => ({ "--step": index }) as CSSProperties;

/** The rail an email runs along. A service that failed has dropped out of its seat. */
function Journey({
  send,
  people,
  states,
  providers,
}: {
  send: SendRecord;
  people: string[];
  states: string[];
  providers: ProviderRecord[];
}) {
  const state = furthest(states);
  const [mailbox, domain] = parseAddress(people[0] ?? "").email.split("@");
  const counts = Object.keys(STATE)
    .map((key) => [key, states.filter((item) => item === key).length] as const)
    .filter(([, count]) => count > 0);
  return (
    <section className="stage" aria-label="The way it went">
      <ol className={`journey ${state} ${toneOf(state)}`}>
        <li>
          <Seat>
            <Icon name="code" />
          </Seat>
          <div>
            <strong>Your app</strong>
          </div>
        </li>
        {send.attempts.map((attempt, index) => {
          const provider = providers.find(
            (item) => item.id === attempt.provider,
          );
          const name = provider?.name ?? attempt.provider;
          const failed = attempt.status === "failed";
          return (
            <li
              key={`${attempt.provider}-${index}`}
              className={failed ? "lost" : "took"}
              style={step(index)}
              title={`Answered in ${took(attempt.duration_ms)}`}
            >
              <Seat>
                <Avatar
                  name={name}
                  seed={provider ? seedOf(provider) : attempt.provider}
                />
              </Seat>
              <div>
                <strong>
                  {provider ? (
                    <a href={`#/p/${encodeURIComponent(provider.id)}`}>
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                </strong>
                {failed ? (
                  <small className="why">
                    <span className="sr">Failed: </span>
                    {attempt.error ?? "Failed"}
                  </small>
                ) : null}
                {provider ? null : <small>No longer connected</small>}
              </div>
            </li>
          );
        })}
        {send.attempts.length === 0 ? (
          <li className={send.status === "failed" ? "lost" : "next"}>
            <Seat />
            <div>
              {send.status === "failed" ? (
                <>
                  <strong>No service tried</strong>
                  <small className="why">{send.error}</small>
                </>
              ) : (
                <strong>Waiting for a service</strong>
              )}
            </div>
          </li>
        ) : null}
        <li className="to" style={step(send.attempts.length)}>
          <Seat>
            {people.length > 1 ? <b>{people.length}</b> : <Icon name="mail" />}
          </Seat>
          <div>
            <strong title={people.join(", ")}>
              {people.length > 1 ? (
                `${people.length} recipients`
              ) : (
                // Breaks before the @ when it has to break.
                <>
                  {mailbox}
                  <wbr />@{domain}
                </>
              )}
            </strong>
            <div className="counts">
              {counts.map(([key, count]) => {
                // Handed over, but nobody has said it arrived.
                const name =
                  key === "sent" ? "No delivery report" : stateName(key);
                const label =
                  people.length > 1 ? `${count} ${name.toLowerCase()}` : name;
                return (
                  <small key={key} className={toneOf(key)}>
                    {key === "sent" ? (
                      <DocLink page="delivery" section="What each status means">
                        {label}
                      </DocLink>
                    ) : (
                      label
                    )}
                  </small>
                );
              })}
            </div>
          </div>
        </li>
      </ol>
    </section>
  );
}

function Seat({ children }: { children?: ReactNode }) {
  return (
    <span className="seat" aria-hidden="true">
      {children ? (
        <span className="glass">
          <span className="well">{children}</span>
        </span>
      ) : null}
    </span>
  );
}

/** When things happened. A failed try has no clock time, so only the rail shows it. */
function Story({
  send,
  events,
  providers,
}: { send: SendRecord; events: SendEvent[]; providers: ProviderRecord[] }) {
  const many = send.to.length + send.cc.length + send.bcc.length > 1;
  const by = providers.find((item) => item.id === send.provider)?.name;
  const entries = [
    {
      id: "received",
      at: send.created_at,
      tone: "",
      title: "Received from your app",
      detail: "",
    },
    ...events.map((event) => ({
      id: event.id,
      at: event.createdAt,
      tone: toneOf(event.type),
      title:
        event.type === "accepted"
          ? `Accepted by ${by ?? send.provider}`
          : stateName(event.type),
      detail: [many && event.email, event.reason].filter(Boolean).join(": "),
    })),
  ];
  return (
    <section className="story">
      <h2>What happened</h2>
      <ol>
        {entries.map((entry) => (
          <li key={entry.id}>
            <time dateTime={entry.at}>{stamp(entry.at)}</time>
            <div>
              <strong className={entry.tone}>{entry.title}</strong>
              {entry.detail ? <small>{entry.detail}</small> : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Holds the page's shape until the email is here. */
function Bones() {
  return (
    <>
      <section className="stage bones" aria-busy="true">
        <ol className="journey pending">
          {[0, 1, 2].map((stop) => (
            <li key={stop}>
              <Seat />
              <div>
                <i className="bone" />
              </div>
            </li>
          ))}
        </ol>
      </section>
      <div className="lower record bones" aria-hidden="true">
        <section className="story">
          <h2>What happened</h2>
          <ol>
            {[0, 1, 2].map((row) => (
              <li key={row}>
                <i className="bone" />
                <i className="bone" />
              </li>
            ))}
          </ol>
        </section>
        <section className="facts">
          <h2>Details</h2>
          <dl>
            {[0, 1, 2, 3].map((row) => (
              <div key={row}>
                <i className="bone" />
                <i className="bone" />
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}

function Facts({ send, run }: { send: SendRecord; run: Shell["run"] }) {
  const tries = send.attempts.length;
  return (
    <section className="facts">
      <h2>Details</h2>
      <dl>
        {/* The bar shows two lines of a subject at most. */}
        {send.subject.length > 90 ? (
          <Fact name="Subject">{send.subject}</Fact>
        ) : null}
        <Fact name="From">{send.from}</Fact>
        {/* One recipient is already named where the email ends up. */}
        {send.to.length + send.cc.length + send.bcc.length > 1 ? (
          <Fact name="To">
            <People list={send.to} />
          </Fact>
        ) : null}
        {send.cc.length ? (
          <Fact name="Cc">
            <People list={send.cc} />
          </Fact>
        ) : null}
        {send.bcc.length ? (
          <Fact name="Bcc">
            <People list={send.bcc} />
          </Fact>
        ) : null}
        {send.tags.length ? (
          <Fact name="Tags">
            {send.tags.map((tag) => (
              <p key={`${tag.name}:${tag.value}`}>
                {tag.name}: {tag.value}
              </p>
            ))}
          </Fact>
        ) : null}
        {send.strategy ? (
          <Fact name="Picked by">
            {STRATEGY[send.strategy]?.[0] ?? send.strategy}
          </Fact>
        ) : null}
        {send.status === "sent" ? (
          <Fact name="Cost">
            {send.cost == null
              ? "No price entered"
              : send.cost === 0
                ? "Free"
                : usd(send.cost)}
          </Fact>
        ) : null}
        {tries ? (
          <Fact name="Time taken">
            {took(
              send.attempts.reduce((sum, item) => sum + item.duration_ms, 0),
            )}
          </Fact>
        ) : null}
        <Fact name="Email ID" copy={send.id} run={run} />
        {send.provider_message_id ? (
          <Fact name="Message ID" copy={send.provider_message_id} run={run} />
        ) : null}
      </dl>
    </section>
  );
}

function Fact({
  name,
  copy,
  run,
  children,
}: {
  name: string;
  copy?: string;
  run?: Shell["run"];
  children?: ReactNode;
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {copy ? <code>{copy}</code> : children}
        {copy ? (
          <button
            type="button"
            className="bare"
            aria-label={`Copy the ${name}`}
            title="Copy"
            onClick={() =>
              run?.(() => navigator.clipboard.writeText(copy), `${name} copied`)
            }
          >
            <Icon name="copy" />
          </button>
        ) : null}
      </dd>
    </div>
  );
}

/** Up to three addresses in full, a longer list behind its own count. */
function People({ list }: { list: string[] }) {
  const lines = (part: string[]) =>
    [...new Set(part)].map((person) => <p key={person}>{person}</p>);
  if (list.length <= 3) return <>{lines(list)}</>;
  return (
    <>
      {lines(list.slice(0, 2))}
      <details>
        <summary>
          {list.length - 2} more <Icon name="chevron" />
        </summary>
        {lines(list.slice(2))}
      </details>
    </>
  );
}
