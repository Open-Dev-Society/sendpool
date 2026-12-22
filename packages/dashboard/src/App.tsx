import { useCallback, useEffect, useState } from "react";
import {
  type DailyStat,
  type Meta,
  type Overview,
  type ProviderRecord,
  type Savings,
  api,
  clearKey,
  saveKey,
  savedKey,
} from "./api.ts";
import { totals } from "./charts.tsx";
import { Console } from "./console.tsx";
import { NewProvider } from "./forms.tsx";
import {
  RoutesPage,
  SendsPage,
  SuppressionsPage,
  WebhooksPage,
} from "./pages.tsx";
import { Avatar, Icon, Logo, Menu, Round, short } from "./ui.tsx";

export type Data = {
  overview: Overview;
  meta: Meta;
  stats: DailyStat[];
  savings: Savings | null;
};

/** What every page gets: the data, and one way to run a change and report it. */
export type Shell = Data & {
  refresh: () => Promise<void>;
  run: (task: () => Promise<unknown>, done?: string) => Promise<boolean>;
  go: (path: string) => void;
};

const PAGES = [
  ["", "Overview"],
  ["sends", "Sends"],
  ["routes", "Routes"],
  ["suppressions", "Suppressions"],
  ["webhooks", "Webhooks"],
] as const;

const readPath = () => location.hash.replace(/^#\/?/, "");
const go = (path: string) => {
  location.hash = `/${path}`;
};

export function isCooling(provider: ProviderRecord): boolean {
  return (
    provider.cooldownUntil != null &&
    new Date(provider.cooldownUntil).getTime() > Date.now()
  );
}

export function App() {
  const [key, setKey] = useState(savedKey);
  const [data, setData] = useState<Data | null>(null);
  const [path, setPath] = useState(readPath);
  const [connecting, setConnecting] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const [overview, meta, stats, savings] = await Promise.all([
      api<Overview>("/v1/overview"),
      api<Meta>("/v1/meta"),
      api<{ data: DailyStat[] }>("/v1/stats?days=60"),
      api<Savings>("/v1/savings?days=30").catch(() => null),
    ]);
    setData({ overview, meta, stats: stats.data, savings });
  }, []);

  const run = useCallback<Shell["run"]>(
    async (task, done) => {
      try {
        await task();
        await refresh();
        setToast(done ? { text: done, bad: false } : null);
        return true;
      } catch (err) {
        const text = err instanceof Error ? err.message : "Request failed.";
        setToast({ text, bad: true });
        return false;
      }
    },
    [refresh],
  );

  useEffect(() => {
    if (key)
      refresh().catch((err: unknown) => {
        setKey("");
        setToast({
          text: err instanceof Error ? err.message : "Can't reach Sendpool.",
          bad: true,
        });
      });
  }, [key, refresh]);
  useEffect(() => {
    const change = () => setPath(readPath());
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!toast || toast.bad) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!key)
    return (
      <Login
        error={toast?.bad ? toast.text : ""}
        onKey={(next) => {
          setToast(null);
          saveKey(next);
          setKey(next);
        }}
      />
    );
  if (!data)
    return (
      <div className="frame loading" aria-busy="true">
        <Logo />
      </div>
    );

  const [page = "", argument = ""] = path.split("/").map(decodeURIComponent);
  const shell: Shell = { ...data, refresh, run, go };
  const { providers } = data.overview;
  return (
    <div className="frame">
      <TopBar
        {...shell}
        onForget={() => {
          clearKey();
          setData(null);
          setKey("");
        }}
      />
      <div className="nav-row">
        <Menu
          label="All pages"
          className="round big"
          align="start"
          trigger={<Icon name="grid" />}
          items={PAGES.map(([id, name]) => ({
            label: name,
            onSelect: () => go(id),
          }))}
        />
        <h1>Sendpool</h1>
        <i className="rule" />
        <nav>
          <a href="#/" aria-current={page === "" ? "page" : undefined}>
            Overview
          </a>
          <Menu
            label="Providers"
            className={page === "p" ? "tab on" : "tab"}
            align="start"
            trigger={
              <>
                Providers <Icon name="chevron" />
              </>
            }
            items={[
              ...providers.map((provider) => ({
                label: provider.name,
                hint: provider.kind,
                onSelect: () => go(`p/${provider.id}`),
              })),
              {
                label: "Connect a provider",
                icon: "plus" as const,
                onSelect: () => setConnecting(true),
              },
            ]}
          />
          {PAGES.slice(1).map(([id, name]) => (
            <a
              key={id}
              href={`#/${id}`}
              aria-current={page === id ? "page" : undefined}
            >
              {name}
            </a>
          ))}
        </nav>
        <a
          className="stack"
          href="#/sends"
          title="Emails sent in the last 30 days"
        >
          {providers.slice(0, 4).map((provider) => (
            <Avatar
              key={provider.id}
              name={provider.name}
              seed={provider.kind}
            />
          ))}
          <b>{short(totals(data.stats, 29).sent)}</b>
        </a>
      </div>
      <main>
        {page === "sends" ? (
          <SendsPage key={argument} {...shell} provider={argument} />
        ) : page === "routes" ? (
          <RoutesPage {...shell} />
        ) : page === "suppressions" ? (
          <SuppressionsPage {...shell} />
        ) : page === "webhooks" ? (
          <WebhooksPage {...shell} />
        ) : (
          <Console
            {...shell}
            selected={providers.find((item) => item.id === argument) ?? null}
            onConnect={() => setConnecting(true)}
          />
        )}
      </main>
      {connecting ? (
        <NewProvider {...shell} onClose={() => setConnecting(false)} />
      ) : null}
      {toast ? (
        <div
          className={toast.bad ? "toast bad" : "toast"}
          role={toast.bad ? "alert" : "status"}
        >
          <Icon name={toast.bad ? "bell" : "check"} />
          <span>{toast.text}</span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setToast(null)}
          >
            <Icon name="x" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Quotas follow the UTC day, so the bar shows how much of it has passed. */
function TopBar({ overview, go, onForget }: Shell & { onForget: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const left = 1440 - minutes;
  const ready = overview.providers.filter(
    (provider) => provider.enabled && !isCooling(provider),
  );
  const issues = overview.providers.filter(
    (provider) => provider.lastError || isCooling(provider),
  );
  const reset = `Daily limits reset at 00:00 UTC, in ${Math.floor(left / 60)}h ${left % 60}m`;
  return (
    <header className="top">
      <a href="#/" className="mark" aria-label="Sendpool overview">
        <Logo />
      </a>
      <div className="day">
        <strong>Ready now</strong>
        <span className="chip">
          <i>
            <Icon name="calendar" />
          </i>
          {now.toLocaleDateString("en", {
            month: "long",
            day: "numeric",
            timeZone: "UTC",
          })}
        </span>
        <i className="rule" />
        <div className="track" title={reset}>
          <span className="sr">{reset}</span>
          <div
            className="elapsed"
            style={{ width: `${Math.max(24, (minutes / 1440) * 100)}%` }}
          >
            {ready.slice(0, 2).map((provider) => (
              <Avatar
                key={provider.id}
                name={provider.name}
                seed={provider.kind}
              />
            ))}
            <b title={`${ready.length} ready`}>
              {ready.length > 2 ? `${ready.length - 2}+` : ready.length}
            </b>
          </div>
          <div
            className="now"
            style={{
              left: `${Math.min(88, Math.max(24, (minutes / 1440) * 100))}%`,
            }}
          >
            {now.toISOString().slice(11, 16)}
          </div>
          <span className="reset">
            <Icon name="clock" />
          </span>
        </div>
        <Round
          icon="arrow"
          label="See recent sends"
          outline
          onClick={() => go("sends")}
        />
      </div>
      <div className="me">
        <Menu
          label={
            issues.length
              ? `${issues.length} provider ${issues.length === 1 ? "needs" : "need"} attention`
              : "No provider problems"
          }
          className={issues.length ? "round big alert" : "round big"}
          trigger={<Icon name="bell" />}
          items={issues.map((provider) => ({
            label: provider.name,
            hint: isCooling(provider)
              ? `Resting until ${new Date(provider.cooldownUntil ?? "").toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" })}. ${provider.lastError ?? ""}`
              : (provider.lastError ?? ""),
            onSelect: () => go(`p/${provider.id}`),
          }))}
        >
          {issues.length === 0 ? <p>Every provider is healthy.</p> : null}
        </Menu>
        <Menu
          label="Account"
          className="round big person"
          trigger={<Avatar name="You" seed="you" />}
          items={[
            {
              label: "Forget API key",
              icon: "power",
              hint: "Signs out of this browser",
              onSelect: onForget,
            },
          ]}
        >
          <p>Sendpool {overview.version}</p>
        </Menu>
      </div>
    </header>
  );
}

function Login({
  error,
  onKey,
}: { error: string; onKey: (key: string) => void }) {
  const [value, setValue] = useState("");
  const ready = value.trim().length > 0;
  return (
    <div className="frame login">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onKey(value.trim());
        }}
      >
        <Logo />
        <h1>Open the console</h1>
        <p>
          Use the same API key as your apps. It stays in this browser and is
          only sent to your own Sendpool.
        </p>
        <label>
          <span>API key</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="primary">
          Continue
        </button>
      </form>
    </div>
  );
}
