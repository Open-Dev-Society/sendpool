import { type CSSProperties, useState } from "react";
import type { DailyStat } from "./api.ts";
import { GLYPHS } from "./digits.tsx";
import { full, short } from "./ui.tsx";

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

export type Totals = {
  sent: number;
  failed: number;
  delivered: number;
  bounced: number;
};

/** Adds up stats between two ages in days. `from` is the older edge, inclusive. */
export function totals(stats: DailyStat[], from: number, to = 0): Totals {
  const first = iso(Date.now() - from * DAY);
  const last = iso(Date.now() - to * DAY);
  const sum = { sent: 0, failed: 0, delivered: 0, bounced: 0 };
  for (const stat of stats) {
    if (stat.date < first || stat.date > last) continue;
    sum.sent += stat.sent;
    sum.failed += stat.failed;
    sum.delivered += stat.delivered;
    sum.bounced += stat.bounced;
  }
  return sum;
}

const shortDay = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function niceStep(max: number): number {
  const raw = Math.max(1, max / 3);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((n) => n * power >= raw) ?? 10;
  return Math.ceil(step * power);
}

const SERIES = [
  ["delivered", "Delivered", undefined],
  [
    "accepted",
    "Accepted",
    "The service took the email but has not confirmed delivery",
  ],
  ["failed", "Failed", undefined],
] as const;
type Series = (typeof SERIES)[number][0];

/** What a bar is printed with: two digits a line, brightest at its top. */
const PRINT = Array.from(
  { length: 160 },
  (_, line) =>
    `${GLYPHS[Math.max(2, 11 - Math.floor(line / 5))]}${GLYPHS[Math.max(1, 10 - Math.floor((line + 2) / 5))]}`,
).join(" ");

/** One stacked bar per day: delivered, accepted without confirmation, failed. */
export function Volume({
  stats,
  days = 30,
}: { stats: DailyStat[]; days?: number }) {
  const [hidden, setHidden] = useState<Series[]>([]);
  const bars = Array.from({ length: days }, (_, index) => {
    const back = days - 1 - index;
    const sum = totals(stats, back, back);
    const delivered = Math.min(sum.delivered, sum.sent);
    const count = {
      delivered,
      accepted: Math.max(0, sum.sent - delivered - sum.bounced),
      failed: sum.failed + sum.bounced,
    };
    // Failed stands on the axis, then accepted, then delivered.
    let total = 0;
    const parts = (["failed", "accepted", "delivered"] as const)
      .filter((part) => count[part] > 0 && !hidden.includes(part))
      .map((part) => {
        const from = total;
        total += count[part];
        return { part, from, value: count[part] };
      });
    return {
      name: shortDay.format(Date.now() - back * DAY),
      count,
      parts,
      total,
    };
  });
  const step = niceStep(Math.max(...bars.map((bar) => bar.total)));
  const top = step * 3;
  const labels = [0, 1, 2, 3].map((tick) => short(tick * step));
  const widest = Math.max(...labels.map((label) => label.length));
  return (
    <section className="volume">
      <header>
        <h2>Volume</h2>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset can't be laid out in the header */}
        <div className="legend" role="group" aria-label="Show in the chart">
          {SERIES.map(([id, name, hint]) => (
            <button
              key={id}
              type="button"
              className={id}
              title={hint}
              aria-pressed={!hidden.includes(id)}
              onClick={() =>
                setHidden((now) =>
                  now.includes(id)
                    ? now.filter((item) => item !== id)
                    : [...now, id],
                )
              }
            >
              <i />
              {name}
            </button>
          ))}
        </div>
      </header>
      <figure style={{ "--axis": `${widest}ch` } as CSSProperties}>
        <div className="plot">
          {labels.map((label, tick) => (
            <div
              key={label}
              className="tick"
              style={{ bottom: `${(tick / 3) * 100}%` }}
            >
              <span>{label}</span>
            </div>
          ))}
          <div className="bars">
            {bars.map((bar) => (
              <div
                key={bar.name}
                className="day"
                role="img"
                aria-label={`${bar.name}: ${bar.count.delivered} delivered, ${bar.count.accepted} accepted, ${bar.count.failed} failed`}
              >
                {bar.total === 0 ? <span className="zero">0</span> : null}
                {bar.parts.map(({ part, from, value }) => (
                  <span
                    key={part}
                    className={`bar-part ${part}`}
                    style={{
                      bottom: `calc(${(from / top) * 100}% + 1px)`,
                      height: `calc(${(value / top) * 100}% - 2px)`,
                    }}
                  >
                    {PRINT}
                  </span>
                ))}
                <span className="tip">
                  <b>{bar.name}</b>
                  {SERIES.map(([id, name]) => (
                    <span key={id} className={id}>
                      <i /> {name} <b>{full(bar.count[id])}</b>
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
        <figcaption>
          {[0, 1, 2, 3, 4].map((mark) => (
            <span key={mark}>
              {bars[Math.round((mark / 4) * (days - 1))]?.name}
            </span>
          ))}
        </figcaption>
      </figure>
    </section>
  );
}

/** Thirty ticks, one per day, like an uptime strip. */
export function Health({ stats }: { stats: DailyStat[] }) {
  const { sent, failed } = totals(stats, 29);
  const rate = sent + failed ? (sent / (sent + failed)) * 100 : null;
  const label =
    rate === null ? "None" : `${rate.toFixed(rate === 100 ? 0 : 1)}%`;
  return (
    <span
      className="health"
      data-label="Health"
      role="img"
      aria-label={
        rate === null
          ? "No traffic in 30 days"
          : `${label} of tries accepted in 30 days`
      }
      title="Share of tries this service accepted, one tick per day"
    >
      <span>
        {Array.from({ length: 30 }, (_, index) => {
          const back = 29 - index;
          const day = totals(stats, back, back);
          const share = day.failed / (day.sent + day.failed || 1);
          return (
            <i
              key={back}
              className={
                day.sent + day.failed === 0
                  ? ""
                  : share >= 0.5
                    ? "bad"
                    : share > 0.2
                      ? "warn"
                      : "good"
              }
            />
          );
        })}
      </span>
      <small className="num">{label}</small>
    </span>
  );
}

export function Meter({
  value,
  max,
  tone,
}: { value: number; max: number; tone: "free" | "ink" }) {
  return (
    <span className="meter" aria-hidden="true">
      <i
        className={tone}
        style={{ width: `${Math.min(100, (value / (max || 1)) * 100)}%` }}
      />
    </span>
  );
}

/** One bar split by value. */
export function Split({
  parts,
  label,
}: { parts: { tone: string; value: number }[]; label: string }) {
  return (
    <span className="split" role="img" aria-label={label}>
      {parts.map((part) =>
        part.value > 0 ? (
          <i
            key={part.tone}
            className={part.tone}
            style={{ flexGrow: part.value }}
          />
        ) : null,
      )}
    </span>
  );
}
