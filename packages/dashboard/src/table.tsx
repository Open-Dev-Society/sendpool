import { marginalPrice } from "../../core/src/price.ts";
import { type DailyStat, type ProviderRecord, seedOf } from "./api.ts";
import { Health, Meter, totals } from "./charts.tsx";
import { Avatar } from "./logos.tsx";
import { isCooling } from "./routing.ts";
import { Icon, clock, full, short } from "./ui.tsx";

export function stateOf(provider: ProviderRecord): [string, string] {
  if (!provider.enabled) return ["Off", "off"];
  if (isCooling(provider))
    return [`Resting until ${clock(provider.cooldownUntil)}`, "bad"];
  return provider.lastError ? ["Last try failed", "warn"] : ["Healthy", "good"];
}

/** Services as rows. */
export function ServiceTable({
  stats,
  providers,
}: {
  stats: DailyStat[];
  providers: ProviderRecord[];
}) {
  return (
    <div className="scroller">
      <div className="services">
        <div className="row head">
          <span>Service</span>
          <span>30-day health</span>
          <span>Free this month</span>
          <span title="Resets at 00:00 UTC">Today</span>
          <span className="end">Price now</span>
          <span className="end">Sent</span>
          <span />
        </div>
        {providers.map((provider) => {
          const mine = stats.filter((stat) => stat.provider === provider.id);
          const { sent } = totals(mine, 29);
          const [state, tone] = stateOf(provider);
          const note = tone === "good" ? null : state;
          return (
            <a
              key={provider.id}
              className="row"
              href={`#/p/${encodeURIComponent(provider.id)}`}
            >
              <span className="service">
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span>
                  <strong>{provider.name}</strong>
                  {note ? (
                    <small title={provider.lastError ?? undefined}>
                      <span className={`dot ${tone}`} />
                      <span className="cut">{note}</span>
                    </small>
                  ) : null}
                </span>
              </span>
              {/* On a phone the head row is gone, so each figure carries its label. */}
              <Health stats={mine} />
              <Allowance provider={provider} />
              <DailyLimit provider={provider} />
              <Price provider={provider} />
              <span className="end num sent" data-label="Sent">
                {full(sent)}
              </span>
              <Icon name="chevron" />
            </a>
          );
        })}
      </div>
    </div>
  );
}

function Allowance({ provider }: { provider: ProviderRecord }) {
  const included = provider.includedMonthly ?? 0;
  if (included <= 0)
    return (
      <span className="quota none" data-label="Free left">
        Not set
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
      <span className="quota none" data-label="Today">
        {full(used)}
      </span>
    );
  return (
    <span className="quota" data-label="Today">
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
