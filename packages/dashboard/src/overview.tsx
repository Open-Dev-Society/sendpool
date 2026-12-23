import type { Shell } from "./App.tsx";
import { type ProviderRecord, savedKey } from "./api.ts";
import { Reading } from "./cards.tsx";
import { Volume, totals } from "./charts.tsx";
import { DocLink } from "./docs.tsx";
import { StrategyPicker } from "./forms.tsx";
import { Log } from "./pages.tsx";
import { RoutePath } from "./path.tsx";
import { Bar, Icon, full, short, usd } from "./ui.tsx";

export function OverviewPage(props: Shell & { onConnect: () => void }) {
  const { overview, stats, onConnect } = props;
  return (
    <div className="overview">
      <Bar title="Overview">
        <button type="button" className="primary" onClick={onConnect}>
          <Icon name="plus" /> Connect service
        </button>
      </Bar>
      <Figures {...props} />
      <section className="routing panel">
        <header>
          <h2>Routing order</h2>
          <DocLink page="routing" section="The four ways" className="more-link">
            Which one to choose
          </DocLink>
          <StrategyPicker {...props} />
        </header>
        <RoutePath overview={overview} stats={stats} onConnect={onConnect} />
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
  const first = overview.providers.find(({ kind }) => kind !== "mock");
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
            : overview.providers.length
              ? "Only test services so far"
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
  const example = (key: string) =>
    `curl ${meta.publicUrl ?? location.origin}/emails \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"from":"you@your-domain.com","to":"you@example.com",
       "subject":"Hello","text":"It works"}'`;
  return (
    <section className="latest panel">
      <header>
        <h2>Latest sends</h2>
        {overview.sends.length ? (
          <a className="more-link" href="#/sends">
            All sends
          </a>
        ) : (
          <button
            type="button"
            onClick={() =>
              run(
                () => navigator.clipboard.writeText(example(savedKey())),
                "Copied with your key",
              )
            }
          >
            <Icon name="copy" /> Copy with your key
          </button>
        )}
      </header>
      {overview.sends.length ? (
        <Log sends={overview.sends} providers={overview.providers} />
      ) : (
        <div className="first-send">
          <pre>{example("YOUR_SENDPOOL_API_KEY")}</pre>
        </div>
      )}
    </section>
  );
}
