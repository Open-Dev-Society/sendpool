import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Shell } from "../../App.tsx";
import {
  type DailyStat,
  type Overview,
  type ProviderRecord,
  api,
} from "../../api.ts";
import { totals } from "../../charts.tsx";
import { STRATEGY } from "../../forms.tsx";
import { nextInLine } from "../../routing.ts";
import { Icon, Logo, ago, full, usd } from "../../ui.tsx";
import { Face, Mini, trouble } from "./card.tsx";
import { planShuffle } from "./shuffle.ts";
import "./wallet.css";

const NAV = [
  ["", "Overview"],
  ["providers", "Services"],
  ["sends", "Sends"],
  ["routes", "Routes"],
  ["suppressions", "Suppressions"],
  ["webhooks", "Webhooks"],
] as const;

/** ISO/IEC 7810 ID-1, the shape of every card in a real wallet. */
const RATIO = 85.6 / 53.98;
const HEAD = 68;
const WIDE = 1160;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Desk = {
  wide: boolean;
  width: number;
  height: number;
  side: number;
  /** How far each waiting card sticks out below and to the right. */
  down: number;
  right: number;
  gap: number;
  room: number;
};

function layDesk(room: number, tall: number, count: number): Desk {
  const wide = innerWidth >= WIDE;
  const behind = Math.max(1, count - 1);
  if (!wide) {
    const right = Math.min(7, 40 / behind);
    const width = room - right * Math.min(behind, count);
    const down = count > 7 ? 34 : 46;
    return {
      wide,
      width,
      height: width / RATIO,
      side: room,
      down,
      right,
      gap: 8,
      room,
    };
  }
  const gap = 12;
  const space = tall - HEAD - gap;
  const side = Math.min(680, room * 0.42);
  let height = side / RATIO;
  let down = Math.min(height * 0.195, (space - height) / behind);
  if (down < 30) {
    // Many cards: a smaller card keeps every edge readable.
    height = Math.max(space * 0.4, space - 30 * behind);
    down = (space - height) / behind;
  }
  return {
    wide,
    width: height * RATIO,
    height,
    side,
    down,
    right: Math.min(26, down * 0.4),
    gap,
    room,
  };
}

/** Takes turns: the next one after whoever a turn went to last. */
function lineUp(overview: Overview, strategy: string): string[] {
  const routes = overview.routes.some((item) => item.isDefault && item.enabled)
    ? overview.routes.map((item) =>
        item.isDefault ? { ...item, strategy } : item,
      )
    : overview.routes;
  const { order } = nextInLine({ ...overview, routes });
  if (strategy !== "round-robin") return order;
  // ponytail: the API doesn't expose the turn counter, so the last send stands in for it.
  const last = overview.sends.find((send) => send.strategy === "round-robin");
  const turn = last?.provider ? order.indexOf(last.provider) + 1 : 0;
  return [...order.slice(turn), ...order.slice(0, turn)];
}

const same = (a: string[], b: string[]) => a.join("\n") === b.join("\n");

export default function Wallet(shell: Shell) {
  const { overview, stats, run } = shell;
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => setSize([element.clientWidth, element.clientHeight]);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const strategy = asked ?? nextInLine(overview).strategy;
  const order = useMemo(() => lineUp(overview, strategy), [overview, strategy]);
  const wanted = useMemo(
    () => [
      ...order,
      ...overview.providers
        .filter((provider) => !order.includes(provider.id))
        .sort((a, b) => a.priority - b.priority)
        .map((provider) => provider.id),
    ],
    [order, overview.providers],
  );
  const count = wanted.length;
  const slots = count < 3 ? count + 1 : count;
  const desk = size ? layDesk(size[0], size[1], slots) : null;
  const byId = new Map(overview.providers.map((item) => [item.id, item]));
  const out = picked && byId.has(picked) ? picked : null;

  const choose = async (id: string) => {
    if (id === strategy) return;
    setPicked(null);
    setRefused(false);
    setAsked(id);
    const route = overview.routes.find((item) => item.isDefault);
    const ok = await run(() =>
      route
        ? api(`/v1/routes/${route.id}`, {
            method: "PATCH",
            body: { ...route, strategy: id, enabled: true },
          })
        : api("/v1/routes", {
            method: "POST",
            body: { name: "Default", strategy: id, isDefault: true },
          }),
    );
    setAsked((latest) => (latest === id ? null : latest));
    if (!ok) setRefused(true);
  };

  useEffect(() => {
    if (!out) return;
    const back = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicked(null);
    };
    addEventListener("keydown", back);
    return () => removeEventListener("keydown", back);
  }, [out]);

  const chosen = out ? byId.get(out) : undefined;
  return (
    <div className="wallet">
      <header className="top">
        <a href="#/" className="brand">
          <Logo />
          Sendpool
        </a>
        <nav aria-label="Pages">
          {NAV.map(([path, name]) => (
            <a
              key={name}
              href={`#/${path}`}
              aria-current={path === "" ? "page" : undefined}
            >
              {name}
            </a>
          ))}
        </nav>
        <button type="button" className="connect">
          <Icon name="plus" />
          <span>Connect service</span>
        </button>
        <button type="button" className="account" aria-label="Account">
          <Icon name="user" />
        </button>
      </header>
      <main
        ref={stage}
        tabIndex={-1}
        className={desk?.wide ? "stage wide" : "stage"}
        style={
          desk
            ? ({
                "--w": `${desk.width}px`,
                "--h": `${desk.height}px`,
                "--down": `${desk.down}px`,
                "--side": `${desk.side}px`,
                "--pile": `${desk.height + desk.down * (slots - 1) + (order.length && order.length < count ? desk.gap : 0)}px`,
              } as CSSProperties)
            : undefined
        }
      >
        <h1 className="sr">Overview</h1>
        <Picker value={strategy} onPick={choose} refused={refused} />
        {desk ? (
          <Stack
            desk={desk}
            wanted={wanted}
            live={order}
            byId={byId}
            out={out}
            pointed={pointed}
            turns={strategy === "round-robin"}
            onPick={(id) => setPicked(id === out ? null : id)}
          />
        ) : null}
        {chosen ? (
          <Detail
            key={chosen.id}
            provider={chosen}
            stats={stats}
            problem={trouble(chosen, order.includes(chosen.id))}
            onBack={() => setPicked(null)}
          />
        ) : null}
        <Ledger
          {...shell}
          byId={byId}
          away={Boolean(chosen && desk?.wide)}
          rows={
            desk?.wide && size
              ? Math.max(
                  3,
                  Math.floor(
                    (Math.max(
                      desk.height * 1.5,
                      desk.height + desk.down * (slots - 1),
                    ) +
                      HEAD -
                      242) /
                      54,
                  ),
                )
              : 6
          }
          onPoint={setPointed}
        />
      </main>
    </div>
  );
}

function Picker({
  value,
  onPick,
  refused,
}: { value: string; onPick: (id: string) => void; refused: boolean }) {
  const root = useRef<HTMLFieldSetElement>(null);
  const [thumb, setThumb] = useState<CSSProperties>({ opacity: 0 });
  useLayoutEffect(() => {
    const place = () => {
      const on = root.current?.querySelector<HTMLElement>(
        `[data-id="${value}"]`,
      );
      if (on)
        setThumb({
          width: on.offsetWidth,
          transform: `translateX(${on.offsetLeft}px)`,
        });
    };
    place();
    document.fonts.ready.then(place);
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [value]);
  return (
    <div className="picker">
      <fieldset ref={root}>
        <legend className="sr">How Sendpool picks a card</legend>
        <i style={thumb} />
        {Object.entries(STRATEGY).map(([id, [name, summary]]) => (
          <button
            key={id}
            type="button"
            data-id={id}
            title={summary}
            aria-pressed={id === value}
            onClick={() => onPick(id)}
          >
            {name}
          </button>
        ))}
      </fieldset>
      {refused ? <p role="alert">Couldn't switch. Try again.</p> : null}
    </div>
  );
}

function Stack({
  desk,
  wanted,
  live,
  byId,
  out,
  pointed,
  turns,
  onPick,
}: {
  desk: Desk;
  wanted: string[];
  live: string[];
  byId: Map<string, ProviderRecord>;
  out: string | null;
  pointed: string | null;
  turns: boolean;
  onPick: (id: string) => void;
}) {
  const root = useRef<HTMLUListElement>(null);
  const [shown, setShown] = useState(wanted);
  const [busy, setBusy] = useState(false);
  const running = useRef<Animation[]>([]);
  const before = useRef<string[] | null>(null);
  const backAt = useRef(0);
  const { wide } = desk;

  // A card that is out keeps its place. On a phone there is no room beside the
  // stack, so it goes on top instead.
  const goal = !out
    ? wanted
    : wide
      ? shown
      : [out, ...wanted.filter((id) => id !== out)];
  const goalKey = goal.join("\n");
  const wasOut = useRef(out);
  if (wasOut.current && !out && wide) backAt.current = performance.now() + 420;
  wasOut.current = out;

  // biome-ignore lint/correctness/useExhaustiveDependencies: goalKey stands for goal
  useEffect(() => {
    if (same(goal, shown)) return;
    if (busy) {
      // Hurry the shuffle in progress, then start the new one from rest.
      for (const animation of running.current) animation.updatePlaybackRate(3);
      return;
    }
    const wait = calm() ? 0 : Math.max(0, backAt.current - performance.now());
    const timer = setTimeout(() => setShown(goal), wait);
    return () => clearTimeout(timer);
  }, [goalKey, shown, busy]);

  const cards = shown.filter((id) => byId.has(id));
  const resting = cards.findIndex((id) => !live.includes(id));
  const slot = (index: number) => ({
    x: index * desk.right,
    y:
      index * desk.down +
      (resting > 0 && index >= resting && !(out && !wide) ? desk.gap : 0),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per new order
  useLayoutEffect(() => {
    const old = before.current;
    before.current = cards;
    if (!root.current || calm() || (old && same(old, cards))) return;
    const card = (id: string) =>
      root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    const at = (x: number, y: number, size = 1) =>
      `translate3d(${x}px, ${y}px, 0) scale(${size})`;
    const list: Animation[] = [];

    if (!old) {
      // A squared-up deck slides open.
      cards.forEach((id, index) => {
        const to = slot(index);
        const play = card(id)?.animate(
          [{ transform: at(0, 0) }, { transform: at(to.x, to.y) }],
          {
            duration: 760,
            delay: 120,
            easing: "cubic-bezier(.3,1.12,.4,1)",
            fill: "backwards",
          },
        );
        if (play) list.push(play);
      });
    } else {
      const { movers, layer } = planShuffle(old, cards);
      const leg = Math.min(330, Math.max(170, 1700 / (movers.length + 1)));
      const total = leg * (movers.length + 1);
      const clear =
        (Math.max(old.length, cards.length) - 1) * desk.right + desk.width + 28;
      cards.forEach((id, index) => {
        const element = card(id);
        if (!element) return;
        const to = slot(index);
        const from = old.includes(id) ? slot(old.indexOf(id)) : null;
        const [under = 0, over = 0] = layer.get(id) ?? [];
        const turn = movers.indexOf(id);
        if (turn < 0) {
          list.push(
            element.animate(
              [
                { transform: at(from?.x ?? to.x, from?.y ?? to.y) },
                { transform: at(to.x, to.y) },
              ],
              { duration: total, easing: "cubic-bezier(.6,0,.2,1)" },
            ),
          );
        } else {
          const start = turn * leg;
          const y = ((from?.y ?? to.y) + to.y) / 2;
          // Out along its own layer, clear of every card, then back in at its new one.
          list.push(
            element.animate(
              [
                {
                  transform: from ? at(from.x, from.y) : at(clear, y),
                  easing: "cubic-bezier(.45,0,.3,1)",
                },
                {
                  offset: 0.48,
                  transform: at(clear, y, 1.015),
                  easing: "linear",
                },
                {
                  offset: 0.52,
                  transform: at(clear, y, 1.015),
                  easing: "cubic-bezier(.4,0,.2,1)",
                },
                { transform: at(to.x, to.y) },
              ],
              { duration: leg * 2, delay: start, fill: "both" },
            ),
          );
          const lift = element
            .querySelector(".lift")
            ?.animate(
              [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }],
              { duration: leg * 2, delay: start },
            );
          if (lift) list.push(lift);
        }
        const swap = turn < 0 ? 0.5 : ((turn + 1) * leg) / total;
        list.push(
          element.animate(
            [
              { zIndex: under, easing: "step-end" },
              { zIndex: over, offset: swap, easing: "step-end" },
              { zIndex: over },
            ],
            { duration: total, fill: "both" },
          ),
        );
      });
    }
    running.current = list;
    setBusy(true);
    const rest = () => {
      if (running.current !== list) return;
      for (const animation of list) animation.cancel();
      running.current = [];
      setBusy(false);
    };
    Promise.allSettled(list.map((animation) => animation.finished)).then(rest);
  }, [cards.join("\n")]);

  if (!cards.length)
    return (
      <div className="stack">
        <button type="button" className="slot first" style={{ zIndex: 0 }}>
          <Icon name="plus" />
          Connect your first service
        </button>
      </div>
    );
  return (
    <div className="stack">
      <ul ref={root}>
        {cards.map((id, index) => {
          const provider = byId.get(id) as ProviderRecord;
          const isOut = wide && out === id && !busy;
          const { x, y } = isOut
            ? { x: desk.room - desk.side, y: 0 }
            : slot(index);
          const problem = trouble(provider, live.includes(id));
          const next = live[0] === id;
          return (
            <li
              key={id}
              data-id={id}
              className={[
                "card",
                index === 0 ? "front" : "",
                isOut ? "out" : "",
                live.includes(id) ? "" : "resting",
                pointed === id && !busy ? "pointed" : "",
              ].join(" ")}
              style={{
                zIndex: cards.length - index,
                transform: `translate3d(${x}px, ${y}px, 0)`,
              }}
            >
              <span className="lift" />
              <button
                type="button"
                aria-expanded={out === id}
                onClick={() => {
                  if (!busy) onPick(id);
                }}
              >
                <Face
                  provider={provider}
                  problem={problem}
                  note={next ? (turns ? "Next turn" : "Pays next") : ""}
                />
              </button>
            </li>
          );
        })}
      </ul>
      {cards.length < 3 ? (
        <button
          type="button"
          className="slot"
          style={{
            zIndex: 0,
            transform: `translate(${slot(cards.length).x}px, ${slot(cards.length).y}px)`,
          }}
        >
          <span>
            <Icon name="plus" />
            Add a fallback
          </span>
        </button>
      ) : null}
    </div>
  );
}

const percent = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(part === whole ? 0 : 1)}%` : "–";

function Ledger({
  overview,
  stats,
  savings,
  byId,
  away,
  rows,
  onPoint,
}: Shell & {
  byId: Map<string, ProviderRecord>;
  away: boolean;
  rows: number;
  onPoint: (id: string | null) => void;
}) {
  const month = totals(stats, 29);
  const delivered = Math.min(month.delivered, month.sent);
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const baseline = byId.get(savings?.baselineProvider ?? "");
  return (
    <div className={away ? "ledger away" : "ledger"} inert={away}>
      <section className="money" aria-label="Last 30 days">
        <div className="saved">
          <h2>Saved in 30 days</h2>
          <p className="big">
            {priced > 0 && savings?.saved != null ? usd(savings.saved) : "–"}
          </p>
          <p>
            {savings && priced > 0
              ? `${usd(Number(savings.spent.toFixed(2)))} spent`
              : "No prices yet"}
          </p>
          {savings?.baseline != null && baseline && priced > 0 ? (
            <p>
              {usd(Number(savings.baseline.toFixed(2)))} on {baseline.name}{" "}
              alone
            </p>
          ) : null}
        </div>
        <div className="volume">
          <Bars stats={stats} />
          <dl>
            <div>
              <dt>Sent</dt>
              <dd>{full(month.sent)}</dd>
            </div>
            <div className="delivered">
              <dt>Delivered</dt>
              <dd>{percent(delivered, month.sent)}</dd>
            </div>
            <div className="failed">
              <dt title="Tries a service turned down">Failed</dt>
              <dd>{full(month.failed)}</dd>
            </div>
          </dl>
        </div>
      </section>
      <section className="receipt" aria-label="Latest sends">
        <div>
          <h2>Latest sends</h2>
          {overview.sends.length ? (
            <ul>
              {overview.sends.slice(0, rows).map((send) => {
                const declined = send.attempts.filter(
                  (attempt) => attempt.provider !== send.provider,
                );
                const names = declined.map(
                  (attempt) =>
                    byId.get(attempt.provider)?.name ?? attempt.provider,
                );
                const payer = send.provider
                  ? (byId.get(send.provider)?.name ?? send.provider)
                  : null;
                return (
                  <li
                    key={send.id}
                    onPointerEnter={() => onPoint(send.provider)}
                    onPointerLeave={() => onPoint(null)}
                  >
                    <span className="payers">
                      {declined.slice(0, 2).map((attempt) => (
                        <Mini
                          key={attempt.provider}
                          id={attempt.provider}
                          provider={byId.get(attempt.provider)}
                          declined
                        />
                      ))}
                      {send.provider ? (
                        <Mini
                          id={send.provider}
                          provider={byId.get(send.provider)}
                        />
                      ) : null}
                    </span>
                    <span className="what">
                      <b>{send.subject || "No subject"}</b>
                      <span>
                        {names.length ? (
                          <em>
                            {names.join(" and ")} declined
                            {payer ? `, ${payer} paid` : ""}
                          </em>
                        ) : (
                          send.to[0]
                        )}
                      </span>
                    </span>
                    <time dateTime={send.created_at}>
                      {ago(send.created_at)}
                    </time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Nothing sent yet</p>
          )}
        </div>
      </section>
    </div>
  );
}

const dayName = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function Bars({ stats, provider }: { stats: DailyStat[]; provider?: string }) {
  const days = useMemo(() => {
    const mine = provider
      ? stats.filter((stat) => stat.provider === provider)
      : stats;
    return Array.from({ length: 30 }, (_, index) => {
      const day = totals(mine, 29 - index, 29 - index);
      return {
        ...day,
        name: dayName.format(Date.now() - (29 - index) * 864e5),
      };
    });
  }, [stats, provider]);
  const most = Math.max(1, ...days.map((day) => day.sent + day.failed));
  return (
    <div className="bars" role="img" aria-label="Emails a day, last 30 days">
      {days.map((day) => (
        <span
          key={day.name}
          title={`${day.name}: ${full(day.sent)} sent, ${full(day.delivered)} delivered, ${full(day.failed)} failed`}
        >
          {day.failed ? (
            <i className="failed" style={{ flexGrow: day.failed }} />
          ) : null}
          <i
            className="sent"
            style={{ flexGrow: Math.max(0, day.sent - day.delivered) }}
          />
          <i className="delivered" style={{ flexGrow: day.delivered }} />
          <s style={{ flexGrow: most - day.sent - day.failed, order: -1 }} />
        </span>
      ))}
    </div>
  );
}

function Detail({
  provider,
  stats,
  problem,
  onBack,
}: {
  provider: ProviderRecord;
  stats: DailyStat[];
  problem: string | null;
  onBack: () => void;
}) {
  const month = totals(
    stats.filter((stat) => stat.provider === provider.id),
    29,
  );
  const { includedMonthly, monthlyLimit, dailyLimit, costPerThousand } =
    provider;
  const of = (used: number, limit: number | null | undefined) =>
    limit == null ? "No limit" : `of ${full(limit)}`;
  const facts: [string, string, string][] = [
    ["Today", full(provider.dailyUsed), of(provider.dailyUsed, dailyLimit)],
    [
      "This month",
      full(provider.monthlyUsed),
      of(provider.monthlyUsed, monthlyLimit),
    ],
    [
      "Free each month",
      includedMonthly ? full(includedMonthly) : "None",
      includedMonthly
        ? `${full(Math.max(0, includedMonthly - provider.monthlyUsed))} left`
        : "",
    ],
    [
      "Price",
      costPerThousand == null
        ? "Not set"
        : costPerThousand === 0
          ? "Free"
          : usd(costPerThousand),
      costPerThousand ? "per 1,000" : "",
    ],
  ];
  return (
    <section className="detail" aria-label={provider.name}>
      <button type="button" className="back" onClick={onBack}>
        Put back
      </button>
      <div className="facts">
        {problem ? (
          <p className="wrong">
            <b>{problem}</b>
            {provider.lastError ? <span>{provider.lastError}</span> : null}
          </p>
        ) : null}
        <dl>
          {facts.map(([name, value, extra]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {value} {extra ? <small>{extra}</small> : null}
              </dd>
            </div>
          ))}
        </dl>
        <div className="record">
          <p>
            <b>{percent(month.sent, month.sent + month.failed)}</b> accepted in
            30 days
          </p>
          <Bars stats={stats} provider={provider.id} />
        </div>
      </div>
    </section>
  );
}
