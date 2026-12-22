import { useState } from "react";
import { marginalPrice } from "../../core/src/price.ts";
import type { Shell } from "./App.tsx";
import { type ProviderRecord, type SendRecord, api, seedOf } from "./api.ts";
import { Split, VolumeChart, totals } from "./charts.tsx";
import { STRATEGY, StrategyPicker } from "./forms.tsx";
import { SendDetail } from "./pages.tsx";
import { isCooling, nextInLine } from "./routing.ts";
import { Avatar, Icon, Logo, ago, full, short, usd } from "./ui.tsx";

const LANES = 5;

export function OverviewPage(props: Shell & { onConnect: () => void }) {
  const { overview, stats, run } = props;
  const [daily, setDaily] = useState(false);
  const [open, setOpen] = useState<SendRecord | null>(null);
  const month = totals(stats, 29);
  return (
    <div className="overview">
      <section className="sheet flow">
        <header>
          <div>
            <h2>Where your email goes</h2>
            <p>Last 30 days</p>
          </div>
          <dl>
            <Stat label="Sent" value={month.sent} />
            <Stat label="Delivered" value={month.delivered} />
            <Stat label="Failed" value={month.failed + month.bounced} />
          </dl>
        </header>
        <RouteMap {...props} />
      </section>

      <Saved {...props} />

      <section className="sheet volume-card">
        <header>
          <h2>Volume</h2>
          <div className="switch">
            <button
              type="button"
              aria-pressed={!daily}
              onClick={() => setDaily(false)}
            >
              4 weeks
            </button>
            <button
              type="button"
              aria-pressed={daily}
              onClick={() => setDaily(true)}
            >
              14 days
            </button>
          </div>
        </header>
        <VolumeChart stats={stats} daily={daily} />
      </section>

      <section className="sheet recent">
        <header>
          <h2>Latest sends</h2>
          <a className="view" href="#/sends">
            All sends <Icon name="arrow" />
          </a>
        </header>
        {overview.sends.length ? (
          <ul>
            {overview.sends.slice(0, 6).map((send) => (
              <li key={send.id}>
                <button
                  type="button"
                  onClick={() =>
                    run(async () =>
                      setOpen(await api<SendRecord>(`/emails/${send.id}`)),
                    )
                  }
                >
                  <Hops send={send} providers={overview.providers} />
                  <span>
                    <strong>{send.subject}</strong>
                    <small>{send.to.join(", ")}</small>
                  </span>
                  <time dateTime={send.created_at}>{ago(send.created_at)}</time>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">
            Send your first email to <code>POST /emails</code> and it shows up
            here.
          </p>
        )}
      </section>

      <section className="sheet picker">
        <header>
          <h2>Pick services by</h2>
        </header>
        <StrategyPicker {...props} />
      </section>

      {open ? <SendDetail send={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dd title={full(value)}>{short(value)}</dd>
      <dt>{label}</dt>
    </div>
  );
}

/** Your app, Sendpool, then every service in the order it would be tried now. */
function RouteMap(props: Shell & { onConnect: () => void }) {
  const { overview, stats, onConnect } = props;
  const { order, strategy } = nextInLine(overview);
  const place = (provider: ProviderRecord) => {
    const index = order.indexOf(provider.id);
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  const sorted = [...overview.providers].sort(
    (a, b) => place(a) - place(b) || a.priority - b.priority,
  );
  const lanes = sorted.slice(0, LANES);
  const hidden = sorted.length - lanes.length;
  const sent = lanes.map(
    (provider) =>
      totals(
        stats.filter((stat) => stat.provider === provider.id),
        29,
      ).sent,
  );
  const most = Math.max(1, ...sent);
  const rows = lanes.length + 1;
  const middle = rows * 50;
  return (
    <div className="map">
      <div className="node">
        <Icon name="mail" />
        <strong>Your app</strong>
        <small>One API</small>
      </div>
      <svg
        className="wire"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path className="on" d="M0 50H100" />
      </svg>
      <div className="node hub">
        <Logo />
        <strong>Sendpool</strong>
        <small>{STRATEGY[strategy]?.[0] ?? strategy}</small>
      </div>
      <svg
        className="wire"
        viewBox={`0 0 100 ${rows * 100}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {Array.from({ length: rows }, (_, index) => {
          const y = index * 100 + 50;
          const provider = lanes[index];
          const tone = !provider
            ? "off"
            : place(provider) === 0
              ? "on"
              : Number.isFinite(place(provider))
                ? ""
                : "off";
          return (
            <path
              key={provider?.id ?? "add"}
              className={tone}
              style={{
                strokeWidth: provider
                  ? 2 + ((sent[index] ?? 0) / most) * 10
                  : 2,
              }}
              d={`M0 ${middle}C55 ${middle} 45 ${y} 100 ${y}`}
            />
          );
        })}
      </svg>
      <ol>
        {lanes.map((provider, index) => (
          <li key={provider.id}>
            <Lane
              provider={provider}
              position={place(provider)}
              rotating={strategy === "round-robin"}
              sent={sent[index] ?? 0}
            />
          </li>
        ))}
        <li>
          {hidden > 0 ? (
            <a className="add" href="#/providers">
              <span className="plus">+{hidden}</span>
              See {hidden} more {hidden === 1 ? "service" : "services"}
            </a>
          ) : (
            <button type="button" className="add" onClick={onConnect}>
              <span className="plus">
                <Icon name="plus" />
              </span>
              {lanes.length === 0
                ? "Connect your first email service"
                : "Connect another service"}
            </button>
          )}
        </li>
      </ol>
    </div>
  );
}

function Lane({
  provider,
  position,
  rotating,
  sent,
}: {
  provider: ProviderRecord;
  position: number;
  rotating: boolean;
  sent: number;
}) {
  const included = provider.includedMonthly ?? 0;
  const free = Math.max(0, included - provider.monthlyUsed);
  const { micros } = marginalPrice(
    { ...provider, includedMonthly: included },
    1,
  );
  const [status, tone] = !provider.enabled
    ? ["Off", "idle"]
    : isCooling(provider)
      ? [`Back at ${clock(provider.cooldownUntil)}`, "bad"]
      : !Number.isFinite(position)
        ? ["Not in use", "idle"]
        : rotating
          ? ["In rotation", "good"]
          : position === 0
            ? ["Next up", "good"]
            : [`Backup ${position}`, "idle"];
  return (
    <a
      className={tone === "good" && !rotating ? "lane next" : "lane"}
      href={`#/p/${encodeURIComponent(provider.id)}`}
      title={provider.lastError ?? undefined}
    >
      <Avatar name={provider.name} seed={seedOf(provider)} />
      <span className="who">
        <strong>{provider.name}</strong>
        <small>{full(sent)} sent</small>
      </span>
      <span className={`status ${tone}`}>{status}</span>
      <span className="free">
        {included > 0 ? (
          <>
            <small>
              {free > 0 ? `${full(free)} free left` : "Free emails used up"}
            </small>
            <Split
              label={`${free} of ${included} free emails left this month`}
              parts={[
                { tone: "confirmed", value: free },
                { tone: "used", value: included - free },
              ]}
            />
          </>
        ) : (
          <small>No free emails set</small>
        )}
      </span>
      <span className="price">
        {micros === null ? (
          <u>Add price</u>
        ) : micros === 0 ? (
          <strong>Free now</strong>
        ) : (
          <>
            <strong>{usd(provider.costPerThousand ?? 0)}</strong>
            <small>per 1,000</small>
          </>
        )}
      </span>
    </a>
  );
}

const clock = (value: string | null) =>
  new Date(value ?? "").toLocaleTimeString("en", {
    hour: "2-digit",
    minute: "2-digit",
  });

function Saved({
  savings,
  overview,
  onConnect,
}: Shell & { onConnect: () => void }) {
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const saved = priced > 0 ? (savings?.saved ?? null) : null;
  const base = overview.providers.find(
    (provider) => provider.id === savings?.baselineProvider,
  );
  const unpriced =
    overview.providers.find((provider) => provider.costPerThousand === null) ??
    base ??
    overview.providers[0];
  if (!savings || saved === null)
    return (
      <section className="saved">
        <h2>See what you save</h2>
        <p className="big">$0</p>
        <p>
          {overview.providers.length === 0
            ? "Connect two or more email services. Sendpool uses the free emails on each before it spends anything."
            : "Add what each service charges per 1,000 emails and how many it gives you free. Sendpool does the rest."}
        </p>
        {unpriced ? (
          <a
            className="primary"
            href={`#/p/${encodeURIComponent(unpriced.id)}`}
          >
            Add prices
          </a>
        ) : (
          <button type="button" className="primary" onClick={onConnect}>
            Connect a service
          </button>
        )}
      </section>
    );
  const paid = priced - savings.freeEmails;
  return (
    <section className="saved">
      <h2>{saved < 0 ? "Extra spent" : "Saved"} in 30 days</h2>
      <p className="big">{usd(Math.abs(saved))}</p>
      <p>
        {saved < 0 ? "More" : "Less"} than sending everything through{" "}
        {base?.name ?? "one service"}. You spent {usd(savings.spent)}.
      </p>
      <Split
        label={`${savings.freeEmails} free, ${paid} paid, ${savings.unpricedEmails} without a price`}
        parts={[
          { tone: "confirmed", value: savings.freeEmails },
          { tone: "paid", value: paid },
          { tone: "failed", value: savings.unpricedEmails },
        ]}
      />
      <dl>
        <div>
          <dd>{short(savings.freeEmails)}</dd>
          <dt className="confirmed">Free</dt>
        </div>
        <div>
          <dd>{short(paid)}</dd>
          <dt className="paid">Paid</dt>
        </div>
        <div>
          <dd>{short(savings.unpricedEmails)}</dd>
          <dt className="failed">No price</dt>
        </div>
      </dl>
    </section>
  );
}

/** The services this email went through. A failed one is dimmed and struck out. */
function Hops({
  send,
  providers,
}: { send: SendRecord; providers: ProviderRecord[] }) {
  const hops = send.attempts.slice(-3);
  return (
    <span className="hops">
      <span className="sr">
        {hops.map((hop) => `${hop.provider} ${hop.status}`).join(", then ")}
      </span>
      {hops.map((hop, index) => {
        const provider = providers.find((item) => item.id === hop.provider);
        return (
          <span
            key={`${hop.provider}-${index}`}
            className={hop.status === "failed" ? "missed" : undefined}
            title={hop.error ?? `Accepted by ${provider?.name ?? hop.provider}`}
          >
            <Avatar
              name={provider?.name ?? hop.provider}
              seed={provider ? seedOf(provider) : hop.provider}
            />
          </span>
        );
      })}
    </span>
  );
}
