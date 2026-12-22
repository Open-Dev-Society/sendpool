import { useState } from "react";
import type { Shell } from "./App.tsx";
import { type ProviderRecord, type SendRecord, api, seedOf } from "./api.ts";
import { Legend, Meter, VolumeChart, totals } from "./charts.tsx";
import { ProviderSettings, TestSend } from "./forms.tsx";
import { Log, useList } from "./pages.tsx";
import { ServiceTable, stateOf } from "./table.tsx";
import {
  Avatar,
  Bar,
  Dialog,
  Figure,
  Icon,
  Menu,
  type MenuItem,
  full,
  usd,
} from "./ui.tsx";

export function ServicesPage({
  overview,
  stats,
  onConnect,
}: Shell & { onConnect: () => void }) {
  const [query, setQuery] = useState("");
  const found = overview.providers.filter((provider) =>
    `${provider.name} ${provider.id} ${seedOf(provider)}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <Bar title="Services">
        <input
          type="search"
          aria-label="Search connected services"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" className="primary" onClick={onConnect}>
          <Icon name="plus" /> Connect service
        </button>
      </Bar>
      {found.length ? (
        <ServiceTable overview={overview} stats={stats} providers={found} />
      ) : (
        <div className="empty">
          <h2>
            {overview.providers.length
              ? "No service matches that"
              : "No email service is connected"}
          </h2>
          <p>
            {overview.providers.length
              ? "Try its name or id."
              : "Connect two or more. Sendpool spends the free emails on each first and falls back when one fails."}
          </p>
          {overview.providers.length ? null : (
            <button type="button" className="primary" onClick={onConnect}>
              Connect a service
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function ServicePage(props: Shell & { provider: ProviderRecord }) {
  const { meta, stats, run, go, provider } = props;
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { rows, failed, load } = useList<SendRecord>("/emails?limit=200", run);
  const recent = (rows ?? [])
    .filter((send) => send.provider === provider.id)
    .slice(0, 12);
  const scoped = stats.filter((stat) => stat.provider === provider.id);
  const month = totals(scoped, 29);
  const included = provider.includedMonthly ?? 0;
  const [state, tone] = stateOf(provider);
  const actions: MenuItem[] = [
    {
      label: provider.enabled ? "Turn off" : "Turn on",
      icon: "power",
      onSelect: () =>
        run(
          () =>
            api(`/v1/providers/${provider.id}`, {
              method: "PATCH",
              body: { enabled: !provider.enabled },
            }),
          `${provider.name} is ${provider.enabled ? "off" : "on"}`,
        ),
    },
    {
      label: "Export sends as CSV",
      icon: "download",
      onSelect: () => run(() => exportCsv(provider.id)),
    },
    // Plain SMTP has no delivery events to post back.
    ...(provider.kind === "smtp"
      ? []
      : [
          {
            label: "Copy webhook URL",
            icon: "copy" as const,
            onSelect: () =>
              run(
                () =>
                  navigator.clipboard.writeText(
                    `${meta.publicUrl ?? location.origin}/hooks/providers/${provider.id}`,
                  ),
                "Webhook URL copied",
              ),
          },
        ]),
    {
      label: "Remove",
      icon: "trash",
      danger: true,
      onSelect: () => setRemoving(true),
    },
  ];
  return (
    <>
      <Bar
        back={["Services", "#/providers"]}
        title={
          <>
            <Avatar name={provider.name} seed={seedOf(provider)} />
            <span className="cut">{provider.name}</span>
          </>
        }
      >
        <span className="state">
          <span className={`dot ${tone}`} />
          {state}
        </span>
        <button type="button" onClick={() => setTesting(true)}>
          <Icon name="send" /> Send test
        </button>
        <Menu
          label={`${provider.name} actions`}
          className="round"
          trigger={<Icon name="dots" />}
          items={actions}
        />
      </Bar>
      <div className="detail">
        <div>
          {provider.lastError ? (
            <p className="alert">
              <strong>Last error</strong> {provider.lastError}
            </p>
          ) : null}
          <section className="figures" aria-label="Last 30 days">
            <Figure label="Sent" value={full(month.sent)}>
              Last 30 days
            </Figure>
            <Figure label="Delivered" value={full(month.delivered)}>
              {provider.kind === "smtp"
                ? "SMTP can't confirm delivery"
                : "Confirmed by webhook"}
            </Figure>
            <Figure label="Failed tries" value={full(month.failed)}>
              {full(month.bounced)} bounced later
            </Figure>
            <Figure
              label="Free emails left"
              value={
                included
                  ? full(Math.max(0, included - provider.monthlyUsed))
                  : "–"
              }
            >
              {included ? `Of ${full(included)} a month` : "None entered"}
              {provider.costPerThousand === null
                ? ", no price yet"
                : `, then ${usd(provider.costPerThousand)} per 1,000`}
            </Figure>
          </section>
          <section className="limits">
            <Limit
              name="Today"
              used={provider.dailyUsed}
              limit={provider.dailyLimit}
            />
            <Limit
              name="This month"
              used={provider.monthlyUsed}
              limit={provider.monthlyLimit}
            />
          </section>
          <section className="chart">
            <header>
              <h2>Volume</h2>
              <Legend />
            </header>
            <VolumeChart stats={scoped} />
          </section>
          <section className="through">
            <header>
              <h2>Latest through {provider.name}</h2>
              <a
                className="more-link"
                href={`#/sends/${encodeURIComponent(provider.id)}`}
              >
                All sends
              </a>
            </header>
            {recent.length ? (
              <Log
                sends={recent}
                providers={props.overview.providers}
                run={run}
              />
            ) : (
              <p className="empty">
                {failed
                  ? "Sendpool couldn't load these sends."
                  : rows
                    ? "Nothing in the latest 200 sends."
                    : "Loading sends"}
              </p>
            )}
          </section>
        </div>
        <section className="settings">
          <header>
            <h2>Connection and price</h2>
            <code>{provider.id}</code>
          </header>
          <ProviderSettings {...props} />
        </section>
      </div>

      {testing ? (
        <TestSend
          {...props}
          onClose={() => {
            setTesting(false);
            load().catch(() => undefined);
          }}
        />
      ) : null}
      {removing ? (
        <Dialog
          title={`Remove ${provider.name}?`}
          onClose={() => setRemoving(false)}
        >
          <p>
            Sendpool forgets its key and stops sending through it. Past sends
            stay in the log.
          </p>
          <div className="actions">
            <button type="button" onClick={() => setRemoving(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="destroy"
              onClick={async () => {
                const gone = await run(
                  () =>
                    api(`/v1/providers/${provider.id}`, { method: "DELETE" }),
                  `${provider.name} removed`,
                );
                if (gone) go("providers");
              }}
            >
              Remove
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function Limit({
  name,
  used,
  limit,
}: { name: string; used: number; limit: number | null }) {
  return (
    <div>
      <h3>{name}</h3>
      <span className="num">
        {full(used)}{" "}
        <small>{limit === null ? "sent, no limit" : `of ${full(limit)}`}</small>
      </span>
      <Meter value={limit === null ? 0 : used} max={limit ?? 1} tone="ink" />
    </div>
  );
}

async function exportCsv(provider?: string): Promise<void> {
  const { data } = await api<{ data: SendRecord[] }>("/emails?limit=200");
  const cell = (value: string) => {
    // A leading = + - @ would run as a formula in a spreadsheet.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const rows = data
    .filter((send) => !provider || send.provider === provider)
    .map((send) => [
      send.created_at,
      send.id,
      send.status,
      send.provider ?? "",
      send.from,
      send.to.join(" "),
      send.subject,
      send.error ?? "",
    ]);
  const head = [
    "created_at",
    "id",
    "status",
    "provider",
    "from",
    "to",
    "subject",
    "error",
  ];
  const csv = [head, ...rows]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = `sendpool-${provider ?? "all"}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
