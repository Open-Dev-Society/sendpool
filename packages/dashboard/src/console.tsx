import { useState } from "react";
import { type Shell, isCooling } from "./App.tsx";
import {
  type DailyStat,
  type ProviderRecord,
  type SendRecord,
  api,
} from "./api.ts";
import { Blocks, Legend, Trend, VolumeChart, totals } from "./charts.tsx";
import {
  ProviderSettings,
  RoutingSettings,
  STRATEGY,
  TestSend,
} from "./forms.tsx";
import {
  Avatar,
  Dialog,
  Icon,
  Logo,
  Menu,
  type MenuItem,
  Round,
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

export function Console(props: Props) {
  const { overview, meta, stats, run, go, refresh, selected, onConnect } =
    props;
  const { providers } = overview;
  const [query, setQuery] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState<ProviderRecord | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const scoped = selected
    ? stats.filter((stat) => stat.provider === selected.id)
    : stats;
  const found = providers.filter((provider) =>
    `${provider.name} ${provider.id} ${provider.kind}`
      .toLowerCase()
      .includes((query ?? "").trim().toLowerCase()),
  );

  const actions = (provider: ProviderRecord): MenuItem[] => [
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
      label: "Copy webhook URL",
      icon: "copy",
      onSelect: () =>
        run(
          () =>
            navigator.clipboard.writeText(
              `${meta.publicUrl ?? location.origin}/hooks/providers/${provider.id}`,
            ),
          "Webhook URL copied",
        ),
    },
    {
      label: "Remove",
      icon: "trash",
      danger: true,
      onSelect: () => setRemoving(provider),
    },
  ];
  const toggle = (id: string) => setExpanded(expanded === id ? null : id);

  return (
    <div className="console">
      <aside className="sheet list">
        <header>
          <h2>Providers</h2>
          <Round
            icon="refresh"
            label="Refresh"
            outline
            onClick={() => run(refresh, "Up to date")}
          />
          <Round
            icon="plus"
            label="Connect a provider"
            outline
            onClick={onConnect}
          />
          <Round
            icon="search"
            label="Search providers"
            outline
            onClick={() => setQuery(query === null ? "" : null)}
          />
        </header>
        {query === null ? null : (
          <input
            type="search"
            aria-label="Search providers"
            placeholder="Name or type"
            // biome-ignore lint/a11y/noAutofocus: opened by the search button
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
        <ul>
          {query ? null : (
            <li className={selected ? undefined : "on"}>
              <div className="person-row">
                <button type="button" className="pick" onClick={() => go("")}>
                  <span className="avatar plain">
                    <Logo />
                  </span>
                  <span>
                    <strong>All providers</strong>
                    <Tags
                      dark={strategy(props)}
                      gray={`${providers.length} connected`}
                    />
                  </span>
                </button>
              </div>
              {selected ? null : <Today stats={stats} providers={providers} />}
            </li>
          )}
          {found.map((provider) => (
            <li
              key={provider.id}
              className={selected?.id === provider.id ? "on" : undefined}
            >
              <div className="person-row">
                <button
                  type="button"
                  className="pick"
                  aria-current={selected?.id === provider.id}
                  onClick={() => go(`p/${encodeURIComponent(provider.id)}`)}
                >
                  <Avatar name={provider.name} seed={provider.kind} />
                  <span>
                    <strong>{provider.name}</strong>
                    <Tags
                      dark={state(provider)}
                      gray={provider.id}
                      bad={state(provider) !== "Ready"}
                    />
                  </span>
                </button>
                <Menu
                  label={`${provider.name} actions`}
                  className="round outline"
                  trigger={<Icon name="dots" />}
                  items={actions(provider)}
                />
              </div>
              {selected?.id === provider.id ? (
                <Today stats={scoped} providers={[provider]} />
              ) : null}
            </li>
          ))}
        </ul>
        {found.length === 0 ? (
          <p className="empty">
            {providers.length === 0
              ? "Connect your first provider to start sending."
              : "No provider matches that."}
          </p>
        ) : null}
      </aside>

      <section className="sheet detail">
        <div className="toolbar">
          <button type="button" onClick={onConnect}>
            <Icon name="plus" /> New
          </button>
          <button type="submit" form="settings">
            <Icon name="save" /> Save
          </button>
          {selected ? (
            <button type="button" onClick={() => setRemoving(selected)}>
              <Icon name="trash" /> Delete
            </button>
          ) : null}
          <button type="button" onClick={() => run(refresh, "Up to date")}>
            <Icon name="refresh" /> Refresh
          </button>
          <button type="button" onClick={() => setTesting(true)}>
            <Icon name="send" /> Send test
          </button>
          <button
            type="button"
            onClick={() => run(() => exportCsv(selected?.id))}
          >
            <Icon name="download" /> Export CSV
          </button>
          {selected ? (
            <Menu
              label="More actions"
              className="round outline"
              align="start"
              trigger={<Icon name="dots" />}
              items={actions(selected)}
            />
          ) : null}
        </div>

        <div className="headline">
          {selected ? (
            <Avatar name={selected.name} seed={selected.kind} />
          ) : (
            <span className="avatar plain">
              <Logo />
            </span>
          )}
          <div>
            <h2>{selected?.name ?? "All providers"}</h2>
            <Tags
              dark={selected ? state(selected) : strategy(props)}
              gray={selected?.id ?? `${overview.suppressionCount} suppressed`}
              bad={selected ? state(selected) !== "Ready" : false}
            />
          </div>
          <Headline
            stats={stats}
            scoped={scoped}
            providers={providers}
            selected={selected}
          />
        </div>
        {selected?.lastError ? (
          <p className="notice">
            <Icon name="bell" /> Last error: {selected.lastError}
          </p>
        ) : null}

        <div className="cards" data-expanded={expanded ?? undefined}>
          <article className="card volume-card">
            <header>
              <Round
                icon="expand"
                label={
                  expanded === "volume"
                    ? "Show four weeks"
                    : "Show the last 14 days"
                }
                onClick={() => toggle("volume")}
              />
              <h3>Email volume</h3>
              <a className="view" href={`#/sends/${selected?.id ?? ""}`}>
                View sends <Icon name="arrow" />
              </a>
            </header>
            <VolumeChart stats={scoped} daily={expanded === "volume"} />
          </article>
          {selected ? (
            <Allowance
              provider={selected}
              expand={() => toggle("money")}
              open={expanded === "money"}
            />
          ) : (
            <Money
              {...props}
              expand={() => toggle("money")}
              open={expanded === "money"}
            />
          )}
          <article className="card settings-card">
            <header>
              <Round
                icon="expand"
                label={
                  expanded === "settings"
                    ? "Shrink settings"
                    : "Expand settings"
                }
                onClick={() => toggle("settings")}
              />
              <h3>{selected ? "Connection" : "Routing"}</h3>
              {selected ? (
                <Menu
                  label="Connection actions"
                  className="round outline"
                  trigger={<Icon name="dots" />}
                  items={actions(selected)}
                />
              ) : (
                <Round
                  icon="arrow"
                  label="Open routes"
                  outline
                  onClick={() => go("routes")}
                />
              )}
            </header>
            {selected ? (
              <ProviderSettings
                key={selected.id}
                {...props}
                provider={selected}
              />
            ) : (
              <RoutingSettings {...props} />
            )}
          </article>
        </div>
      </section>

      {testing ? (
        <TestSend
          {...props}
          provider={selected}
          onClose={() => setTesting(false)}
        />
      ) : null}
      {removing ? (
        <Dialog
          title={`Remove ${removing.name}?`}
          onClose={() => setRemoving(null)}
        >
          <p>
            Sendpool forgets its key and stops sending through it. Past sends
            stay in the log.
          </p>
          <div className="actions">
            <button type="button" onClick={() => setRemoving(null)}>
              Keep it
            </button>
            <button
              type="button"
              className="destroy"
              onClick={async () => {
                const gone = await run(
                  () =>
                    api(`/v1/providers/${removing.id}`, { method: "DELETE" }),
                  `${removing.name} removed`,
                );
                if (gone) {
                  setRemoving(null);
                  go("");
                }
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

function strategy({ overview }: Shell): string {
  const id =
    overview.routes.find((route) => route.isDefault && route.enabled)
      ?.strategy ?? "failover";
  return STRATEGY[id]?.[0] ?? id;
}

function Tags({
  dark,
  gray,
  bad,
}: { dark: string; gray: string; bad?: boolean }) {
  return (
    <span className="tags">
      <b className={bad ? "bad" : undefined}>{dark}</b>
      <i>{gray}</i>
    </span>
  );
}

function Today({
  stats,
  providers,
}: { stats: DailyStat[]; providers: ProviderRecord[] }) {
  const used = providers.reduce((sum, item) => sum + item.dailyUsed, 0);
  const limits = providers.map((item) => item.dailyLimit);
  const limit = limits.some((item) => item === null)
    ? null
    : limits.reduce<number>((sum, item) => sum + (item ?? 0), 0);
  return (
    <div className="today">
      <span>Sent today</span>
      <strong>
        {full(used)} {used === 1 ? "email" : "emails"}
      </strong>
      <small>
        <Icon name="clock" />
        {limit === null
          ? "No daily limit set"
          : `${limit === 0 ? 0 : Math.max(0, Math.round((1 - used / limit) * 100))}% of today's limit left`}
      </small>
      <Trend stats={stats} />
      <small>
        {new Date().toLocaleDateString("en", {
          weekday: "short",
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        })}
      </small>
    </div>
  );
}

function Headline({
  stats,
  scoped,
  providers,
  selected,
}: {
  stats: DailyStat[];
  scoped: DailyStat[];
  providers: ProviderRecord[];
  selected: ProviderRecord | null;
}) {
  const now = totals(scoped, 29);
  const before = totals(scoped, 59, 30);
  const bad = (sum: typeof now) => sum.failed + sum.bounced;
  const badge = (pick: (sum: typeof now) => number) => {
    if (pick(now) === 0) return null;
    if (selected) {
      const better = providers.filter(
        (provider) =>
          pick(
            totals(
              stats.filter((stat) => stat.provider === provider.id),
              29,
            ),
          ) > pick(now),
      ).length;
      return { up: true, label: `#${better + 1}`, title: "Rank by provider" };
    }
    if (pick(before) === 0) return null;
    const change = Math.round((pick(now) / pick(before) - 1) * 100);
    return {
      up: change >= 0,
      label: `${Math.abs(change)}%`,
      title: "Against the 30 days before",
    };
  };
  const rows = [
    { label: "Sent", value: now.sent, badge: badge((sum) => sum.sent) },
    {
      label: "Delivered",
      value: now.delivered,
      badge: badge((sum) => sum.delivered),
    },
    { label: "Failed", value: bad(now), badge: badge(bad), bad: true },
  ];
  return (
    <dl title="Last 30 days">
      {rows.map((row) => (
        <div key={row.label}>
          <dd>{short(row.value)}</dd>
          <dt>{row.label}</dt>
          {row.badge ? (
            <span
              className={row.bad ? "bad" : undefined}
              title={row.badge.title}
            >
              <i
                className={row.badge.up && !(selected && row.bad) ? "" : "down"}
              />
              {row.badge.label}
            </span>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

type Expand = { expand: () => void; open: boolean };

function Allowance({
  provider,
  expand,
  open,
}: { provider: ProviderRecord } & Expand) {
  const monthly = provider.monthlyLimit !== null;
  const limit = provider.monthlyLimit ?? provider.dailyLimit;
  const used = monthly ? provider.monthlyUsed : provider.dailyUsed;
  const left = limit === null ? null : Math.max(0, limit - used);
  const period = monthly || limit === null ? "this month" : "today";
  return (
    <article className="card money-card">
      <header>
        <Round
          icon="expand"
          label={open ? "Shrink limits" : "Expand limits"}
          onClick={expand}
        />
        <h3>Allowance</h3>
        <a className="view" href={provider.id ? "#/routes" : "#/"}>
          View routing <Icon name="arrow" />
        </a>
      </header>
      <div className="money">
        <div>
          <strong>
            {left === null ? full(provider.monthlyUsed) : full(left)}
          </strong>
          <span>
            {left === null ? "Sent this month, no limit" : `Left ${period}`}
          </span>
        </div>
        <Blocks
          values={[
            left ?? 0,
            Math.max(0, provider.monthlyUsed - provider.dailyUsed),
            provider.dailyUsed,
          ]}
        />
      </div>
      <Legend
        green={left === null ? "No limit set" : `Left ${period}`}
        lilac="Used earlier"
        hatch="Used today"
      />
    </article>
  );
}

function Money({ savings, overview, expand, open }: Shell & Expand) {
  const base = overview.providers.find(
    (provider) => provider.id === savings?.baselineProvider,
  );
  const priced = savings ? savings.emails - savings.unpricedEmails : 0;
  const saved = priced > 0 ? (savings?.saved ?? null) : null;
  const paid = priced - (savings?.freeEmails ?? 0);
  return (
    <article className="card money-card">
      <header>
        <Round
          icon="expand"
          label={open ? "Shrink savings" : "Expand savings"}
          onClick={expand}
        />
        <h3>{saved !== null && saved < 0 ? "Extra cost" : "Money saved"}</h3>
        <a className="view" href="#/routes">
          View routing <Icon name="arrow" />
        </a>
      </header>
      <div className="money">
        <div>
          <strong>{saved === null ? "–" : usd(Math.abs(saved))}</strong>
          <span>
            {saved === null
              ? "Add a price per 1,000 to see savings"
              : `${saved < 0 ? "More" : "Less"} than sending all through ${base?.name ?? "one provider"}`}
          </span>
        </div>
        <Blocks
          values={[
            savings?.freeEmails ?? 0,
            paid,
            savings?.unpricedEmails ?? 0,
          ]}
        />
      </div>
      <Legend green="Free emails" lilac="Paid emails" hatch="No price set" />
    </article>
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
