import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  type CatalogEntry,
  type Meta,
  type Overview,
  type ProviderRecord,
  type RouteRecord,
  type SendRecord,
  type Suppression,
  api,
  clearKey,
  saveKey,
  savedKey,
} from "./api.ts";

type View = "overview" | "providers" | "sends" | "routes" | "suppressions";

export function App() {
  const [key, setKey] = useState(savedKey);
  const [authed, setAuthed] = useState(false);
  const [view, setView] = useState<View>("overview");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const [nextOverview, nextMeta] = await Promise.all([
      api<Overview>("/v1/overview"),
      api<Meta>("/v1/meta"),
    ]);
    setOverview(nextOverview);
    setMeta(nextMeta);
    setAuthed(true);
  }, []);

  useEffect(() => {
    if (!key) return;
    refresh().catch((err: unknown) => {
      setAuthed(false);
      setError(
        err instanceof Error ? err.message : "Could not reach Sendpool.",
      );
    });
  }, [key, refresh]);

  if (!authed) {
    return (
      <div className="login-wrap">
        <form
          className="login"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const next = String(data.get("key") ?? "").trim();
            setError("");
            saveKey(next);
            setKey(next);
          }}
        >
          <Brand />
          <h1>Open the console</h1>
          <p className="lede">
            The dashboard uses the same API key as your apps. It stays in this
            browser.
          </p>
          <label>
            API key
            <input
              name="key"
              type="password"
              autoComplete="current-password"
              required
              defaultValue={key}
            />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button className="primary" type="submit">
            Continue
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="rail">
        <Brand />
        <nav>
          {(
            [
              "overview",
              "providers",
              "sends",
              "routes",
              "suppressions",
            ] as const
          ).map((item) => (
            <button
              key={item}
              type="button"
              aria-current={view === item ? "page" : undefined}
              onClick={() => setView(item)}
            >
              {label(item)}
            </button>
          ))}
        </nav>
        <footer>
          <div>v{overview?.version}</div>
          <button
            type="button"
            onClick={() => {
              clearKey();
              setKey("");
              setAuthed(false);
            }}
          >
            Forget API key
          </button>
        </footer>
      </aside>
      <main className="main">
        {error ? <p className="error">{error}</p> : null}
        {view === "overview" && overview ? (
          <OverviewPage overview={overview} />
        ) : null}
        {view === "providers" && overview && meta ? (
          <ProvidersPage
            overview={overview}
            meta={meta}
            onChange={refresh}
            onError={setError}
          />
        ) : null}
        {view === "sends" ? (
          <SendsPage initial={overview?.sends ?? []} />
        ) : null}
        {view === "routes" && overview && meta ? (
          <RoutesPage
            overview={overview}
            meta={meta}
            onChange={refresh}
            onError={setError}
          />
        ) : null}
        {view === "suppressions" ? (
          <SuppressionsPage onError={setError} />
        ) : null}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="6" fill="#e25b1a" />
        <path
          d="M6 10h8M6 16h13M6 22h8"
          stroke="#fffaf3"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M15 10c6 0 8 4 11 6-3 2-5 6-11 6"
          fill="none"
          stroke="#1a2330"
          strokeWidth="2"
        />
      </svg>
      <div>
        <strong>Sendpool</strong>
        <span>Open Dev Society</span>
      </div>
    </div>
  );
}

function OverviewPage({ overview }: { overview: Overview }) {
  const route = overview.routes.find((item) => item.isDefault);
  return (
    <>
      <header className="page">
        <div>
          <h1>Router</h1>
          <p className="lede">
            Default strategy: {route?.strategy ?? "failover"}.{" "}
            {overview.suppressionCount} suppressed address
            {overview.suppressionCount === 1 ? "" : "es"}. Ceilings are the ones
            you set. Sendpool does not read a provider's live plan.
          </p>
        </div>
      </header>
      <div className="grid">
        {overview.providers.map((provider) => (
          <ProviderCard key={provider.id} provider={provider} />
        ))}
      </div>
      <h2 style={{ margin: "28px 0 12px" }}>Recent sends</h2>
      <SendTable sends={overview.sends} />
    </>
  );
}

function ProviderCard({ provider }: { provider: ProviderRecord }) {
  const cooling =
    provider.cooldownUntil != null &&
    new Date(provider.cooldownUntil).getTime() > Date.now();
  const status = !provider.enabled
    ? "Disabled"
    : cooling
      ? "Cooling down"
      : provider.lastError
        ? "Last send failed"
        : "Ready";
  const tone =
    !provider.enabled || provider.lastError ? "bad" : cooling ? "warn" : "ok";
  return (
    <article className="card">
      <header>
        <div>
          <h3>{provider.name}</h3>
          <div className="kind">
            {provider.kind} · {provider.id}
          </div>
        </div>
        <span className={`pill ${tone}`}>{status}</span>
      </header>
      <Meter
        label="Today (UTC)"
        used={provider.dailyUsed}
        limit={provider.dailyLimit}
      />
      <Meter
        label="This month (UTC)"
        used={provider.monthlyUsed}
        limit={provider.monthlyLimit}
      />
      <div className="kind">
        Priority {provider.priority} · ${provider.costPerThousand.toFixed(2)} /
        1,000
      </div>
      {provider.lastError ? (
        <p className="error">{provider.lastError}</p>
      ) : null}
    </article>
  );
}

function Meter({
  label,
  used,
  limit,
}: { label: string; used: number; limit: number | null }) {
  const ratio = limit == null || limit === 0 ? 0 : used / limit;
  const tone =
    limit == null ? "" : ratio >= 1 ? "bad" : ratio >= 0.8 ? "warn" : "";
  return (
    <div>
      <div className="meter-label">
        <span>{label}</span>
        <span>
          {limit == null ? `${used} sent, no ceiling` : `${used} / ${limit}`}
        </span>
      </div>
      <div className={`meter ${tone}`}>
        <div
          style={{
            width: limit == null ? "6%" : `${Math.min(100, ratio * 100)}%`,
          }}
        />
      </div>
    </div>
  );
}

function SendTable({
  sends,
  onOpen,
}: { sends: SendRecord[]; onOpen?: (send: SendRecord) => void }) {
  if (sends.length === 0) return <p className="lede">No sends yet.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>To</th>
            <th>Subject</th>
            <th>Provider</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {sends.map((send) => (
            <tr
              key={send.id}
              className={onOpen ? "clickable" : undefined}
              tabIndex={onOpen ? 0 : undefined}
              onClick={() => onOpen?.(send)}
              onKeyDown={(event) => {
                if (!onOpen) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(send);
                }
              }}
            >
              <td className="mono">
                {send.created_at.replace("T", " ").slice(0, 19)}
              </td>
              <td>{send.to.join(", ")}</td>
              <td>{send.subject}</td>
              <td className="mono">{send.provider ?? "—"}</td>
              <td>
                {send.status}
                {send.error ? `: ${send.error}` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProvidersPage({
  overview,
  meta,
  onChange,
  onError,
}: {
  overview: Overview;
  meta: Meta;
  onChange: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState<ProviderRecord | null>(null);
  return (
    <>
      <header className="page">
        <div>
          <h1>Providers</h1>
          <p className="lede">
            One account per provider. Keys are encrypted at rest with
            SENDPOOL_SECRET and are not shown again.
          </p>
        </div>
      </header>
      <div className="grid" style={{ marginBottom: 18 }}>
        {overview.providers.map((provider) => (
          <article className="card" key={provider.id}>
            <header>
              <div>
                <h3>{provider.name}</h3>
                <div className="kind">{provider.id}</div>
              </div>
              <span className="pill">{provider.enabled ? "On" : "Off"}</span>
            </header>
            <p className="hint">
              Webhook{" "}
              {meta.publicUrl
                ? `${meta.publicUrl}/hooks/providers/${provider.id}`
                : `/hooks/providers/${provider.id}`}
            </p>
            <div className="actions">
              <button
                className="ghost"
                type="button"
                onClick={() => setEditing(provider)}
              >
                Edit
              </button>
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  run(onError, async () => {
                    await api(`/v1/providers/${provider.id}`, {
                      method: "PATCH",
                      body: {
                        enabled: !provider.enabled,
                        kind: provider.kind,
                        name: provider.name,
                      },
                    });
                    await onChange();
                  });
                }}
              >
                {provider.enabled ? "Disable" : "Enable"}
              </button>
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  if (
                    !confirm(
                      `Remove ${provider.name}? Past sends stay in the log.`,
                    )
                  )
                    return;
                  run(onError, async () => {
                    await api(`/v1/providers/${provider.id}`, {
                      method: "DELETE",
                    });
                    await onChange();
                  });
                }}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
      <ProviderForm
        key={editing?.id ?? "new"}
        meta={meta}
        existing={editing}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          return onChange();
        }}
        onError={onError}
      />
    </>
  );
}

function ProviderForm({
  meta,
  existing,
  onSaved,
  onCancel,
  onError,
}: {
  meta: Meta;
  existing: ProviderRecord | null;
  onSaved: () => Promise<void>;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const [kind, setKind] = useState(
    existing?.kind ?? meta.providers[0]?.id ?? "mock",
  );
  const entry =
    meta.providers.find((item) => item.id === kind) ?? meta.providers[0];
  if (!entry) return null;
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = readForm(event);
        const secrets: Record<string, string> = {};
        for (const field of entry.secretFields) {
          const value = data.get(`secret.${field.key}`)?.toString() ?? "";
          if (value) secrets[field.key] = value;
        }
        const config: Record<string, string> = {};
        for (const field of entry.configFields) {
          const value = data.get(`config.${field.key}`)?.toString() ?? "";
          if (value) config[field.key] = value;
        }
        const body = {
          id: existing ? undefined : blank(data.get("id")),
          kind,
          name: String(data.get("name") ?? ""),
          secrets,
          config,
          priority: numberOrUndefined(data.get("priority")),
          costPerThousand: numberOrUndefined(data.get("cost")),
          dailyLimit: limitOrNull(data.get("daily")),
          monthlyLimit: limitOrNull(data.get("monthly")),
          enabled: data.get("enabled") === "on",
        };
        run(onError, async () => {
          await api(
            existing ? `/v1/providers/${existing.id}` : "/v1/providers",
            {
              method: existing ? "PATCH" : "POST",
              body,
            },
          );
          await onSaved();
        });
      }}
    >
      <h2>{existing ? `Edit ${existing.name}` : "Connect a provider"}</h2>
      <label>
        Provider
        <select
          value={kind}
          onChange={(event) => setKind(event.target.value)}
          disabled={Boolean(existing)}
        >
          {meta.providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {entry.summary} <a href={entry.docsUrl}>Docs</a>
      </p>
      {entry.tosNote ? (
        <p className="notice">
          {entry.tosNote} Sendpool will not create accounts for you.
        </p>
      ) : null}
      <label>
        Name
        <input
          name="name"
          required
          defaultValue={existing?.name ?? entry.name}
        />
      </label>
      {existing ? null : (
        <label>
          Id
          <input
            name="id"
            placeholder="optional slug, generated from the name if empty"
          />
        </label>
      )}
      {entry.secretFields.map((field) => (
        <label key={field.key}>
          {field.label}
          <input
            name={`secret.${field.key}`}
            type="password"
            placeholder={
              existing ? "Saved. Leave blank to keep it." : field.placeholder
            }
            autoComplete="off"
          />
          {field.hint ? <span className="hint">{field.hint}</span> : null}
        </label>
      ))}
      {entry.configFields.map((field) =>
        field.options ? (
          <label key={field.key}>
            {field.label}
            <select
              name={`config.${field.key}`}
              defaultValue={
                existing?.config[field.key] ?? field.options[0]?.value
              }
            >
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {field.hint ? <span className="hint">{field.hint}</span> : null}
          </label>
        ) : (
          <label key={field.key}>
            {field.label}
            <input
              name={`config.${field.key}`}
              placeholder={field.placeholder}
              defaultValue={existing?.config[field.key] ?? ""}
            />
            {field.hint ? <span className="hint">{field.hint}</span> : null}
          </label>
        ),
      )}
      <label>
        Priority
        <input
          name="priority"
          type="number"
          defaultValue={existing?.priority ?? 100}
        />
        <span className="hint">Lower numbers are tried first by failover.</span>
      </label>
      <label>
        Cost per 1,000 (USD)
        <input
          name="cost"
          type="number"
          min="0"
          step="0.01"
          defaultValue={existing?.costPerThousand ?? 0}
        />
        <span className="hint">
          You type this. Sendpool does not fetch prices. Unset means 0, which
          wins a cost route.
        </span>
      </label>
      <label>
        Daily ceiling
        <input
          name="daily"
          type="number"
          min="0"
          placeholder="blank = no ceiling"
          defaultValue={existing?.dailyLimit ?? ""}
        />
      </label>
      <label>
        Monthly ceiling
        <input
          name="monthly"
          type="number"
          min="0"
          placeholder="blank = no ceiling"
          defaultValue={existing?.monthlyLimit ?? ""}
        />
      </label>
      {entry.preset ? (
        <p className="hint">
          Free-plan figures as of {entry.preset.asOf}:{" "}
          {entry.preset.daily != null
            ? `${entry.preset.daily}/day`
            : "no daily figure"}
          {entry.preset.monthly != null
            ? `, ${entry.preset.monthly}/month`
            : ""}
          . {entry.preset.note} <a href={entry.preset.source}>Source</a>. Paste
          them yourself if this account is actually on that plan.
        </p>
      ) : null}
      <label className="checks">
        <input
          name="enabled"
          type="checkbox"
          defaultChecked={existing?.enabled ?? true}
        />{" "}
        Enabled
      </label>
      <div className="actions">
        <button className="primary" type="submit">
          {existing ? "Save" : "Connect"}
        </button>
        {existing ? (
          <button className="ghost" type="button" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function SendsPage({ initial }: { initial: SendRecord[] }) {
  const [sends, setSends] = useState(initial);
  const [open, setOpen] = useState<SendRecord | null>(null);
  useEffect(() => {
    api<{ data: SendRecord[] }>("/emails?limit=50")
      .then((result) => setSends(result.data))
      .catch(() => undefined);
  }, []);
  return (
    <>
      <header className="page">
        <div>
          <h1>Sends</h1>
          <p className="lede">
            Message bodies are not stored. Attempts show which provider failed
            and which one accepted.
          </p>
        </div>
      </header>
      <SendTable
        sends={sends}
        onOpen={(send) => {
          api<SendRecord>(`/emails/${send.id}`)
            .then(setOpen)
            .catch(() => setOpen(send));
        }}
      />
      {open ? (
        <article className="card" style={{ marginTop: 14 }}>
          <header>
            <h2>{open.subject}</h2>
            <button
              className="ghost"
              type="button"
              onClick={() => setOpen(null)}
            >
              Close
            </button>
          </header>
          <p className="mono">{open.id}</p>
          <ul>
            {open.attempts.map((attempt) => (
              <li key={`${attempt.provider}-${attempt.status}`}>
                {attempt.provider}: {attempt.status}
                {attempt.error ? ` — ${attempt.error}` : ""}
              </li>
            ))}
          </ul>
          {open.events && open.events.length > 0 ? (
            <ul>
              {open.events.map((event) => (
                <li key={event.id}>
                  {event.type}
                  {event.email ? ` · ${event.email}` : ""}
                  {event.reason ? ` · ${event.reason}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </article>
      ) : null}
    </>
  );
}

function RoutesPage({
  overview,
  meta,
  onChange,
  onError,
}: {
  overview: Overview;
  meta: Meta;
  onChange: () => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <>
      <header className="page">
        <div>
          <h1>Routes</h1>
          <p className="lede">
            A tag or from-domain picks a route. Otherwise the default route's
            strategy orders every enabled provider. A per-request provider still
            wins.
          </p>
        </div>
      </header>
      <div className="grid" style={{ marginBottom: 18 }}>
        {overview.routes.map((route) => (
          <article className="card" key={route.id}>
            <header>
              <h3>{route.name}</h3>
              <span className="pill">
                {route.isDefault ? "Default" : route.strategy}
              </span>
            </header>
            <p>
              {
                meta.strategies.find((item) => item.id === route.strategy)
                  ?.summary
              }
            </p>
            <p className="hint">
              {route.tag ? `Tag ${route.tag}. ` : ""}
              {route.fromDomain ? `From ${route.fromDomain}. ` : ""}
              {route.providerIds?.length
                ? `Pool: ${route.providerIds.join(", ")}`
                : "Pool: every enabled provider"}
            </p>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                if (!confirm(`Delete route ${route.name}?`)) return;
                run(onError, async () => {
                  await api(`/v1/routes/${route.id}`, { method: "DELETE" });
                  await onChange();
                });
              }}
            >
              Delete
            </button>
          </article>
        ))}
      </div>
      <RouteForm
        providers={overview.providers}
        strategies={meta.strategies}
        onError={onError}
        onSaved={onChange}
      />
    </>
  );
}

function RouteForm({
  providers,
  strategies,
  onSaved,
  onError,
}: {
  providers: ProviderRecord[];
  strategies: Meta["strategies"];
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = readForm(event);
        const providerIds = providers
          .filter((provider) => data.get(`pool.${provider.id}`) === "on")
          .map((provider) => provider.id);
        run(onError, async () => {
          await api("/v1/routes", {
            method: "POST",
            body: {
              name: String(data.get("name") ?? ""),
              strategy: String(data.get("strategy") ?? "failover"),
              tag: blank(data.get("tag")),
              fromDomain: blank(data.get("fromDomain")),
              providerIds: providerIds.length ? providerIds : null,
              isDefault: data.get("isDefault") === "on",
              enabled: true,
            },
          });
          event.currentTarget.reset();
          await onSaved();
        });
      }}
    >
      <h2>New route</h2>
      <label>
        Name
        <input name="name" required />
      </label>
      <label>
        Strategy
        <select name="strategy">
          {strategies.map((strategy) => (
            <option key={strategy.id} value={strategy.id}>
              {strategy.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Match tag value
        <input name="tag" placeholder="receipts" />
      </label>
      <label>
        Match from-domain
        <input name="fromDomain" placeholder="billing.example.com" />
      </label>
      <fieldset>
        <legend>Limit the pool</legend>
        <div className="checks">
          {providers.map((provider) => (
            <label key={provider.id}>
              <input type="checkbox" name={`pool.${provider.id}`} />{" "}
              {provider.name}
            </label>
          ))}
        </div>
        <p className="hint">
          Leave all unchecked to use every enabled provider.
        </p>
      </fieldset>
      <label className="checks">
        <input type="checkbox" name="isDefault" /> Make this the default route
      </label>
      <button className="primary" type="submit">
        Save route
      </button>
    </form>
  );
}

function SuppressionsPage({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<Suppression[]>([]);
  const load = useCallback(() => {
    api<{ data: Suppression[] }>("/v1/suppressions")
      .then((result) => setRows(result.data))
      .catch((err: unknown) => {
        onError(
          err instanceof Error ? err.message : "Could not load suppressions.",
        );
      });
  }, [onError]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <>
      <header className="page">
        <div>
          <h1>Suppressions</h1>
          <p className="lede">
            A hard bounce, complaint, or unsubscribe on any provider blocks that
            address on the others. Soft bounces are recorded and not suppressed.
          </p>
        </div>
      </header>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const data = readForm(event);
          run(onError, async () => {
            await api("/v1/suppressions", {
              method: "POST",
              body: {
                email: String(data.get("email") ?? ""),
                reason: "manual",
              },
            });
            event.currentTarget.reset();
            load();
          });
        }}
      >
        <label>
          Email
          <input
            name="email"
            type="email"
            required
            placeholder="person@example.com"
          />
        </label>
        <button className="primary" type="submit">
          Suppress
        </button>
      </form>
      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table>
          <thead>
            <tr>
              <th>Email</th>
              <th>Reason</th>
              <th>Source</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email}>
                <td>{row.email}</td>
                <td>
                  {row.reason}
                  {row.detail ? ` · ${row.detail}` : ""}
                </td>
                <td className="mono">{row.sourceProvider ?? "manual"}</td>
                <td>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => {
                      run(onError, async () => {
                        await api(
                          `/v1/suppressions/${encodeURIComponent(row.email)}`,
                          { method: "DELETE" },
                        );
                        load();
                      });
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function label(view: View): string {
  if (view === "overview") return "Overview";
  if (view === "providers") return "Providers";
  if (view === "sends") return "Sends";
  if (view === "routes") return "Routes";
  return "Suppressions";
}

function readForm(event: FormEvent<HTMLFormElement>): FormData {
  return new FormData(event.currentTarget);
}

function blank(value: FormDataEntryValue | null): string | null {
  const text = value?.toString().trim() ?? "";
  return text || null;
}

function numberOrUndefined(
  value: FormDataEntryValue | null,
): number | undefined {
  const text = value?.toString() ?? "";
  if (!text) return undefined;
  return Number(text);
}

function limitOrNull(value: FormDataEntryValue | null): number | null {
  const text = value?.toString().trim() ?? "";
  if (!text) return null;
  return Number(text);
}

function run(
  onError: (message: string) => void,
  task: () => Promise<void>,
): void {
  onError("");
  task().catch((err: unknown) =>
    onError(err instanceof Error ? err.message : "Request failed."),
  );
}
