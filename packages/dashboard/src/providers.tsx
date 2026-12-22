import { useState } from "react";
import type { Shell } from "./App.tsx";
import { type ProviderRecord, type SendRecord, api, seedOf } from "./api.ts";
import { Split, VolumeChart, totals } from "./charts.tsx";
import { ProviderSettings, TestSend } from "./forms.tsx";
import { isCooling } from "./routing.ts";
import {
  Avatar,
  Dialog,
  Icon,
  Menu,
  type MenuItem,
  full,
  short,
  usd,
} from "./ui.tsx";

type Props = Shell & {
  selected: ProviderRecord | null;
  onConnect: () => void;
};

function state(provider: ProviderRecord): string {
  if (!provider.enabled) return "Off";
  if (isCooling(provider)) return "Resting";
  return provider.lastError ? "Failing" : "Ready";
}

const TONE: Record<string, string> = { Ready: "good", Off: "idle" };

export function ProvidersPage(props: Props) {
  const { overview, stats, selected, onConnect } = props;
  const [query, setQuery] = useState("");
  const found = overview.providers.filter((provider) =>
    `${provider.name} ${provider.id} ${seedOf(provider)}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  if (!selected)
    return (
      <section className="sheet page">
        <div className="empty">
          <p>No email service is connected yet.</p>
          <button type="button" className="primary" onClick={onConnect}>
            Connect a service
          </button>
        </div>
      </section>
    );
  return (
    <div className="services-page">
      <aside className="sheet list">
        <header>
          <h2>Services</h2>
          <span>{overview.providers.length}</span>
        </header>
        <input
          type="search"
          aria-label="Search connected services"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul>
          {found.map((provider) => (
            <li key={provider.id}>
              <a
                href={`#/p/${encodeURIComponent(provider.id)}`}
                aria-current={selected.id === provider.id}
              >
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span>
                  <strong>{provider.name}</strong>
                  <small>{provider.id}</small>
                </span>
                <span className={`status ${TONE[state(provider)] ?? "bad"}`}>
                  {state(provider)}
                </span>
              </a>
            </li>
          ))}
        </ul>
        {found.length === 0 ? (
          <p className="empty">No service matches that.</p>
        ) : null}
      </aside>
      <Detail
        key={selected.id}
        {...props}
        provider={selected}
        scoped={stats.filter((stat) => stat.provider === selected.id)}
      />
    </div>
  );
}

function Detail(
  props: Props & { provider: ProviderRecord; scoped: Shell["stats"] },
) {
  const { meta, run, go, provider, scoped } = props;
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const month = totals(scoped, 29);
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
    <div className="detail">
      <section className="sheet headline">
        <Avatar name={provider.name} seed={seedOf(provider)} />
        <div className="who">
          <h2 title={provider.name}>{provider.name}</h2>
          <p>
            <span className={`status ${TONE[state(provider)] ?? "bad"}`}>
              {state(provider)}
            </span>
            <span title={provider.id}>{provider.id}</span>
          </p>
        </div>
        <dl title="Last 30 days">
          <div>
            <dd>{short(month.sent)}</dd>
            <dt>Sent</dt>
          </div>
          <div>
            <dd>{short(month.delivered)}</dd>
            <dt>Delivered</dt>
          </div>
          <div>
            <dd>{short(month.failed + month.bounced)}</dd>
            <dt>Failed</dt>
          </div>
        </dl>
        <button
          type="button"
          className="outline"
          onClick={() => setTesting(true)}
        >
          <Icon name="send" /> Send test
        </button>
        <Menu
          label={`${provider.name} actions`}
          className="round outline"
          trigger={<Icon name="dots" />}
          items={actions}
        />
        {provider.lastError ? (
          <p className="notice">
            <Icon name="bell" /> Last error: {provider.lastError}
          </p>
        ) : null}
      </section>
      <Allowance provider={provider} />
      <section className="sheet volume-card">
        <header>
          <h2>Volume</h2>
          <a
            className="view"
            href={`#/sends/${encodeURIComponent(provider.id)}`}
          >
            View sends <Icon name="arrow" />
          </a>
        </header>
        <VolumeChart stats={scoped} daily={false} />
      </section>
      <section className="sheet settings-card">
        <header>
          <h2>Connection and price</h2>
        </header>
        <ProviderSettings {...props} />
      </section>

      {testing ? (
        <TestSend {...props} onClose={() => setTesting(false)} />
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
    </div>
  );
}

/** Free emails first, because that is what cost routing spends first. */
function Allowance({ provider }: { provider: ProviderRecord }) {
  const included = provider.includedMonthly ?? 0;
  const free = Math.max(0, included - provider.monthlyUsed);
  const limits = [
    ["Today", provider.dailyUsed, provider.dailyLimit],
    ["This month", provider.monthlyUsed, provider.monthlyLimit],
  ] as const;
  return (
    <section className="saved">
      <h2>{included > 0 ? "Free emails left" : "Sent this month"}</h2>
      <p className="big">{full(included > 0 ? free : provider.monthlyUsed)}</p>
      <p>
        {included > 0
          ? `Of ${full(included)} each month. `
          : "No free emails entered. "}
        {provider.costPerThousand === null
          ? "Add a price so cost routing can compare it."
          : `${included > 0 ? "After that, " : ""}${usd(provider.costPerThousand)} per 1,000.`}
      </p>
      {limits.map(([name, used, limit]) => (
        <div className="limit" key={name}>
          <span>{name}</span>
          <span>
            {limit === null
              ? `${full(used)} sent, no limit`
              : `${full(used)} of ${full(limit)}`}
          </span>
          <Split
            label={`${name}: ${used} used${limit === null ? "" : ` of ${limit}`}`}
            parts={[
              {
                tone: "ink",
                value: limit === null ? 0 : Math.min(used, limit),
              },
              {
                tone: "paid",
                value: limit === null ? 1 : Math.max(0, limit - used),
              },
            ]}
          />
        </div>
      ))}
    </section>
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
