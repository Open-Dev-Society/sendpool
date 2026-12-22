import { useCallback, useEffect, useState } from "react";
import {
  type DailyStat,
  KeyRejected,
  type Meta,
  type Overview,
  type Savings,
  api,
  clearKey,
  saveKey,
  savedKey,
} from "./api.ts";
import { NewProvider } from "./forms.tsx";
import { OverviewPage } from "./overview.tsx";
import {
  RoutesPage,
  SendsPage,
  SuppressionsPage,
  WebhooksPage,
} from "./pages.tsx";
import { ProvidersPage } from "./providers.tsx";
import { isCooling } from "./routing.ts";
import { Icon, Logo, Menu, Toast } from "./ui.tsx";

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
  ["providers", "Services"],
  ["sends", "Sends"],
  ["routes", "Routes"],
  ["suppressions", "Suppressions"],
  ["webhooks", "Webhooks"],
] as const;

const readPath = () => location.hash.replace(/^#\/?/, "");
const go = (path: string) => {
  location.hash = `/${path}`;
};
const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : "Request failed.";

export function App() {
  const [key, setKey] = useState(savedKey);
  const [data, setData] = useState<Data | null>(null);
  const [down, setDown] = useState("");
  const [refused, setRefused] = useState("");
  const [path, setPath] = useState(readPath);
  const [connecting, setConnecting] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(
    null,
  );

  const signOut = useCallback((reason: string) => {
    clearKey();
    setData(null);
    setKey("");
    setRefused(reason);
  }, []);

  const refresh = useCallback(async () => {
    const [overview, meta, stats, savings] = await Promise.all([
      api<Overview>("/v1/overview"),
      api<Meta>("/v1/meta"),
      api<{ data: DailyStat[] }>("/v1/stats?days=60"),
      api<Savings>("/v1/savings?days=30"),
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
        if (err instanceof KeyRejected) signOut(err.message);
        else setToast({ text: messageOf(err), bad: true });
        return false;
      }
    },
    [refresh, signOut],
  );

  const start = useCallback(() => {
    setDown("");
    refresh().catch((err: unknown) => {
      if (err instanceof KeyRejected) signOut(err.message);
      else setDown(messageOf(err));
    });
  }, [refresh, signOut]);

  useEffect(() => {
    if (key) start();
  }, [key, start]);
  useEffect(() => {
    // Keeps the map live. A failed poll keeps the last numbers and tries again.
    const timer = setInterval(() => {
      if (savedKey() && !document.hidden) refresh().catch(() => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    const change = () => {
      setPath(readPath());
      // An error belongs to the page it happened on; "connected" can follow along.
      setToast((shown) => (shown?.bad ? null : shown));
    };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.bad ? 10_000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!key)
    return (
      <Login
        error={refused}
        onKey={(next) => {
          setRefused("");
          saveKey(next);
          setKey(next);
        }}
      />
    );
  if (!data)
    return (
      <div className="gate" aria-busy={!down}>
        {down ? (
          <div className="sheet">
            <Logo />
            <h1>Sendpool isn't answering</h1>
            <p>{down} You are still signed in.</p>
            <button type="button" className="primary" onClick={start}>
              Try again
            </button>
          </div>
        ) : (
          <Logo />
        )}
      </div>
    );

  const [page = "", argument = ""] = path.split("/").map(decodeURIComponent);
  const shell: Shell = { ...data, refresh, run, go };
  const { providers } = data.overview;
  const connect = () => setConnecting(true);
  return (
    <div className="app">
      <Header
        {...shell}
        page={page === "p" ? "providers" : page}
        onConnect={connect}
        onForget={() => signOut("")}
      />
      <main>
        {page === "sends" ? (
          <SendsPage {...shell} provider={argument} />
        ) : page === "routes" ? (
          <RoutesPage {...shell} />
        ) : page === "suppressions" ? (
          <SuppressionsPage {...shell} />
        ) : page === "webhooks" ? (
          <WebhooksPage {...shell} />
        ) : page === "p" || page === "providers" ? (
          <ProvidersPage
            {...shell}
            selected={
              providers.find((item) => item.id === argument) ??
              providers[0] ??
              null
            }
            onConnect={connect}
          />
        ) : (
          <OverviewPage {...shell} onConnect={connect} />
        )}
      </main>
      {connecting ? (
        <NewProvider {...shell} onClose={() => setConnecting(false)} />
      ) : null}
      {toast ? <Toast {...toast} onClose={() => setToast(null)} /> : null}
    </div>
  );
}

function Header({
  overview,
  page,
  onConnect,
  onForget,
}: Shell & { page: string; onConnect: () => void; onForget: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const left = 1440 - (now.getUTCHours() * 60 + now.getUTCMinutes());
  const issues = overview.providers.filter(
    (provider) => provider.lastError || isCooling(provider),
  );
  return (
    <header className="top">
      <a href="#/" className="brand">
        <Logo />
        Sendpool
      </a>
      <nav>
        {PAGES.map(([id, name]) => (
          <a
            key={id}
            href={`#/${id}`}
            aria-current={page === id ? "page" : undefined}
          >
            {name}
          </a>
        ))}
      </nav>
      <span className="reset" title="Daily limits reset at 00:00 UTC">
        <i
          style={{
            background: `conic-gradient(var(--ink) ${100 - (left / 1440) * 100}%, var(--edge) 0)`,
          }}
        />
        Limits reset in {left >= 60 ? `${Math.floor(left / 60)}h ` : ""}
        {left % 60}m
      </span>
      <button type="button" className="primary dark" onClick={onConnect}>
        <Icon name="plus" /> <span>Connect service</span>
      </button>
      <Menu
        label={
          issues.length
            ? `${issues.length} ${issues.length === 1 ? "service needs" : "services need"} attention`
            : "No service problems"
        }
        className={issues.length ? "round alert" : "round"}
        trigger={<Icon name="bell" />}
        items={issues.map((provider) => ({
          label: provider.name,
          hint: isCooling(provider)
            ? `Resting until ${new Date(provider.cooldownUntil ?? "").toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" })}. ${provider.lastError ?? ""}`
            : (provider.lastError ?? ""),
          onSelect: () => go(`p/${encodeURIComponent(provider.id)}`),
        }))}
      >
        {issues.length === 0 ? <p>Every service is healthy.</p> : null}
      </Menu>
      <Menu
        label="Account"
        className="round"
        trigger={<Icon name="user" />}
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
    </header>
  );
}

function Login({
  error,
  onKey,
}: { error: string; onKey: (key: string) => void }) {
  return (
    <div className="gate">
      <form
        className="sheet"
        onSubmit={(event) => {
          event.preventDefault();
          const key = new FormData(event.currentTarget).get("key");
          if (key?.toString().trim()) onKey(key.toString().trim());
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
            name="key"
            type="password"
            autoComplete="current-password"
            required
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
