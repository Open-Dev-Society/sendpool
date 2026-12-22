import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { marginalPrice } from "../../../../core/src/price.ts";
import type { Shell } from "../../App.tsx";
import {
  type ProviderRecord,
  type SendRecord,
  api,
  clearKey,
  seedOf,
} from "../../api.ts";
import { totals } from "../../charts.tsx";
import { STRATEGY } from "../../forms.tsx";
import { isCooling, nextInLine } from "../../routing.ts";
import { ago, full, short, usd } from "../../ui.tsx";
import { Mark, brandOf } from "../marks.tsx";
import { type Beam, MAX_BEAMS, createLight, lightOf } from "./light.ts";
import "./night.css";

const PAGES = [
  ["", "Overview"],
  ["providers", "Services"],
  ["sends", "Sends"],
  ["routes", "Routes"],
  ["suppressions", "Suppressions"],
  ["webhooks", "Webhooks"],
] as const;

/** More than this and the beams stop being tellable apart. */
const SHOWN = 12;

type Service = {
  provider: ProviderRecord;
  state: "next" | "reserve" | "failing" | "off";
  share: number;
  sent: number;
};

function servicesOf({ overview, stats }: Shell): Service[] {
  const { order } = nextInLine(overview);
  const place = (id: string) => (order.indexOf(id) + 1 || 1e6) as number;
  const sent = new Map(
    overview.providers.map((provider) => [
      provider.id,
      totals(
        stats.filter((stat) => stat.provider === provider.id),
        29,
      ).sent,
    ]),
  );
  const all = [...sent.values()].reduce((sum, value) => sum + value, 0);
  const next = order.find((id) => {
    const provider = overview.providers.find((item) => item.id === id);
    return provider && !provider.lastError;
  });
  return [...overview.providers]
    .sort((a, b) => place(a.id) - place(b.id) || a.priority - b.priority)
    .map((provider) => {
      const count = sent.get(provider.id) ?? 0;
      return {
        provider,
        sent: count,
        share: all ? count / all : 1 / overview.providers.length,
        state: !provider.enabled
          ? "off"
          : provider.lastError || isCooling(provider)
            ? "failing"
            : provider.id === (next ?? order[0])
              ? "next"
              : order.includes(provider.id)
                ? "reserve"
                : "off",
      };
    });
}

/** The colour of a service with no free logo: its own, or white if that is black. */
const inkOf = (provider: ProviderRecord) => {
  const [r, g, b] = lightOf(brandOf(seedOf(provider))).map((c) =>
    Math.round(255 * Math.min(1, c) ** (1 / 2.2)),
  );
  return `rgb(${r} ${g} ${b})`;
};

export default function Night(shell: Shell) {
  const all = servicesOf(shell);
  const services = all.slice(0, SHOWN);
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef("");
  useLightShow(root, services, focus);
  return (
    <div className="night" ref={root}>
      <canvas />
      <Top {...shell} />
      <main tabIndex={-1}>
        <h1 className="sr">Overview</h1>
        <Money {...shell} />
        <div className="ends" aria-hidden="true">
          {services.map(({ provider, state }) => (
            <span
              className={state}
              key={provider.id}
              data-end={provider.id}
              style={{ color: inkOf(provider) }}
            >
              <Mark id={seedOf(provider)} name={provider.name} />
            </span>
          ))}
        </div>
        {services.length ? <Picker {...shell} /> : null}
        <section className="services" aria-label="Services, in the order tried">
          {services.length ? (
            <ol>
              {services.map((service) => (
                <Row
                  key={service.provider.id}
                  {...service}
                  onFocus={(on) => {
                    focus.current = on ? service.provider.id : "";
                  }}
                />
              ))}
            </ol>
          ) : (
            <div className="none">
              <h2>Nowhere to send yet</h2>
              <button type="button" className="solid">
                Connect a service
              </button>
            </div>
          )}
          {all.length > SHOWN ? (
            <a className="more" href="#/providers">
              {all.length - SHOWN} more
            </a>
          ) : null}
        </section>
        <Volume {...shell} />
        <Latest {...shell} />
      </main>
    </div>
  );
}

function Top({ overview }: Shell) {
  const links = PAGES.map(([id, name]) => (
    <a key={id} href={`#/${id}`} aria-current={id ? undefined : "page"}>
      {name}
    </a>
  ));
  return (
    <header className="top">
      <a className="brand" href="#/">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M1 12h7M14.5 10.5 22 5M14.5 12H23M14.5 13.5 22 19" />
          <rect x="8.6" y="2.5" width="4.4" height="19" rx="1.6" />
        </svg>
        Sendpool
      </a>
      <nav aria-label="Pages">{links}</nav>
      <button type="button" className="solid connect">
        Connect service
      </button>
      <button
        type="button"
        className="plain burger"
        popoverTarget="night-pages"
      >
        Menu
      </button>
      <div id="night-pages" popover="auto" className="sheet">
        <nav aria-label="All pages">{links}</nav>
        <button type="button" className="solid">
          Connect service
        </button>
      </div>
      <button
        type="button"
        className="account"
        popoverTarget="night-account"
        aria-label="Account"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8.6" r="3.6" />
          <path d="M4.8 20a7.3 7.3 0 0 1 14.4 0" />
        </svg>
      </button>
      <div id="night-account" popover="auto" className="sheet small">
        <p>Sendpool {overview.version}</p>
        <button
          type="button"
          className="plain"
          onClick={() => {
            clearKey();
            location.reload();
          }}
        >
          Forget API key
        </button>
      </div>
    </header>
  );
}

function Money({ savings }: Shell) {
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const saved = priced ? (savings?.saved ?? null) : null;
  return (
    <section className="money" aria-label="Money, last 30 days">
      {saved === null ? (
        <p className="saved unknown">
          {savings?.emails && !priced ? "No prices yet" : "Nothing saved yet"}
        </p>
      ) : (
        <p className="saved">
          <b>{usd(Math.abs(saved))}</b> {saved < 0 ? "extra" : "saved"}
        </p>
      )}
      {savings && priced ? (
        <p className="spent">
          <b>{usd(savings.spent)}</b> spent
        </p>
      ) : null}
    </section>
  );
}

function Picker({ overview, run }: Shell) {
  const { strategy } = nextInLine(overview);
  const [asked, setAsked] = useState("");
  const [failed, setFailed] = useState(false);
  const route = overview.routes.find((item) => item.isDefault);
  const active = asked || strategy;
  const pick = async (id: string) => {
    setAsked(id);
    setFailed(false);
    const worked = await run(() =>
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
    setAsked("");
    setFailed(!worked);
  };
  return (
    <fieldset className="pick">
      <legend className="sr">How a service is picked</legend>
      {Object.entries(STRATEGY).map(([id, [name, summary]]) => (
        <button
          type="button"
          key={id}
          title={summary}
          aria-pressed={active === id}
          onClick={() => active !== id && pick(id)}
        >
          {name}
        </button>
      ))}
      {failed ? <p role="alert">That didn't save. Try again.</p> : null}
    </fieldset>
  );
}

function Row({
  provider,
  state,
  share,
  sent,
  onFocus,
}: Service & { onFocus: (on: boolean) => void }) {
  const left = Math.max(
    0,
    (provider.includedMonthly ?? 0) - provider.monthlyUsed,
  );
  const now = marginalPrice(
    { ...provider, includedMonthly: provider.includedMonthly ?? null },
    1,
  );
  const rate =
    provider.costPerThousand === null
      ? null
      : `${usd(provider.costPerThousand)} per 1,000`;
  const free = left > 0 || now.micros === 0;
  return (
    <li
      data-row={provider.id}
      className={state}
      onPointerEnter={() => onFocus(true)}
      onPointerLeave={() => onFocus(false)}
    >
      <span className="who">
        <span className="tile" style={{ color: inkOf(provider) }}>
          <Mark id={seedOf(provider)} name={provider.name} />
        </span>
        <span className="name">
          <b title={provider.name}>{provider.name}</b>
          <small
            title={`${full(sent)} sent in 30 days${provider.lastError ? `. ${provider.lastError}` : ""}`}
          >
            {state === "failing" ? (
              <em>{provider.lastError ?? "Resting after a failure"}</em>
            ) : state === "off" ? (
              "Not in use"
            ) : (
              <>
                {state === "next" ? <strong>Next</strong> : null}
                {(share * 100).toFixed(share < 0.01 && share > 0 ? 1 : 0)}% of
                sends
              </>
            )}
          </small>
        </span>
      </span>
      <span className="cost">
        <b>
          {left > 0
            ? `${full(left)} free`
            : free
              ? "Free"
              : (rate ?? "No price yet")}
        </b>
        <small>
          {left > 0 ? (rate ? `then ${rate}` : "then no price") : null}
        </small>
      </span>
    </li>
  );
}

function Volume({ stats }: Shell) {
  const month = totals(stats, 29);
  const days = useMemo(
    () =>
      Array.from({ length: 30 }, (_, index) => {
        const day = totals(stats, 29 - index, 29 - index);
        return { ago: 29 - index, sent: day.sent, failed: day.failed };
      }),
    [stats],
  );
  const top = Math.max(1, ...days.map((day) => day.sent + day.failed));
  return (
    <section className="volume" aria-label="Volume, last 30 days">
      <p>
        <span>
          <b>{full(month.sent)}</b> sent
        </span>
        <span>
          <b>{full(month.delivered)}</b> delivered
        </span>
        <span className={month.failed ? "bad" : ""}>
          <b>{full(month.failed)}</b> failed tries
        </span>
      </p>
      {month.sent + month.failed > 0 ? (
        <>
          {" "}
          <div className="days">
            {days.map((day) => (
              <span
                key={day.ago}
                role="img"
                aria-label={`${day.ago ? `${day.ago} days ago` : "Today"}: ${day.sent} sent, ${day.failed} failed`}
                title={`${day.sent} sent, ${day.failed} failed`}
              >
                <i
                  className="bad"
                  style={{ height: `${(day.failed / top) * 100}%` }}
                />
                <i style={{ height: `${(day.sent / top) * 100}%` }} />
              </span>
            ))}
          </div>
          <p className="scale">
            <span>30 days ago</span>
            <span>Today</span>
          </p>
        </>
      ) : null}{" "}
    </section>
  );
}

const missed = (send: SendRecord) =>
  send.attempts.find((attempt) => attempt.status === "failed");

function Latest({ overview }: Shell) {
  const [older, setOlder] = useState<SendRecord[]>([]);
  // The overview carries eight sends. The last failover may be further back.
  const needed =
    overview.sends.length > 0 && !overview.sends.slice(0, 4).some(missed);
  useEffect(() => {
    if (!needed) return;
    let gone = false;
    api<{ data: SendRecord[] }>("/emails?limit=100")
      .then(({ data }) => !gone && setOlder(data))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [needed]);
  const recent = overview.sends.slice(0, 4);
  const failover = needed ? older.find((send) => missed(send)) : undefined;
  const sends = failover ? [...recent.slice(0, 3), failover] : recent;
  const named = (id: string | null) =>
    overview.providers.find((provider) => provider.id === id);
  const mark = (id: string | null, className = "") => {
    const provider = named(id);
    return (
      <span
        className={`via ${className}`}
        title={provider?.name ?? id ?? ""}
        style={provider ? { color: inkOf(provider) } : undefined}
      >
        <Mark
          id={provider ? seedOf(provider) : ""}
          name={provider?.name ?? id ?? "?"}
        />
      </span>
    );
  };
  return (
    <section className="latest" aria-label="Latest sends">
      {sends.length ? (
        <ul>
          {sends.map((send) => {
            const miss = missed(send);
            const by = named(send.provider)?.name ?? send.provider;
            return (
              <li key={send.id}>
                <span className="vias">
                  {miss ? mark(miss.provider, "missed") : null}
                  {send.provider ? mark(send.provider) : <i className="lost" />}
                </span>
                <b>{send.subject}</b>
                <span className={send.provider ? "to" : "to bad"}>
                  {!send.provider
                    ? (send.error ?? "Not sent")
                    : miss
                      ? `${named(miss.provider)?.name ?? miss.provider} failed, ${by} sent it`
                      : send.to[0]}
                </span>
                <time dateTime={send.created_at}>{ago(send.created_at)}</time>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">No sends yet</p>
      )}
    </section>
  );
}

/* ---------- the light ---------- */

type Spring = { at: number; speed: number };

/** Critically damped: arrives without overshooting, like a mirror on a mount. */
function move(spring: Spring, to: number, dt: number, stiffness = 62): number {
  const pull = stiffness * (to - spring.at);
  spring.speed += (pull - 2 * Math.sqrt(stiffness) * spring.speed) * dt;
  spring.at += spring.speed * dt;
  return spring.at;
}

type Moving = { y: Spring; size: Spring; lit: Spring; end: Spring };

const LIT = { next: 1, reserve: 0.12, failing: 0, off: 0 } as const;
const spring = (at: number): Spring => ({ at, speed: 0 });

/** A dying lamp: mostly dark, with a few catches. 0 to 1 over its own cycle. */
const flicker = (t: number) =>
  t > 1.5
    ? 0
    : Math.max(0, Math.sin(t * 31) * Math.sin(t * 47 + 1)) * (1.3 - t * 0.8);

/**
 * One loop moves the rows and the light together, so a beam never loses the
 * service it is aimed at.
 */
function useLightShow(
  root: RefObject<HTMLDivElement | null>,
  services: Service[],
  focus: RefObject<string>,
) {
  const latest = useRef(services);
  latest.current = services;
  const redraw = useRef(() => {});
  // Without motion there is no loop, so new data repaints the page here.
  useLayoutEffect(() => redraw.current());

  useLayoutEffect(() => {
    const page = root.current;
    const canvas = page?.querySelector("canvas");
    const list = page?.querySelector<HTMLElement>(".services");
    const strip = page?.querySelector<HTMLElement>(".ends");
    if (!page || !canvas || !list || !strip) return;
    const light = createLight(canvas);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const moving = new Map<string, Moving>();
    let box = measure();
    let frame = 0;
    let last = 0;
    let time = 0;
    let fresh = true;

    function measure() {
      const outer = (page as HTMLElement).getBoundingClientRect();
      const area = (list as HTMLElement).getBoundingClientRect();
      const ends = (strip as HTMLElement).getBoundingClientRect();
      const vertical = ends.height > 0;
      const view = (canvas as HTMLElement).getBoundingClientRect();
      return {
        vertical,
        width: view.width,
        height: view.height,
        area: {
          left: area.left - outer.left,
          top: area.top - outer.top,
          width: area.width,
          height: area.height,
        },
        ends: {
          left: ends.left - outer.left,
          top: ends.top - outer.top,
          width: ends.width,
        },
      };
    }

    const step = (dt: number) => {
      const now = latest.current;
      const n = now.length;
      const { vertical, area, ends } = box;
      const rowOf = new Map<string, HTMLElement>();
      for (const node of page.querySelectorAll<HTMLElement>("[data-row]"))
        rowOf.set(node.dataset.row ?? "", node);

      // The service that takes the next email gets the most room.
      const lead = vertical ? 1 : n > 6 ? 1.3 : 1.5;
      const slot = vertical
        ? 68
        : Math.min(112, area.height / Math.max(1, n - 1 + lead));
      const used = slot * (n - 1 + lead);
      const top = vertical ? 0 : (area.height - used) / 2;
      const tile = vertical ? 36 : Math.max(24, Math.min(46, slot * 0.52));
      page.style.setProperty("--tile", `${tile}px`);
      page.style.setProperty("--slot", `${slot}px`);
      page.classList.toggle("tight", !vertical && slot < 46);

      const gap = vertical ? Math.min(64, ends.width / Math.max(1, n)) : 0;
      const small = Math.min(40, gap - 6);
      if (vertical) page.style.setProperty("--end", `${small}px`);
      const lit = now.findIndex((service) => service.state === "next");
      const big = lit < 0 ? 0 : lit;

      const glass = vertical
        ? { x: ends.left + ends.width / 2, y: ends.top - 196 }
        : {
            x: Math.round(box.width * 0.36),
            y: area.top + area.height / 2,
          };
      const half = vertical
        ? { along: 15, across: 74 }
        : { along: 21, across: Math.min(176, area.height * 0.27) };
      const distance = vertical ? ends.top - glass.y : area.left - glass.x;

      let y = top;
      const places = now.map((service, index) => {
        const tall = index === big ? slot * lead : slot;
        const middle = y + tall / 2;
        y += tall;
        return {
          service,
          middle,
          size: index !== big || vertical ? 1 : slot < 46 ? 1.16 : 1.34,
        };
      });
      list.style.height = vertical && n ? `${used}px` : "";

      const beams: Beam[] = [];
      const aims = places.map(({ service, middle, size }, index) => {
        const { id } = service.provider;
        const end = (index - (n - 1) / 2) * gap;
        const own = moving.get(id) ?? {
          y: spring(middle),
          size: spring(size),
          lit: spring(LIT[service.state]),
          end: spring(end),
        };
        moving.set(id, own);
        const jump = fresh || dt === 0;
        if (jump) {
          own.y = spring(middle);
          own.size = spring(size);
          own.lit = spring(LIT[service.state]);
          own.end = spring(end);
        }
        move(own.y, middle, dt);
        move(own.size, size, dt);
        const looked = focus.current === id && service.state === "reserve";
        move(own.lit, looked ? 0.4 : LIT[service.state], dt, 40);
        move(own.end, end, dt);
        const row = rowOf.get(id);
        if (row) {
          row.style.transform = `translate3d(0,${own.y.at.toFixed(2)}px,0)`;
          row.style.setProperty("--size", own.size.at.toFixed(4));
          row.style.setProperty(
            "--lit",
            Math.max(0, Math.min(1, own.lit.at)).toFixed(3),
          );
        }
        return {
          service,
          own,
          v: vertical ? own.end.at : area.top + own.y.at - glass.y,
          reach: vertical ? small / 2 : (tile * own.size.at) / 2,
        };
      });
      if (vertical)
        for (const node of strip.querySelectorAll<HTMLElement>("[data-end]")) {
          const own = moving.get(node.dataset.end ?? "");
          if (own)
            node.style.transform = `translate3d(${own.end.at.toFixed(2)}px,0,0)`;
        }

      // An email every few seconds: in from the edge, through the glass, out.
      const speed = 1150;
      const from = -(vertical ? glass.y : glass.x) - 200;
      const cycle = 4.6;
      const age = still.matches ? 0 : time % cycle;
      const email = still.matches ? -1e5 : from + age * speed;
      const since = (email - distance) / speed;
      const landed = since > 0 ? Math.exp(-since * 3.2) : 0;

      aims.forEach(({ service, own, v, reach }, index) => {
        const rgb = lightOf(brandOf(seedOf(service.provider)));
        const share = Math.max(0.02, service.share);
        const scaled = (by: number): Beam["rgb"] => [
          rgb[0] * by,
          rgb[1] * by,
          rgb[2] * by,
        ];
        if (service.state === "failing") {
          // It tries, catches, and goes out before it gets there.
          const spark = still.matches ? 0.3 : flicker(time % 6.9);
          beams.push({
            v,
            rgb: scaled(0.1 + 0.7 * spark),
            share,
            reach,
            bend: 0,
            dies: 0.62,
            carries: 0,
          });
          // Its light bends to whoever is tried after it, or to the last one before.
          const after =
            aims.slice(index + 1).find((aim) => ready(aim.service)) ??
            aims
              .slice(0, index)
              .reverse()
              .find((aim) => ready(aim.service));
          if (after)
            beams.push({
              v: after.v,
              rgb: scaled(0.24 - 0.12 * Math.min(1, spark)),
              share: share * 0.7,
              reach: after.reach,
              bend: after.v - v,
              dies: 3,
              carries: 0,
            });
        } else if (own.lit.at > 0.004) {
          beams.push({
            v,
            rgb: scaled(own.lit.at),
            share,
            reach,
            bend: 0,
            dies: 3,
            carries: service.state === "next" ? 1 : 0,
          });
        }
      });
      if (n === 0)
        // Nowhere to go: straight through, and lost.
        beams.push({
          v: 0,
          rgb: [0.42, 0.4, 0.37],
          share: 1,
          reach: 40,
          bend: 0,
          dies: 0.95,
          carries: 1,
        });
      light?.draw({
        width: box.width,
        height: box.height,
        glass,
        half,
        vertical,
        distance,
        time,
        email,
        landed,
        beams: beams.slice(0, MAX_BEAMS),
      });
      fresh = false;
    };

    const tick = (at: number) => {
      const dt = last ? Math.min(0.033, (at - last) / 1000) : 1 / 60;
      last = at;
      time += dt;
      step(dt);
      frame = requestAnimationFrame(tick);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (still.matches) step(0);
      else frame = requestAnimationFrame(tick);
    };
    redraw.current = () => {
      if (still.matches) step(0);
    };
    const resized = new ResizeObserver(() => {
      box = measure();
      fresh = true;
      if (still.matches) step(0);
    });
    resized.observe(page);
    resized.observe(list);
    step(0);
    restart();
    still.addEventListener("change", restart);
    return () => {
      cancelAnimationFrame(frame);
      still.removeEventListener("change", restart);
      resized.disconnect();
      redraw.current = () => {};
    };
  }, [root, focus]);
}

const ready = (service: Service) =>
  service.state === "next" || service.state === "reserve";
