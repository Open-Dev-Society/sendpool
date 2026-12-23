import { type CSSProperties, useState } from "react";
import type { DailyStat, DayTotal } from "./api.ts";
import type { Tone } from "./status.tsx";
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

/** One layer of the bars: its id, its name, its colour, and what it means. */
type Series = { id: string; name: string; tone: Tone; hint?: string };
type Day = { name: string; count: Record<string, number> };

const lastDays = (days: number) =>
  Array.from({ length: days }, (_, index) => {
    const back = days - 1 - index;
    const time = Date.now() - back * DAY;
    return { back, date: iso(time), name: shortDay.format(time) };
  });

const EMAILS: Series[] = [
  {
    id: "first",
    name: "First try",
    tone: "good",
    hint: "The first service took it",
  },
  {
    id: "rescued",
    name: "Rescued",
    tone: "warn",
    hint: "A service failed, and the next one took it",
  },
  {
    id: "lost",
    name: "Not delivered",
    tone: "bad",
    hint: "It bounced, or no service took it",
  },
];

/** Whole emails, each counted once. */
export function EmailVolume({ days }: { days: DayTotal[] }) {
  return (
    <Volume
      series={EMAILS}
      days={lastDays(30).map(({ date, name }) => {
        const day = days.find((item) => item.date === date);
        const { sent = 0, rescued = 0, bounced = 0, failed = 0 } = day ?? {};
        return {
          name,
          count: {
            first: Math.max(0, sent - rescued - bounced),
            rescued,
            lost: bounced + failed,
          },
        };
      })}
    />
  );
}

const TRIES: Series[] = [
  { id: "delivered", name: "Delivered", tone: "good" },
  {
    id: "accepted",
    name: "Accepted",
    tone: "off",
    hint: "It took the email but has not confirmed delivery",
  },
  {
    id: "failed",
    name: "Failed",
    tone: "bad",
    hint: "It turned the email away, or the email bounced",
  },
];

/** What one service did with every email it was asked to send. */
export function ServiceVolume({ stats }: { stats: DailyStat[] }) {
  return (
    <Volume
      series={TRIES}
      days={lastDays(30).map(({ back, name }) => {
        const sum = totals(stats, back, back);
        const delivered = Math.min(sum.delivered, sum.sent);
        return {
          name,
          count: {
            delivered,
            accepted: Math.max(0, sum.sent - delivered - sum.bounced),
            failed: sum.failed + sum.bounced,
          },
        };
      })}
    />
  );
}

/** One stacked bar per day. The last layer stands on the axis, so trouble has a level line. */
function Volume({ series, days }: { series: Series[]; days: Day[] }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const layers = [...series].reverse().filter(({ id }) => !hidden.includes(id));
  const bars = days.map((day) => ({
    ...day,
    total: layers.reduce((sum, { id }) => sum + (day.count[id] ?? 0), 0),
  }));
  const step = niceStep(Math.max(...bars.map((bar) => bar.total)));
  const top = step * 3;
  const labels = [0, 1, 2, 3].map((tick) => short(tick * step));
  const widest = Math.max(...labels.map((label) => label.length));
  return (
    <section className="card volume">
      <header>
        <h2>Emails per day</h2>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset can't be laid out in the header */}
        <div className="legend" role="group" aria-label="Show in the chart">
          {series.map(({ id, name, tone, hint }) => (
            <button
              key={id}
              type="button"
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
              <i className={tone} />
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
                aria-label={`${bar.name}: ${series.map(({ id, name }) => `${bar.count[id]} ${name.toLowerCase()}`).join(", ")}`}
              >
                <span className="stack">
                  {layers
                    .filter(({ id }) => bar.count[id])
                    .map(({ id, tone }) => (
                      <span
                        key={id}
                        className={tone}
                        style={{
                          height: `${((bar.count[id] ?? 0) / top) * 100}%`,
                        }}
                      />
                    ))}
                </span>
                <span className="tip">
                  <b>{bar.name}</b>
                  {series.map(({ id, name, tone }) => (
                    <span key={id}>
                      <i className={tone} /> {name}{" "}
                      <b>{full(bar.count[id] ?? 0)}</b>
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
              {bars[Math.round((mark / 4) * (days.length - 1))]?.name}
            </span>
          ))}
        </figcaption>
      </figure>
    </section>
  );
}

/** Sent per day as one thin line, for places too small for axes. */
export function Line({ stats }: { stats: DailyStat[] }) {
  const counts = lastDays(30).map(({ back }) => totals(stats, back, back).sent);
  const most = Math.max(1, ...counts);
  const points = counts.map(
    (count, index) => `${(index / 29) * 100},${39 - (count / most) * 36}`,
  );
  return (
    <svg
      className="spark"
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline points={points.join(" ")} />
    </svg>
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
          ? "No emails in 30 days"
          : `${label} of tries accepted in 30 days`
      }
      title={
        rate === null
          ? "No emails in 30 days"
          : `${label} of tries accepted in 30 days`
      }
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
      <small>{label}</small>
    </span>
  );
}

export function Meter({ value, max }: { value: number; max: number }) {
  return (
    <span className="meter" aria-hidden="true">
      <i style={{ width: `${Math.min(100, (value / (max || 1)) * 100)}%` }} />
    </span>
  );
}
