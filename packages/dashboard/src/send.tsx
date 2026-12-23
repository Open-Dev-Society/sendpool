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
import {
  Mark,
  STATES,
  type Tone,
  furthest,
  stateName,
  toneOf,
} from "./status.tsx";
import { Empty, Fact, Icon, usd } from "./ui.tsx";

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
export function SendRead({
  overview,
  run,
  id,
  onLoad,
}: Shell & { id: string; onLoad: (send: SendRecord) => void }) {
  const [send, setSend] = useState<SendRecord | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const load = async () => {
    try {
      const found = await api<SendRecord>(`/emails/${encodeURIComponent(id)}`);
      setSend(found);
      onLoad(found);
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

  if (!send)
    return (
      <div className="read">
        {problem instanceof NotFound ? (
          <Empty title="No such email">
            <p>Nothing here has the ID {id}.</p>
          </Empty>
        ) : problem ? (
          <Empty title="This email didn't load">
            <button type="button" className="primary" onClick={() => run(load)}>
              Try again
            </button>
          </Empty>
        ) : (
          <Bones />
        )}
      </div>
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
    <div className="read">
      <Journey
        send={send}
        people={people}
        states={states}
        providers={overview.providers}
      />
      <div className="record">
        <Story send={send} events={events} providers={overview.providers} />
        <Facts send={send} run={run} />
      </div>
    </div>
  );
}

/** When a stop lights up: the light reaches one after the other. */
const step = (index: number) => ({ "--step": index }) as CSSProperties;

/** The line an email runs along: your app, each service it tried, and the inbox. */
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
  const counts = STATES.map(
    (key) => [key, states.filter((item) => item === key).length] as const,
  ).filter(([, count]) => count > 0);
  return (
    <section aria-label="The way it went">
      <ol className={`journey ${send.status} ${toneOf(state)}`}>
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
            >
              <Seat tone={failed ? "bad" : "good"}>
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
                <small className={failed ? "bad" : undefined}>
                  {failed ? "Failed" : "Took it"}
                </small>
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
                  <small className="bad">{send.error}</small>
                </>
              ) : (
                <strong>Waiting for a service</strong>
              )}
            </div>
          </li>
        ) : null}
        <li className="to" style={step(send.attempts.length)}>
          <Seat tone={toneOf(state)}>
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

function Seat({ children, tone }: { children?: ReactNode; tone?: Tone }) {
  return (
    <span className="seat" aria-hidden="true">
      {children}
      {tone ? <Mark tone={tone} /> : null}
    </span>
  );
}

type Entry = {
  id: string;
  title: string;
  tone: Tone;
  detail?: string;
  at?: string;
  /** How long a try took. Tries have no clock time of their own. */
  after?: number;
};

/** Everything that happened, in order: received, each try, then what came back. */
function Story({
  send,
  events,
  providers,
}: { send: SendRecord; events: SendEvent[]; providers: ProviderRecord[] }) {
  const many = send.to.length + send.cc.length + send.bcc.length > 1;
  const nameOf = (id: string | null) =>
    providers.find((item) => item.id === id)?.name ?? id;
  const accepted = events.find((event) => event.type === "accepted");
  const entries: Entry[] = [
    {
      id: "received",
      title: "Received from your app",
      tone: "off",
      at: send.created_at,
    },
    ...send.attempts.map((attempt, index): Entry => {
      const failed = attempt.status === "failed";
      return {
        id: `try-${index}`,
        title: `${nameOf(attempt.provider)} ${failed ? "failed" : "accepted it"}`,
        tone: failed ? "bad" : "good",
        detail: failed ? (attempt.error ?? undefined) : undefined,
        at: failed ? undefined : accepted?.createdAt,
        after: attempt.duration_ms,
      };
    }),
    ...(send.status === "failed"
      ? [
          {
            id: "gave-up",
            title: "Not sent",
            tone: "bad" as const,
            detail: send.error ?? undefined,
          },
        ]
      : []),
    ...events
      .filter((event) => event.type !== "accepted")
      .map((event) => ({
        id: event.id,
        title: stateName(event.type),
        tone: toneOf(event.type),
        detail: [many && event.email, event.reason].filter(Boolean).join(": "),
        at: event.createdAt,
      })),
  ];
  return (
    <section className="story">
      <h2>What happened</h2>
      <ol>
        {entries.map(({ id, title, tone, detail, at, after }) => (
          <li key={id}>
            <Mark tone={tone} />
            <div>
              <strong>{title}</strong>
              {detail ? <p>{detail}</p> : null}
            </div>
            <div>
              {at ? <time dateTime={at}>{stamp(at)}</time> : null}
              {after === undefined ? null : <small>took {took(after)}</small>}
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
    <div className="bones" aria-busy="true">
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
      <div className="record">
        {["What happened", "Details"].map((title) => (
          <section key={title}>
            <h2>{title}</h2>
            {[0, 1, 2, 3].map((row) => (
              <i key={row} className="bone" />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function Facts({ send, run }: { send: SendRecord; run: Shell["run"] }) {
  const tries = send.attempts.length;
  return (
    <section className="facts">
      <h2>Details</h2>
      <dl>
        {/* The top of the page cuts a long subject off. */}
        {send.subject.length > 48 ? (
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
