import { useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type ProviderRecord,
  type SendRecord,
  api,
  seedOf,
  triedBy,
} from "./api.ts";
import { Stat } from "./cards.tsx";
import { ServiceVolume, totals } from "./charts.tsx";
import { DocLink } from "./docs.tsx";
import { ProviderSettings, TestSend } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import { Welcome } from "./overview.tsx";
import { useList, useSearch } from "./pages.tsx";
import { track } from "./setup.tsx";
import { Badge, serviceState } from "./status.tsx";
import { Price, SendTable, ServiceTable, useMore } from "./table.tsx";
import {
  Bar,
  Dialog,
  Empty,
  Fact,
  Icon,
  Menu,
  type MenuItem,
  Switch,
  full,
  short,
} from "./ui.tsx";

export function ServicesPage({
  overview,
  stats,
  onConnect,
}: Shell & { onConnect: () => void }) {
  const [query, search] = useSearch();
  const all = overview.providers;
  // A handful can be seen at a glance.
  const searchable = all.length > 8;
  const found = all.filter(
    (provider) =>
      !searchable ||
      `${provider.name} ${provider.id} ${seedOf(provider)}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const { shown, more } = useMore(found, query);
  return (
    <>
      <Bar title="Services" count={all.length ? full(all.length) : undefined}>
        {searchable ? (
          <input
            type="search"
            aria-label="Search connected services"
            placeholder="Search"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        ) : null}
        {all.length ? (
          <button type="button" className="primary" onClick={onConnect}>
            <Icon name="plus" /> Connect service
          </button>
        ) : null}
      </Bar>
      {found.length ? (
        <>
          <ServiceTable stats={stats} providers={shown} />
          {more}
        </>
      ) : all.length ? (
        <Empty title="No service matches" />
      ) : (
        <div className="page">
          <Welcome onConnect={onConnect}>
            <DocLink page="connect">How to connect one</DocLink>
          </Welcome>
        </div>
      )}
    </>
  );
}

export function ServicePage(props: Shell & { provider: ProviderRecord }) {
  const { meta, stats, run, go, provider } = props;
  const [testing, setTesting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { rows, failed, load } = useList<SendRecord>(
    "/emails?limit=200",
    run,
    props.overview.sends[0]?.id,
  );
  const recent = (rows ?? [])
    .filter((send) => triedBy(send, provider.id))
    .slice(0, 8);
  const scoped = stats.filter((stat) => stat.provider === provider.id);
  const month = totals(scoped, 29);
  const tries = month.sent + month.failed;
  const included = provider.includedMonthly ?? 0;
  const [state, tone] = serviceState(provider);
  const entry = meta.providers.find((item) => item.id === provider.kind);
  // Plain SMTP has no delivery events to post back.
  const tracks = provider.kind !== "smtp";
  const actions: MenuItem[] = [
    {
      label: "Export sends as CSV",
      icon: "download",
      onSelect: () => run(() => exportCsv(provider.id)),
    },
    {
      label: "Remove service",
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
          <span className="named">
            <Avatar name={provider.name} seed={seedOf(provider)} />
            <span className="cut">{provider.name}</span>
          </span>
        }
        mark={<Badge tone={tone}>{state}</Badge>}
      >
        <Switch
          label={provider.enabled ? "On" : "Off"}
          on={provider.enabled}
          onChange={(enabled) =>
            run(
              () =>
                api(`/v1/providers/${provider.id}`, {
                  method: "PATCH",
                  body: { enabled },
                }),
              `${provider.name} is ${enabled ? "on" : "off"}`,
            )
          }
        />
        <button type="button" onClick={() => setTesting(true)}>
          <Icon name="flask" /> Send test
        </button>
        <button type="button" onClick={() => setEditing(true)}>
          <Icon name="sliders" /> Settings
        </button>
        <Menu
          label={`${provider.name} actions`}
          className="bare"
          trigger={<Icon name="dots" />}
          items={actions}
        />
      </Bar>
      {provider.lastError ? (
        <p className={tone === "bad" ? "alert bad" : "alert"}>
          <Icon name="warn" />
          <span>
            <b>{provider.lastError}</b>{" "}
            {provider.enabled
              ? tone === "bad"
                ? "Other services take its emails."
                : "It still gets emails."
              : null}
          </span>
        </p>
      ) : null}
      <div className="beside">
        <div className="page">
          <section className="stats" aria-label="Totals">
            <Stat
              title="Sent in 30 days"
              value={full(month.sent)}
              share={tries ? month.sent / tries : 0}
              tone="good"
            >
              {tries
                ? `${((month.sent / tries) * 100).toFixed(1)}% of tries accepted`
                : "No tries yet"}
            </Stat>
            {included ? (
              <Limit
                name="Free emails left"
                value={Math.max(0, included - provider.monthlyUsed)}
                of={included}
              />
            ) : null}
            {provider.dailyLimit === null ? null : (
              <Limit
                name="Sent today"
                value={provider.dailyUsed}
                of={provider.dailyLimit}
              />
            )}
            {/* The same number as the free emails says nothing new. */}
            {provider.monthlyLimit === null ||
            provider.monthlyLimit === included ? null : (
              <Limit
                name="Sent this month"
                value={provider.monthlyUsed}
                of={provider.monthlyLimit}
              />
            )}
          </section>
          <ServiceVolume stats={scoped} />
          <section className="card latest">
            <header>
              <h2>Latest sends</h2>
              <a href={`#/sends/${encodeURIComponent(provider.id)}`}>
                All sends
              </a>
            </header>
            {recent.length ? (
              <SendTable sends={recent} providers={props.overview.providers} />
            ) : rows || failed ? (
              <Empty>
                <p>
                  {failed
                    ? "Sendpool couldn't load these sends."
                    : "Nothing in the latest 200 sends."}
                </p>
              </Empty>
            ) : (
              <div className="bones" aria-busy="true">
                {[0, 1, 2, 3].map((index) => (
                  <i key={index} className="bone" />
                ))}
              </div>
            )}
          </section>
        </div>
        <aside className="facts" aria-label="Details">
          <h2>Details</h2>
          <dl>
            <Fact name="Connected as">{entry?.name ?? provider.kind}</Fact>
            <Fact name="Price now">
              <span>
                <Price provider={provider} />
              </span>
            </Fact>
            <Fact name="Place in order">{provider.priority}</Fact>
            <Fact name="Daily limit">{limitOf(provider.dailyLimit)}</Fact>
            <Fact name="Monthly limit">{limitOf(provider.monthlyLimit)}</Fact>
            <Fact name="Service ID" copy={provider.id} run={run} />
            {tracks ? (
              <Fact
                name="Webhook URL"
                copy={`${meta.publicUrl ?? location.origin}/hooks/providers/${provider.id}`}
                run={run}
              />
            ) : null}
          </dl>
          {tracks ? (
            <>
              <button
                type="button"
                onClick={() =>
                  run(() => track(provider), "Delivery tracking is on")
                }
              >
                <Icon name="hook" /> Turn on delivery tracking
              </button>
              <DocLink page="delivery" section="Turn on delivery tracking">
                What it does
              </DocLink>
            </>
          ) : null}
        </aside>
      </div>

      {editing ? (
        <Dialog
          title={`${provider.name} settings`}
          mark={<Avatar name={provider.name} seed={seedOf(provider)} />}
          onClose={() => setEditing(false)}
        >
          <ProviderSettings {...props} onClose={() => setEditing(false)} />
        </Dialog>
      ) : null}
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
          <p>Its key is deleted. Past sends stay.</p>
          <div className="actions">
            <button type="button" onClick={() => setRemoving(false)}>
              Keep service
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
              Remove service
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

const limitOf = (limit: number | null) =>
  limit === null ? "None" : full(limit);

/** A count, and how much of its limit that is. */
function Limit({
  name,
  value,
  of,
}: { name: string; value: number; of: number }) {
  const show = (count: number) => (count < 1e6 ? full : short)(count);
  return (
    <Stat title={name} value={show(value)} share={of ? value / of : 0}>
      of {show(of)}
    </Stat>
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
    .filter((send) => !provider || triedBy(send, provider))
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
