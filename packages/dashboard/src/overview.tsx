import type { ReactNode } from "react";
import type { Shell } from "./App.tsx";
import { type DayTotal, type ProviderRecord, savedKey } from "./api.ts";
import { Stat } from "./cards.tsx";
import { EmailVolume } from "./charts.tsx";
import { Dither } from "./dither.tsx";
import { DocLink } from "./docs.tsx";
import { StrategyPicker } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import { RouteOrder } from "./path.tsx";
import { SendTable } from "./table.tsx";
import { Bar, Icon, full, short, usd } from "./ui.tsx";

export function OverviewPage(props: Shell & { onConnect: () => void }) {
  const { overview, stats, days, onConnect } = props;
  if (!overview.providers.length)
    return (
      <>
        <Bar title="Overview" />
        <div className="page">
          <Welcome onConnect={onConnect} />
          {overview.sends.length ? <Latest {...props} /> : null}
        </div>
      </>
    );
  return (
    <>
      <Bar title="Overview">
        <button type="button" className="primary" onClick={onConnect}>
          <Icon name="plus" /> Connect service
        </button>
      </Bar>
      <div className="page">
        <Figures {...props} />
        <div className="split">
          <EmailVolume days={days} />
          <section className="card routing">
            <header>
              <h2>Routing order</h2>
              <StrategyPicker {...props} />
            </header>
            <RouteOrder
              overview={overview}
              stats={stats}
              onConnect={onConnect}
            />
            <DocLink page="routing" section="The four ways">
              How the order is picked
            </DocLink>
          </section>
        </div>
        <Latest {...props} />
      </div>
    </>
  );
}

/** Before anything is connected there is one thing to do. */
export function Welcome({
  onConnect,
  children,
}: { onConnect: () => void; children?: ReactNode }) {
  return (
    <section className="card welcome">
      <div>
        <Dither />
        <span>
          {["postmark", "brevo", "resend", "ses", "mailgun"].map((id) => (
            <Avatar key={id} name={id} seed={id} />
          ))}
        </span>
      </div>
      <h2>Connect your email services</h2>
      <p>
        Your app sends to one address. Sendpool picks the service, and the next
        one takes over when it fails.
      </p>
      <button type="button" className="primary" onClick={onConnect}>
        <Icon name="plus" /> Connect service
      </button>
      {children}
    </section>
  );
}

const sumOf = (days: DayTotal[]) => {
  const first = new Date(Date.now() - 29 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const sum = { sent: 0, delivered: 0, rescued: 0, bounced: 0, failed: 0 };
  for (const day of days)
    if (day.date >= first)
      for (const key of Object.keys(sum) as (keyof typeof sum)[])
        sum[key] += day[key];
  return sum;
};

function Figures({ overview, days, savings }: Shell) {
  const month = sumOf(days);
  const all = month.sent + month.failed;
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
  const saved = priced > 0 ? (savings?.saved ?? null) : null;
  const whole = savings && saved !== null ? savings.spent + saved : 0;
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
  const share = all ? month.delivered / all : 0;
  return (
    <section className="stats" aria-label="Totals">
      <Stat
        title="Delivered"
        value={all ? `${(share * 100).toFixed(1)}%` : "–"}
        share={share}
        tone="good"
      >
        of {full(all)} emails in 30 days
      </Stat>
      <Stat
        title="Rescued"
        value={full(month.rescued)}
        share={all ? month.rescued / all : 0}
        tone="warn"
      >
        {month.rescued ? (
          <a href="#/sends///rescued">sent by the next service in line</a>
        ) : (
          "No email needed a second service"
        )}
      </Stat>
      <Stat
        title="Free emails left"
        value={included ? (left < 1e6 ? full(left) : short(left)) : "–"}
        share={included ? left / included : 0}
      >
        {included
          ? `of ${full(included)} this month`
          : first
            ? settings(first, "Add free limits")
            : "Only test services so far"}
      </Stat>
      <Stat
        title={saved !== null && saved < 0 ? "Extra spent" : "Saved"}
        value={saved === null ? "–" : usd(Math.abs(saved))}
        share={saved !== null && whole > 0 ? Math.max(0, saved) / whole : 0}
      >
        {savings && saved !== null
          ? `${usd(savings.spent)} spent, ${usd(whole)} with only ${base?.name ?? "one service"}`
          : unpriced
            ? settings(unpriced, "Add prices")
            : "No priced emails yet"}
      </Stat>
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
  if (!overview.sends.length)
    return (
      <section className="card first">
        <header>
          <h2>Send your first email</h2>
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
        </header>
        <pre>{example("YOUR_SENDPOOL_API_KEY")}</pre>
      </section>
    );
  return (
    <section className="card latest">
      <header>
        <h2>Latest sends</h2>
        <a href="#/sends">All sends</a>
      </header>
      <SendTable sends={overview.sends} providers={overview.providers} />
    </section>
  );
}
