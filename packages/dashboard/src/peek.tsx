import {
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type DailyStat, type ProviderRecord, seedOf } from "./api.ts";
import { Line, totals } from "./charts.tsx";
import { Avatar } from "./logos.tsx";
import { Badge, serviceState } from "./status.tsx";
import { Price } from "./table.tsx";
import { Icon, full } from "./ui.tsx";

const WIDTH = 320;

/**
 * A card with a service's main facts while a mouse rests on its name. It only
 * repeats what the service's own page says, so keys and fingers miss nothing.
 */
export function usePeek(stats: DailyStat[]) {
  const [open, setOpen] = useState<[ProviderRecord, CSSProperties] | null>(
    null,
  );
  const timer = useRef(0);
  const card = useRef<HTMLDivElement>(null);
  const later = (task: () => void, wait: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(task, wait);
  };
  const close = () => later(() => setOpen(null), 120);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    card.current?.showPopover();
    const gone = () => setOpen(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") gone();
    };
    addEventListener("keydown", onKey);
    addEventListener("scroll", gone, true);
    addEventListener("hashchange", gone);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("scroll", gone, true);
      removeEventListener("hashchange", gone);
    };
  }, [open]);

  /** What the name of a service needs to open its card. */
  const over = (provider: ProviderRecord) => ({
    "data-peek": "",
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== "mouse") return;
      const box = event.currentTarget.getBoundingClientRect();
      const left = Math.max(8, Math.min(box.left - 40, innerWidth - WIDTH - 8));
      const place: CSSProperties =
        innerHeight - box.bottom > 300
          ? { left, top: box.bottom + 8 }
          : { left, bottom: innerHeight - box.top + 8 };
      later(() => setOpen([provider, place]), open ? 60 : 320);
    },
    onPointerLeave: close,
  });
  const peek = open
    ? createPortal(
        <div
          ref={card}
          popover="manual"
          className="peek"
          style={open[1]}
          aria-hidden="true"
          onPointerEnter={() => clearTimeout(timer.current)}
          onPointerLeave={close}
        >
          <Card provider={open[0]} stats={stats} />
        </div>,
        document.body,
      )
    : null;
  return [peek, over] as const;
}

function Card({
  provider,
  stats,
}: { provider: ProviderRecord; stats: DailyStat[] }) {
  const mine = stats.filter((stat) => stat.provider === provider.id);
  const { sent, failed } = totals(mine, 29);
  const [state, tone] = serviceState(provider);
  const included = provider.includedMonthly ?? 0;
  const { dailyUsed, dailyLimit } = provider;
  return (
    <>
      <header>
        <Avatar name={provider.name} seed={seedOf(provider)} />
        <strong className="cut">{provider.name}</strong>
        <Badge tone={tone}>{state}</Badge>
      </header>
      <ul>
        {provider.lastError ? (
          <li>
            <Icon name="warn" />
            <span>{provider.lastError}</span>
          </li>
        ) : null}
        <li>
          <Icon name="coin" />
          <span>
            <Price provider={provider} />
          </span>
        </li>
        {included ? (
          <li>
            <Icon name="mail" />
            <span>
              <b>{full(Math.max(0, included - provider.monthlyUsed))}</b> free
              left this month
            </span>
          </li>
        ) : null}
        <li>
          <Icon name="clock" />
          <span>
            <b>{full(dailyUsed)}</b>
            {dailyLimit === null ? "" : ` of ${full(dailyLimit)}`} sent today
          </span>
        </li>
      </ul>
      <footer>
        <span>Sent in 30 days</span>
        <b>{full(sent)}</b>
        {sent + failed ? (
          <em>
            {((sent / (sent + failed)) * 100).toFixed(failed ? 1 : 0)}% accepted
          </em>
        ) : null}
        <Line stats={mine} />
      </footer>
    </>
  );
}
