import type { ReactNode } from "react";
import { marginalPrice } from "../../core/src/price.ts";
import {
  type DailyStat,
  type Overview,
  type ProviderRecord,
  seedOf,
} from "./api.ts";
import { Health, Meter, totals } from "./charts.tsx";
import { Avatar } from "./logos.tsx";
import { isCooling, nextInLine } from "./routing.ts";
import { clock, full, short } from "./ui.tsx";

export function stateOf(provider: ProviderRecord): [string, string] {
  if (!provider.enabled) return ["Off", "off"];
  if (isCooling(provider))
    return [`Resting until ${clock(provider.cooldownUntil)}`, "bad"];
  return provider.lastError ? ["Last try failed", "warn"] : ["Healthy", "good"];
}

/** Services as rows. With `ranked`, a line runs through them in fallback order. */
export function ServiceTable({
  overview,
  stats,
  providers,
  ranked,
  children,
}: {
  overview: Overview;
  stats: DailyStat[];
  providers: ProviderRecord[];
  ranked?: boolean;
  children?: ReactNode;
}) {
  const { strategy, order } = nextInLine(overview);
  const everything = totals(stats, 29).sent;
  return (
    <div className="scroller">
      <div className={ranked ? "services ranked" : "services"}>
        <div className="row head">
          {ranked ? (
            <span className="stop">
              <i className="source" />
            </span>
          ) : null}
          <span>{ranked ? <b>POST /emails</b> : "Service"}</span>
          <span>30-day health</span>
          <span>Free emails left</span>
          <span>Daily limit</span>
          <span className="end">Price now</span>
          <span className="end">Sent, 30 days</span>
        </div>
        {providers.map((provider) => {
          const mine = stats.filter((stat) => stat.provider === provider.id);
          const { sent } = totals(mine, 29);
          const position = order.indexOf(provider.id);
          const first =
            strategy === "round-robin" ? position >= 0 : position === 0;
          const [state, tone] = stateOf(provider);
          return (
            <a
              key={provider.id}
              className={`row${first && ranked ? " first" : ""}${position < 0 ? " out" : ""}`}
              href={`#/p/${encodeURIComponent(provider.id)}`}
            >
              {ranked ? (
                <span className="stop">
                  <i>{position < 0 ? "–" : position + 1}</i>
                </span>
              ) : null}
              <span className="service">
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span>
                  <strong>{provider.name}</strong>
                  <small title={provider.lastError ?? undefined}>
                    <span className={`dot ${tone}`} />
                    <span className="cut">
                      {ranked && position < 0 && tone === "good"
                        ? "Not in this route"
                        : state}
                    </span>
                  </small>
                </span>
                {first && ranked ? (
                  <em>{strategy === "round-robin" ? "In rotation" : "Next"}</em>
                ) : null}
              </span>
              {/* On a phone the head row is gone, so each figure carries its label. */}
              <Health stats={mine} />
              <Allowance provider={provider} />
              <DailyLimit provider={provider} />
              <Price provider={provider} />
              <span className="end num" data-label="Sent, 30 days">
                {full(sent)}
                <small>
                  {everything ? Math.round((sent / everything) * 100) : 0}%
                </small>
              </span>
            </a>
          );
        })}
        {children}
      </div>
    </div>
  );
}

function Allowance({ provider }: { provider: ProviderRecord }) {
  const included = provider.includedMonthly ?? 0;
  if (included <= 0)
    return (
      <span className="quota none" data-label="Free left">
        None entered
      </span>
    );
  const left = Math.max(0, included - provider.monthlyUsed);
  return (
    <span className="quota" data-label="Free left">
      <span className="num">
        {full(left)}{" "}
        <small>of {(included < 100_000 ? full : short)(included)}</small>
      </span>
      <Meter value={left} max={included} tone="free" />
    </span>
  );
}

function DailyLimit({ provider }: { provider: ProviderRecord }) {
  const { dailyLimit: limit, dailyUsed: used } = provider;
  if (limit === null)
    return (
      <span className="quota none" data-label="Daily limit">
        {full(used)} today, no limit
      </span>
    );
  return (
    <span className="quota" data-label="Daily limit">
      <span className="num">
        {full(used)} <small>of {(limit < 100_000 ? full : short)(limit)}</small>
      </span>
      <Meter value={used} max={limit} tone="ink" />
    </span>
  );
}

function Price({ provider }: { provider: ProviderRecord }) {
  const { micros } = marginalPrice(
    { ...provider, includedMonthly: provider.includedMonthly ?? 0 },
    1,
  );
  return (
    <span className="end num price" data-label="Price now">
      {micros === null ? (
        <u>Add price</u>
      ) : micros === 0 ? (
        <b>Free</b>
      ) : (
        <>
          ${(provider.costPerThousand ?? 0).toFixed(2)}
          <small>/1k</small>
        </>
      )}
    </span>
  );
}
