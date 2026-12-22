import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Shell } from "../../App.tsx";
import {
  type Overview,
  type ProviderRecord,
  type SendRecord,
  api,
  seedOf,
} from "../../api.ts";
import { totals } from "../../charts.tsx";
import { STRATEGY } from "../../forms.tsx";
import { isCooling, nextInLine } from "../../routing.ts";
import { ago, clock, full, usd } from "../../ui.tsx";
import type { Plan, Stop } from "./engine.ts";
import { measure } from "./geometry.ts";
import {
  Badge,
  type Bay,
  type Engine,
  Machine,
  perThousand,
} from "./machine.tsx";
import "./station.css";

const PAGES = [
  ["", "Overview"],
  ["providers", "Services"],
  ["sends", "Sends"],
  ["routes", "Routes"],
  ["suppressions", "Suppressions"],
  ["webhooks", "Webhooks"],
] as const;
const STRATEGIES = Object.entries(STRATEGY);

function useStill() {
  const [query] = useState(() =>
    matchMedia("(prefers-reduced-motion: reduce)"),
  );
  const [still, setStill] = useState(query.matches);
  useEffect(() => {
    const change = () => setStill(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [query]);
  return still;
}

/** The overview as it will be once the default route picks this way. */
function withStrategy(overview: Overview, strategy: string): Overview {
  if (!strategy) return overview;
  const current = overview.routes.find((route) => route.isDefault);
  if (!current) {
    const made = { name: "Default", strategy, isDefault: true, enabled: true };
    return {
      ...overview,
      routes: [...overview.routes, made as Overview["routes"][number]],
    };
  }
  return {
    ...overview,
    routes: overview.routes.map((route) =>
      route === current ? { ...route, strategy, enabled: true } : route,
    ),
  };
}

export default function Station({
  overview: live,
  stats,
  savings,
  run,
}: Shell) {
  const still = useStill();
  const [pending, setPending] = useState("");
  const [refused, setRefused] = useState(false);
  const [picked, setPicked] = useState("");
  const [playing, setPlaying] = useState("");
  const [room, setRoom] = useState<[number, number] | null>(null);
  const bench = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const turn = useRef(0);

  useLayoutEffect(() => {
    const node = bench.current;
    if (!node) return;
    const read = () => setRoom([node.clientWidth, node.clientHeight]);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  const overview = useMemo(() => withStrategy(live, pending), [live, pending]);
  const { strategy, order } = nextInLine(overview);
  const everything = totals(stats, 29);

  const place = (provider: ProviderRecord) => {
    const index = order.indexOf(provider.id);
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  const bays: Bay[] = [...overview.providers]
    .sort((a, b) =>
      place(a) === place(b) ? a.priority - b.priority : place(a) - place(b),
    )
    .map((provider) => {
      const included = provider.includedMonthly ?? 0;
      const free =
        included > 0 ? Math.max(0, included - provider.monthlyUsed) : null;
      const { sent } = totals(
        stats.filter((stat) => stat.provider === provider.id),
        29,
      );
      return {
        provider,
        state: isCooling(provider)
          ? "rest"
          : !provider.enabled || !order.includes(provider.id)
            ? "off"
            : provider.lastError
              ? "jam"
              : "good",
        free,
        level: free === null ? 0 : free / included,
        price: perThousand(provider.costPerThousand),
        sent,
        share: everything.sent ? sent / everything.sent : 0,
        next: strategy !== "round-robin" && order[0] === provider.id,
      };
    });

  const geo = useMemo(
    () => (room ? measure(room[0], room[1], overview.providers.length) : null),
    [room, overview.providers.length],
  );
  const line = bays.filter(
    (bay) => bay.state === "good" || bay.state === "jam",
  );
  const works = line.some((bay) => bay.state === "good");
  const most = Math.max(...bays.map((bay) => bay.share), 0.0001);
  const tallest = geo ? ((geo.shelf - geo.top) * 0.36) / geo.layer : 0;
  const plan: Plan | null = geo && {
    geo,
    still,
    bays: bays.map((bay) => bay.provider.id),
    paid: bays
      .filter((bay) => !bay.free && bay.provider.costPerThousand)
      .map((bay) => bay.provider.id),
    layers: Object.fromEntries(
      bays.map((bay) => [
        bay.provider.id,
        bay.share ? Math.max(1, Math.round((bay.share / most) * tallest)) : 0,
      ]),
    ),
    rest:
      strategy === "round-robin"
        ? -1
        : bays.findIndex((bay) => bay.state === "good"),
    // Busier accounts feed faster.
    every: Math.min(
      3.4,
      Math.max(1.15, 4.2 - Math.log10(everything.sent + 1) * 0.72),
    ),
    route() {
      if (!works) return [];
      const start = strategy === "round-robin" ? turn.current++ : 0;
      const stops: Stop[] = [];
      for (let step = 0; step < line.length; step++) {
        const bay = line[(start + step) % line.length];
        if (!bay) break;
        stops.push({ id: bay.provider.id, take: bay.state === "good" });
        if (bay.state === "good") break;
      }
      return stops;
    },
  };

  async function choose(next: string) {
    if (next === strategy) return;
    setRefused(false);
    setPending(next);
    const current = live.routes.find((route) => route.isDefault);
    const done = await run(() =>
      current
        ? api(`/v1/routes/${current.id}`, {
            method: "PATCH",
            body: { ...current, strategy: next, enabled: true },
          })
        : api("/v1/routes", {
            method: "POST",
            body: { name: "Default", strategy: next, isDefault: true },
          }),
    );
    setPending((now) => (now === next ? "" : now));
    setRefused(!done);
  }

  const replay = useCallback((send: SendRecord) => {
    const stops = send.attempts.map((hop) => ({
      id: hop.provider,
      take: hop.status !== "failed",
    }));
    setPlaying(send.id);
    engine.current?.replay(stops, () =>
      setPlaying((now) => (now === send.id ? "" : now)),
    );
  }, []);

  useEffect(() => {
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setPicked("");
    };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, []);

  const open = bays.find((bay) => bay.provider.id === picked);
  const panel = (
    <Panel
      strategy={strategy}
      sent={everything.sent}
      refused={refused}
      onChoose={choose}
    />
  );
  return (
    <div className="station">
      <header className="top">
        <a href="#/" className="brand">
          <svg viewBox="0 0 28 20" aria-hidden="true">
            <rect x=".75" y=".75" width="26.500" height="18.500" rx="4" />
            <path d="M5 14.500h9.500L22 6" />
          </svg>
          Sendpool
        </a>
        <nav aria-label="Pages" id="pages" popover="auto">
          {PAGES.map(([id, name]) => (
            <a
              key={id}
              href={`#/${id}`}
              aria-current={id === "" ? "page" : undefined}
              onClick={(event) => id !== "" && event.preventDefault()}
            >
              {name}
            </a>
          ))}
        </nav>
        <button type="button" className="connect">
          Connect service
        </button>
        <button type="button" className="round" aria-label="Account">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="9" r="3.600" />
            <path d="M5 19.500c1-3.500 3.700-5 7-5s6 1.500 7 5" />
          </svg>
        </button>
        <button
          type="button"
          className="round pages"
          popoverTarget="pages"
          aria-label="Pages"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 8.500h14M5 15.500h14" />
          </svg>
        </button>
      </header>
      <main tabIndex={-1}>
        <h1 className="sr">Overview</h1>
        <Money
          savings={savings}
          totals={everything}
          free={bays.reduce((sum, bay) => sum + (bay.free ?? 0), 0)}
          base={
            overview.providers.find(
              (provider) => provider.id === savings?.baselineProvider,
            )?.name
          }
        />
        <div className="bench" ref={bench}>
          {geo && plan ? (
            <Machine
              geo={geo}
              bays={bays}
              plan={plan}
              picked={picked}
              onPick={(id) => setPicked((now) => (now === id ? "" : id))}
              onConnect={() => {}}
              engine={engine}
            >
              {geo.phone ? null : panel}
            </Machine>
          ) : null}
        </div>
        {geo?.phone ? <div className="console">{panel}</div> : null}
        {open ? (
          <Detail bay={open} onClose={() => setPicked("")} />
        ) : (
          <Latest
            sends={overview.sends}
            providers={overview.providers}
            playing={playing}
            onPlay={replay}
          />
        )}
      </main>
    </div>
  );
}

function Money({
  savings,
  totals: sum,
  free,
  base,
}: {
  free: number;
  savings: Shell["savings"];
  totals: ReturnType<typeof totals>;
  base?: string;
}) {
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const saved = savings && priced > 0 ? savings.saved : null;
  // Without prices there is no saving to show, so lead with what is known.
  const [value, label] =
    saved !== null
      ? [usd(Math.abs(saved)), saved < 0 ? "extra" : "saved"]
      : free > 0
        ? [full(free), "free left"]
        : [full(sum.sent), "sent"];
  return (
    <section className="money" aria-label="Last 30 days">
      <p className="saved">
        <strong>{value}</strong>
        <span>
          {label}
          {saved !== null && base ? <small>vs {base} alone</small> : null}
        </span>
      </p>
      <dl>
        <div>
          <dt>Spent</dt>
          <dd>{savings && priced ? usd(savings.spent) : "–"}</dd>
        </div>
        <div>
          <dt>Delivered</dt>
          <dd>{full(sum.delivered)}</dd>
        </div>
        <div>
          <dt>Failed</dt>
          <dd>{full(sum.failed)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** The selector and the counter on the feeder. */
function Panel({
  strategy,
  sent,
  refused,
  onChoose,
}: {
  strategy: string;
  sent: number;
  refused: boolean;
  onChoose: (id: string) => void;
}) {
  const at = Math.max(
    0,
    STRATEGIES.findIndex(([id]) => id === strategy),
  );
  const last = STRATEGIES.length - 1;
  const step = (event: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ];
    if (!by) return;
    event.preventDefault();
    const next = (at + by + last + 1) % (last + 1);
    onChoose(STRATEGIES[next]?.[0] ?? "cost");
    event.currentTarget
      .querySelectorAll<HTMLElement>("[role=radio]")
      [next]?.focus();
  };
  const angle = (Math.atan2((at - last / 2) * 30, 58) * 180) / Math.PI;
  return (
    <>
      <div
        className="selector"
        role="radiogroup"
        aria-label="How services are picked"
        onKeyDown={step}
      >
        <button
          type="button"
          className="knob"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onChoose(STRATEGIES[(at + 1) % (last + 1)]?.[0] ?? "")}
        >
          <i style={{ transform: `rotate(${angle}deg)` }} />
        </button>
        <div>
          {STRATEGIES.map(([id, [name, summary]], index) => (
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: a knob position, not a form field
              role="radio"
              key={id}
              title={summary}
              aria-checked={index === at}
              tabIndex={index === at ? 0 : -1}
              onClick={() => onChoose(id)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <i className="vents" />
      <p className="counter">
        <span className="sr">{full(sent)}</span>
        <span className="drums" aria-hidden="true">
          {String(sent)
            .padStart(6, "0")
            .split("")
            .map((digit, index, all) => (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of drums
                key={index}
                className={
                  all.slice(0, index + 1).every((one) => one === "0")
                    ? "zero"
                    : undefined
                }
                style={{ "--digit": Number(digit) } as CSSProperties}
              >
                <b>{"0\n1\n2\n3\n4\n5\n6\n7\n8\n9"}</b>
              </i>
            ))}
        </span>
        <span>sent in 30 days</span>
      </p>
      {refused ? (
        <p className="refused" role="alert">
          That didn't save
        </p>
      ) : null}
    </>
  );
}

function Latest({
  sends,
  providers,
  playing,
  onPlay,
}: {
  sends: SendRecord[];
  providers: ProviderRecord[];
  playing: string;
  onPlay: (send: SendRecord) => void;
}) {
  const seed = (id: string) => {
    const provider = providers.find((item) => item.id === id);
    return provider
      ? { id: seedOf(provider), name: provider.name }
      : { id, name: id };
  };
  return (
    <section className="latest" aria-label="Latest sends">
      <h2>Latest</h2>
      {sends.length ? null : <p>Nothing sent yet</p>}
      <ul>
        {sends.slice(0, 6).map((send) => {
          const known = send.attempts.every((hop) =>
            providers.some((provider) => provider.id === hop.provider),
          );
          const path = send.attempts
            .map((hop) => `${seed(hop.provider).name} ${hop.status}`)
            .join(", ");
          return (
            <li key={send.id}>
              <button
                type="button"
                className={playing === send.id ? "playing" : undefined}
                disabled={!known || !send.attempts.length}
                title={
                  send.attempts.find((hop) => hop.error)?.error ?? undefined
                }
                onClick={() => onPlay(send)}
              >
                <span className="hops">
                  {send.attempts.length ? (
                    send.attempts.slice(-3).map((hop, index) => (
                      <span
                        // biome-ignore lint/suspicious/noArrayIndexKey: tries keep their order
                        key={index}
                        className={hop.status === "failed" ? "missed" : "took"}
                      >
                        <Badge {...seed(hop.provider)} />
                      </span>
                    ))
                  ) : (
                    <span className="missed">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 6h18v12H3zM3.500 6.500 12 13l8.500-6.500" />
                      </svg>
                    </span>
                  )}
                </span>
                <span className="what">
                  <strong>{send.subject}</strong>
                  <small>
                    {send.attempts.length ? send.to.join(", ") : "Not sent"}
                  </small>
                </span>
                <time dateTime={send.created_at}>
                  {ago(send.created_at).replace(" ago", "")}
                </time>
                <span className="sr">{path}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Detail({ bay, onClose }: { bay: Bay; onClose: () => void }) {
  const { provider, free, sent, share, state } = bay;
  const facts: [string, string, string?][] = [
    [
      "Free left",
      free === null ? "None" : full(free),
      free === null ? undefined : `of ${full(provider.includedMonthly ?? 0)}`,
    ],
    [free ? "Then" : "Price", bay.price],
    [
      "Today",
      full(provider.dailyUsed),
      provider.dailyLimit === null
        ? undefined
        : `of ${full(provider.dailyLimit)}`,
    ],
    ["30 days", full(sent), `${Math.round(share * 100)}%`],
  ];
  return (
    <section className="detail" aria-label={provider.name}>
      <Badge id={seedOf(provider)} name={provider.name} />
      <div className="who">
        <h2>{provider.name}</h2>
        <p className={state}>
          {state === "rest"
            ? `Resting until ${clock(provider.cooldownUntil)}`
            : state === "jam"
              ? provider.lastError
              : state === "off"
                ? "Off"
                : "Working"}
        </p>
      </div>
      <dl>
        {facts.map(([name, value, note]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {value}
              {note ? <small>{note}</small> : null}
            </dd>
          </div>
        ))}
      </dl>
      <button type="button" className="done" onClick={onClose}>
        Done
      </button>
    </section>
  );
}
