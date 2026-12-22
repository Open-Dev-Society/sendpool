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

/** Stacked bars: delivered, accepted, and failed. Four weeks or 14 days. */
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

/** One rounded bar split by value. Order matches the legend under it. */
export function Split({
  parts,
  label,
}: { parts: { tone: string; value: number }[]; label: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <div className="split" role="img" aria-label={label}>
      {parts.map((part) =>
        part.value > 0 ? (
          <i
            key={part.tone}
            className={part.tone}
            style={{ flexGrow: part.value / total }}
          />
        ) : null,
      )}
    </div>
  );
}
