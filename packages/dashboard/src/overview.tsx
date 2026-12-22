import type { CSSProperties } from "react";
import type { Shell } from "./App.tsx";
import type { ProviderRecord } from "./api.ts";
import { Reading } from "./cards.tsx";
import { Volume, totals } from "./charts.tsx";
import { StrategyPicker } from "./forms.tsx";
import { Log } from "./pages.tsx";
import { nextInLine } from "./routing.ts";
import { ServiceTable } from "./table.tsx";
import { Bar, Icon, full, short, usd } from "./ui.tsx";

const ROWS = 6;

export function OverviewPage(props: Shell & { onConnect: () => void }) {
  const { overview, stats, onConnect } = props;
  const { order } = nextInLine(overview);
  const place = (provider: ProviderRecord) => {
    const index = order.indexOf(provider.id);
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  const sorted = [...overview.providers].sort((a, b) =>
    place(a) === place(b) ? a.priority - b.priority : place(a) - place(b),
  );
  const hidden = sorted.length - ROWS;
  return (
    <div
      className="overview"
      // The page tightens itself to fit this many rows without scrolling.
      style={{ "--rows": Math.min(sorted.length, ROWS) } as CSSProperties}
    >
      <Bar title="Overview">
        <button type="button" className="primary" onClick={onConnect}>
          <Icon name="plus" /> Connect service
        </button>
      </Bar>
      <Figures {...props} />
      <section className="routing panel">
        <header>
          <h2>Routing order</h2>
          <StrategyPicker {...props} />
        </header>
        <ServiceTable
          overview={overview}
          stats={stats}
          providers={sorted.slice(0, ROWS)}
          ranked
        >
          {hidden > 0 ? (
            <a className="row more" href="#/providers">
              <span className="stop">
                <i>
                  <Icon name="plus" />
                </i>
              </span>
              <span>
                See {hidden} more {hidden === 1 ? "service" : "services"}
              </span>
            </a>
          ) : (
            <button type="button" className="row more" onClick={onConnect}>
              <span className="stop">
                <i>
                  <Icon name="plus" />
                </i>
              </span>
              <span>
                {sorted.length === 0
                  ? "Connect your first service"
                  : "Connect another service"}
              </span>
            </button>
          )}
        </ServiceTable>
      </section>
      <div className="lower">
        <Volume stats={stats} className="panel" />
        <Latest {...props} />
      </div>
    </div>
  );
}

function Figures({ overview, stats, savings }: Shell) {
  const month = totals(stats, 29);
  const reached = month.sent
    ? Math.min(month.delivered, month.sent) / month.sent
    : 0;
  const free = overview.providers.filter(
    (provider) => provider.enabled && (provider.includedMonthly ?? 0) > 0,
  );
  const included = free.reduce(
    (sum, provider) => sum + (provider.includedMonthly ?? 0),
    0,
  );
  const left = free.reduce(
    (sum, provider) =>
      sum + Math.max(0, (provider.includedMonthly ?? 0) - provider.monthlyUsed),
    0,
  );
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const cheap = savings && priced ? savings.freeEmails / priced : 0;
  const saved = priced > 0 ? (savings?.saved ?? null) : null;
  const base = overview.providers.find(
    (provider) => provider.id === savings?.baselineProvider,
  );
  const first = overview.providers[0];
  const unpriced = overview.providers.find(
    (provider) => provider.costPerThousand === null,
  );
  const settings = (provider: ProviderRecord, words: string) => (
    <a href={`#/p/${encodeURIComponent(provider.id)}`}>{words}</a>
  );
  return (
    <section className="readings" aria-label="Totals">
      <Reading
        title="Delivered"
        value={month.sent ? `${(reached * 100).toFixed(1)}%` : "–"}
        share={reached}
      >
        of {full(month.sent)} sent in 30 days
      </Reading>
      <Reading
        title="Free emails left"
        value={included ? (left < 1e6 ? full(left) : short(left)) : "–"}
        share={included ? left / included : 0}
      >
        {included
          ? `of ${full(included)} this month`
          : first
            ? settings(first, "Add free limits")
            : "No services yet"}
      </Reading>
      <Reading
        title={saved !== null && saved < 0 ? "Extra spent" : "Saved"}
        value={saved === null ? "–" : usd(Math.abs(saved))}
        share={cheap}
      >
        {savings && saved !== null
          ? `${usd(savings.spent)} spent, ${usd(savings.spent + saved)} with only ${base?.name ?? "one service"}`
          : unpriced
            ? settings(unpriced, "Add prices")
            : "No priced emails yet"}
      </Reading>
    </section>
  );
}

function Latest({ overview, meta, run }: Shell) {
  const snippet = `curl ${meta.publicUrl ?? location.origin}/emails \\
  -H "Authorization: Bearer $SENDPOOL_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"from":"you@your-domain.com","to":"you@example.com",
       "subject":"Hello","text":"It works"}'`;
  return (
    <section className="latest panel">
      <header>
        <h2>Latest sends</h2>
        <a className="more-link" href="#/sends">
          All sends
        </a>
      </header>
      {overview.sends.length ? (
        <Log sends={overview.sends} providers={overview.providers} />
      ) : (
        <div className="first-send">
          <pre>{snippet}</pre>
          <button
            type="button"
            onClick={() =>
              run(() => navigator.clipboard.writeText(snippet), "Copied")
            }
          >
            <Icon name="copy" /> Copy
          </button>
        </div>
      )}
    </section>
  );
}
