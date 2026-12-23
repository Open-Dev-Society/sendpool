import { useLayoutEffect, useRef } from "react";
import {
  type DailyStat,
  type Overview,
  type ProviderRecord,
  seedOf,
} from "./api.ts";
import { Avatar } from "./logos.tsx";
import { usePeek } from "./peek.tsx";
import { nextInLine } from "./routing.ts";
import { type Tone, serviceState } from "./status.tsx";
import { Price } from "./table.tsx";
import { Icon, full, short } from "./ui.tsx";

const SHOWN = 6;

/** Who gets the next email, and who is behind them. The rail runs through the ones in use. */
export function RouteOrder({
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
  const [peek, over] = usePeek(stats);
  return (
    <>
      <ol className="order" ref={list}>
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
              <a href={`#/p/${encodeURIComponent(provider.id)}`}>
                <span className="rank" aria-hidden={position < 0 || undefined}>
                  {position < 0 ? "" : position + 1}
                </span>
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span>
                  <strong className="cut" {...over(provider)}>
                    {provider.name}
                  </strong>
                  {note ? (
                    <small
                      className={`cut ${note[1]}`}
                      title={provider.lastError ?? undefined}
                    >
                      {note[0]}
                    </small>
                  ) : next ? (
                    <small className="cut">
                      {strategy === "round-robin"
                        ? "Takes a turn"
                        : "Gets the next email"}
                    </small>
                  ) : null}
                </span>
                <span className="offer">
                  <Offer provider={provider} />
                </span>
              </a>
            </li>
          );
        })}
        <li className="add">
          {hidden > 0 ? (
            <a href="#/providers">
              <span className="rank">
                <Icon name="right" />
              </span>
              {hidden} more
            </a>
          ) : (
            <button type="button" onClick={onConnect}>
              <span className="rank">
                <Icon name="plus" />
              </span>
              {sorted.length ? "Add another" : "Add a service"}
            </button>
          )}
        </li>
      </ol>
      {peek}
    </>
  );
}

/** Only what keeps a service from being tried as usual. */
function noteOf(
  provider: ProviderRecord,
  position: number,
): [string, Tone] | null {
  const state = serviceState(provider);
  if (state[1] !== "good") return state;
  if (provider.kind === "mock") return ["Only for tests", "off"];
  return position >= 0 ? null : ["Not in this route", "off"];
}

/** Free emails while there are any, then the price. */
function Offer({ provider }: { provider: ProviderRecord }) {
  const left = Math.max(
    0,
    (provider.includedMonthly ?? 0) - provider.monthlyUsed,
  );
  if (left <= 0) return <Price provider={provider} />;
  return (
    <>
      <b>{(left < 1e6 ? full : short)(left)}</b> free left
    </>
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
          { duration: 300, easing: "ease-out" },
        );
    }
    spots.current = now;
  }, [order]);
  return list;
}
