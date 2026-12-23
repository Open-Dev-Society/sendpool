import { useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type ProviderRecord,
  type SendRecord,
  api,
  seedOf,
  triedBy,
} from "./api.ts";
import { Reading } from "./cards.tsx";
import { Volume, totals } from "./charts.tsx";
import { ProviderSettings, TestSend } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import { Log, useList, useMore, useSearch } from "./pages.tsx";
import { isCooling } from "./routing.ts";
import { track } from "./setup.tsx";
import { ServiceTable } from "./table.tsx";
import {
  Bar,
  Dialog,
  Empty,
  Icon,
  Menu,
  type MenuItem,
  clock,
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
  const connect = (
    <button type="button" className="primary" onClick={onConnect}>
      <Icon name="plus" /> Connect service
    </button>
  );
  return (
    <>
      <Bar title="Services">
        {searchable ? (
          <input
            type="search"
            aria-label="Search connected services"
            placeholder="Search"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        ) : null}
        {all.length ? connect : null}
      </Bar>
      {found.length ? (
        <>
          <ServiceTable stats={stats} providers={shown} />
          {more}
        </>
      ) : (
        <Empty>
          <p>{all.length ? "No service matches." : "No services yet."}</p>
          {all.length ? null : connect}
        </Empty>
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
  const included = provider.includedMonthly ?? 0;
  const state = !provider.enabled
    ? "Off"
    : isCooling(provider)
      ? `Resting until ${clock(provider.cooldownUntil)}`
      : "";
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
            label: "Turn on delivery tracking",
            icon: "hook" as const,
            onSelect: () =>
              run(() => track(provider), "Delivery tracking is on"),
          },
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
      label: "Copy service ID",
      icon: "copy",
      onSelect: () =>
        run(
          () => navigator.clipboard.writeText(provider.id),
          "Service ID copied",
        ),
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
          <>
            <Avatar name={provider.name} seed={seedOf(provider)} />
            <span className="cut">{provider.name}</span>
          </>
        }
      >
        {state ? <span className="flag">{state}</span> : null}
        <button type="button" onClick={() => setTesting(true)}>
          <Icon name="send" /> Send test
        </button>
        <button type="button" onClick={() => setEditing(true)}>
          <Icon name="sliders" /> Settings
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
            <p className="alert">Last try failed: {provider.lastError}</p>
          ) : null}
          <section className="readings">
            <Limit name="Sent in 30 days" value={month.sent} />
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
          <Volume stats={scoped} />
          <section className="latest">
            <header>
              <h2>Latest sends</h2>
              <a
                className="more-link"
                href={`#/sends/${encodeURIComponent(provider.id)}`}
              >
                All sends
              </a>
            </header>
            {recent.length ? (
              <Log sends={recent} providers={props.overview.providers} />
            ) : rows || failed ? (
              <Empty>
                <p>
                  {failed
                    ? "Sendpool couldn't load these sends."
                    : "Nothing in the latest 200 sends."}
                </p>
              </Empty>
            ) : (
              <ul className="log" aria-busy="true">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
                  <li key={index} className="bones">
                    <i className="bone" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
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

/** A count, and how much of its limit that is. */
function Limit({
  name,
  value,
  of,
}: { name: string; value: number; of?: number }) {
  const show = (count: number) => (count < 1e6 ? full : short)(count);
  return (
    <Reading
      title={name}
      value={show(value)}
      share={of === undefined ? undefined : of ? Math.min(1, value / of) : 0}
    >
      {of === undefined ? null : `of ${show(of)}`}
    </Reading>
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
