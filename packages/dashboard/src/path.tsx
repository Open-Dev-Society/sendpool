import { useLayoutEffect, useRef } from "react";
import { marginalPrice } from "../../core/src/price.ts";
import {
  type DailyStat,
  type Overview,
  type ProviderRecord,
  seedOf,
} from "./api.ts";
import { Health } from "./charts.tsx";
import { Avatar } from "./logos.tsx";
import { nextInLine } from "./routing.ts";
import { stateOf } from "./table.tsx";
import { Icon, full, short } from "./ui.tsx";

const SHOWN = 5;

/** The way an email goes: your app, the service that gets it, then the ones behind it. */
export function RoutePath({
  overview,
  stats,
  onConnect,
}: { overview: Overview; stats: DailyStat[]; onConnect: () => void }) {
  const { strategy, order } = nextInLine(overview);
  const place = (provider: ProviderRecord) => {
    const index = order.indexOf(provider.id);
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  const sorted = [...overview.providers].sort((a, b) =>
    place(a) === place(b) ? a.priority - b.priority : place(a) - place(b),
  );
  const shown = sorted.slice(0, SHOWN);
  const hidden = sorted.length - shown.length;
  const list = useGlide(shown.map((provider) => provider.id).join());
  return (
    <ol className="relay" ref={list}>
      <li className="cap">
        <span className="hop">
          <Icon name="code" />
          Your app
        </span>
      </li>
      {shown.map((provider) => {
        const position = order.indexOf(provider.id);
        const next = strategy === "round-robin" ? position >= 0 : !position;
        const note = noteOf(provider, position);
        return (
          <li
            key={provider.id}
            data-id={provider.id}
            className={next ? "next" : position < 0 ? "out" : undefined}
          >
            <a className="hop" href={`#/p/${encodeURIComponent(provider.id)}`}>
              <span className="who">
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <strong title={provider.name}>{provider.name}</strong>
                <Icon name="chevron" />
              </span>
              {next ? (
                <span className="sr">
                  {strategy === "round-robin" ? "Takes a turn" : "Next"}
                </span>
              ) : null}
              <Offer provider={provider} />
              {note ? (
                <small title={provider.lastError ?? undefined}>
                  <span className={`dot ${note[1]}`} />
                  <span className="cut">{note[0]}</span>
                </small>
              ) : null}
              <Health
                stats={stats.filter((stat) => stat.provider === provider.id)}
              />
            </a>
          </li>
        );
      })}
      <li className="cap add">
        {hidden > 0 ? (
          <a className="hop" href="#/providers">
            <Icon name="server" />
            {hidden} more
          </a>
        ) : (
          <button type="button" className="hop" onClick={onConnect}>
            <Icon name="plus" />
            <span>{sorted.length ? "Add another" : "Add a service"}</span>
          </button>
        )}
      </li>
    </ol>
  );
}

/** Only what keeps a service from being tried as usual. */
function noteOf(
  provider: ProviderRecord,
  position: number,
): [string, string] | null {
  const state = stateOf(provider);
  if (state[1] !== "good") return state;
  if (provider.kind === "mock") return ["Only for tests", "off"];
  if (position >= 0) return null;
  const { dailyLimit, dailyUsed, monthlyLimit, monthlyUsed } = provider;
  if (dailyLimit !== null && dailyUsed >= dailyLimit)
    return ["Daily limit reached", "warn"];
  if (monthlyLimit !== null && monthlyUsed >= monthlyLimit)
    return ["Monthly limit reached", "warn"];
  return ["Not in this route", "off"];
}

/** What the next email costs here: nothing while free ones are left. */
function Offer({ provider }: { provider: ProviderRecord }) {
  const included = provider.includedMonthly ?? 0;
  const left = Math.max(0, included - provider.monthlyUsed);
  const { micros } = marginalPrice(
    { ...provider, includedMonthly: included },
    1,
  );
  if (left > 0)
    return (
      <p>
        <b className="num">{(left < 1e6 ? full : short)(left)}</b> free left
      </p>
    );
  if (micros === null)
    return (
      <p>
        <u>Add price</u>
      </p>
    );
  if (micros === 0)
    return (
      <p>
        <b>Free</b>
      </p>
    );
  return (
    <p>
      <b className="num">${(provider.costPerThousand ?? 0).toFixed(2)}</b> per
      1,000
    </p>
  );
}

/** When the order changes, each service glides from where it was. */
function useGlide(order: string) {
  const list = useRef<HTMLOListElement>(null);
  const spots = useRef(new Map<string, [number, number]>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new order is what moves them
  useLayoutEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = new Map<string, [number, number]>();
    for (const item of list.current?.querySelectorAll<HTMLElement>(
      "[data-id]",
    ) ?? []) {
      const id = item.dataset.id ?? "";
      const [x, y] = [item.offsetLeft, item.offsetTop];
      const [oldX, oldY] = spots.current.get(id) ?? [x, y];
      now.set(id, [x, y]);
      if (!still && (oldX !== x || oldY !== y))
        item.animate(
          [{ translate: `${oldX - x}px ${oldY - y}px` }, { translate: "0" }],
          { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
    }
    spots.current = now;
  }, [order]);
  return list;
}
