import type { DailyStat } from "./api.ts";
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
    [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((n) => n * power >= raw) ??
    10;
  return Math.ceil(step * power);
}

/** Stacked bars: confirmed, accepted, and failed. Four weeks, or 14 days when expanded. */
export function VolumeChart({
  stats,
  daily,
}: { stats: DailyStat[]; daily: boolean }) {
  const size = daily ? 1 : 7;
  const buckets = Array.from({ length: daily ? 14 : 4 }, (_, index) => {
    const back = (daily ? 13 : 3) - index;
    const to = back * size;
    const sum = totals(stats, to + size - 1, to);
    const confirmed = Math.min(sum.delivered, sum.sent);
    const failed = sum.failed + sum.bounced;
    const waiting = Math.max(0, sum.sent - confirmed - sum.bounced);
    const start = Date.now() - (to + size - 1) * DAY;
    return {
      name: shortDay.format(start),
      confirmed,
      waiting,
      failed,
      total: confirmed + waiting + failed,
    };
  });
  const step = niceStep(Math.max(...buckets.map((bucket) => bucket.total)));
  const top = step * 3;
  return (
    <>
      <div className={daily ? "volume daily" : "volume"}>
        <div className="axis" aria-hidden="true">
          {[3, 2, 1, 0].map((tick) => (
            <span key={tick}>{short(tick * step)}</span>
          ))}
        </div>
        {buckets.map((bucket) => (
          <div
            className="bar"
            key={bucket.name}
            role="img"
            aria-label={`${bucket.name}: ${bucket.confirmed} delivered, ${bucket.waiting} accepted, ${bucket.failed} failed`}
            title={`${full(bucket.confirmed)} delivered · ${full(bucket.waiting)} accepted · ${full(bucket.failed)} failed`}
          >
            <span>{bucket.name}</span>
            {bucket.total === 0 ? <i className="none" /> : null}
            {(["confirmed", "waiting", "failed"] as const).map((part) =>
              bucket[part] > 0 ? (
                <i
                  key={part}
                  className={part}
                  style={{ height: `${(bucket[part] / top) * 100}%` }}
                />
              ) : null,
            )}
          </div>
        ))}
      </div>
      <Legend green="Delivered" lilac="Accepted" hatch="Failed" />
    </>
  );
}

export function Legend({
  green,
  lilac,
  hatch,
}: { green: string; lilac: string; hatch: string }) {
  return (
    <ul className="legend">
      <li className="green">{green}</li>
      <li className="lilac">{lilac}</li>
      <li className="hatch">{hatch}</li>
    </ul>
  );
}

/** Three stacked blocks sized by value, with a floor so small ones stay readable. */
export function Blocks({ values }: { values: [number, number, number] }) {
  const max = Math.max(1, ...values);
  const tones = ["confirmed", "waiting", "failed"];
  if (values.every((value) => value === 0))
    return (
      <div className="blocks">
        <i className="failed">
          <b>Nothing sent yet</b>
        </i>
      </div>
    );
  return (
    <div className="blocks">
      {values.map((value, index) =>
        value > 0 ? (
          <i
            key={tones[index]}
            className={tones[index]}
            style={{ flexGrow: 0.55 + value / max }}
          >
            <b>{full(value)}</b>
          </i>
        ) : null,
      )}
    </div>
  );
}

/** The last eight days as one line. */
export function Trend({ stats }: { stats: DailyStat[] }) {
  const values = Array.from(
    { length: 8 },
    (_, index) => totals(stats, 7 - index, 7 - index).sent,
  );
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => ({
    x: 8 + index * 56,
    y: 78 - (value / max) * 66,
    value,
  }));
  const line = points.map(({ x, y }) => `${x} ${y}`).join("L");
  return (
    <svg
      className="trend"
      viewBox="0 0 408 140"
      role="img"
      aria-label={`Sent per day, last 8 days: ${values.join(", ")}`}
    >
      <defs>
        <linearGradient id="trend" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={`M${line}L400 128L8 128Z`}
        fill="url(#trend)"
        transform="translate(0 10)"
      />
      <path d={`M${line}`} fill="none" stroke="#fff" strokeWidth="1.5" />
      {points.map((point, index) =>
        point.value > 0 || index === 7 ? (
          <circle key={point.x} cx={point.x} cy={point.y} r="4.5">
            <title>{full(point.value)} sent</title>
          </circle>
        ) : null,
      )}
    </svg>
  );
}
