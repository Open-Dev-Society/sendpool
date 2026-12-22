import type { CSSProperties } from "react";
import type { Shell } from "./App.tsx";
import type { ProviderRecord } from "./api.ts";
import { Split, Volume, totals } from "./charts.tsx";
import { STRATEGY, StrategyPicker } from "./forms.tsx";
import { Log } from "./pages.tsx";
import { nextInLine } from "./routing.ts";
import { ServiceTable } from "./table.tsx";
import { Bar, Figure, Ground, Icon, full, usd } from "./ui.tsx";

const ROWS = 6;

export function OverviewPage(props: Shell & { onConnect: () => void }) {
  const { overview, stats, onConnect } = props;
  const { strategy, order } = nextInLine(overview);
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
        <Reset />
        <button type="button" className="primary" onClick={onConnect}>
          <Icon name="plus" /> Connect service
        </button>
      </Bar>
      <Figures {...props} />
      <section className="routing">
        <header>
          <div>
            <h2>Routing order</h2>
            <p>{STRATEGY[strategy]?.[1]}</p>
          </div>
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
                  ? "Connect your first email service"
                  : "Add another fallback"}
              </span>
            </button>
          )}
        </ServiceTable>
      </section>
      <div className="lower">
        <Volume stats={stats} />
        <Latest {...props} />
      </div>
    </div>
  );
}

/** Daily limits reset at 00:00 UTC. The page refreshes often enough to keep this right. */
function Reset() {
  const now = new Date();
  const left = 1440 - (now.getUTCHours() * 60 + now.getUTCMinutes());
  return (
    <span className="reset" title="Daily limits reset at 00:00 UTC">
      Limits reset in{" "}
      <b>
        {left >= 60 ? `${Math.floor(left / 60)}h ` : ""}
        {left % 60}m
      </b>
    </span>
  );
}

function Figures({ overview, stats, savings }: Shell) {
  const month = totals(stats, 29);
  const free = overview.providers.filter(
    (provider) => provider.enabled && (provider.includedMonthly ?? 0) > 0,
  );
  const left = free.reduce(
    (sum, provider) =>
      sum + Math.max(0, (provider.includedMonthly ?? 0) - provider.monthlyUsed),
    0,
  );
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const paid = savings ? priced - savings.freeEmails : 0;
  const saved = priced > 0 ? (savings?.saved ?? null) : null;
  const base = overview.providers.find(
    (provider) => provider.id === savings?.baselineProvider,
  );
  const unpriced = overview.providers.find(
    (provider) => provider.costPerThousand === null,
  );
  return (
    <section className="figures" aria-label="Last 30 days">
      <Figure label="Sent" value={full(month.sent)}>
        Last 30 days
      </Figure>
      <Figure
        label="Delivered"
        value={
          month.sent
            ? `${((Math.min(month.delivered, month.sent) / month.sent) * 100).toFixed(1)}%`
            : "–"
        }
      >
        {full(month.delivered)} confirmed by services
      </Figure>
      <Figure label="Failed tries" value={full(month.failed)}>
        {full(month.bounced)} bounced later
      </Figure>
      <Figure label="Free emails left" value={full(left)}>
        {free.length
          ? `This month, across ${free.length} ${free.length === 1 ? "service" : "services"}`
          : "Add what each plan includes"}
      </Figure>
      <Figure
        label="Spent"
        value={savings && priced ? usd(savings.spent) : "–"}
      >
        {savings && priced ? (
          <>
            <Split
              label={`${savings.freeEmails} free, ${paid} paid, ${savings.unpricedEmails} without a price`}
              parts={[
                { tone: "free", value: savings.freeEmails },
                { tone: "paid", value: paid },
                { tone: "unknown", value: savings.unpricedEmails },
              ]}
            />
            {full(savings.freeEmails)} free, {full(paid)} paid
          </>
        ) : (
          "No prices yet"
        )}
      </Figure>
      <Figure
        label={saved !== null && saved < 0 ? "Extra spent" : "Saved"}
        value={saved === null ? "–" : usd(Math.abs(saved))}
      >
        {saved !== null ? (
          `Against using only ${base?.name ?? "one service"}`
        ) : unpriced ? (
          <a href={`#/p/${encodeURIComponent(unpriced.id)}`}>
            Add prices to see this
          </a>
        ) : (
          "Appears after your first priced send"
        )}
      </Figure>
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
    <section className="latest">
      <Ground />
      <header>
        <h2>Latest sends</h2>
        <a className="more-link" href="#/sends">
          All sends
        </a>
      </header>
      {overview.sends.length ? (
        <Log sends={overview.sends} providers={overview.providers} run={run} />
      ) : (
        <div className="first-send">
          <p>Send your first email from anywhere that can make a request.</p>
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
