import { Suspense, useCallback, useEffect, useRef, useState } from "react";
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
  seedOf,
} from "./api.ts";
import { NewProvider } from "./forms.tsx";
import { OverviewPage } from "./overview.tsx";
import {
  RoutesPage,
  SendsPage,
  SuppressionsPage,
  WebhooksPage,
} from "./pages.tsx";
import { Prototype, prototypeAsked } from "./proto/index.tsx";
import { ServicePage, ServicesPage } from "./providers.tsx";
import { stateOf } from "./table.tsx";
import { Avatar, Icon, Logo, Menu, Toast, clock, keepFocus } from "./ui.tsx";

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
  ["", "Overview", "grid"],
  ["providers", "Services", "server"],
  ["sends", "Sends", "send"],
  ["routes", "Routes", "route"],
  ["suppressions", "Suppressions", "ban"],
  ["webhooks", "Webhooks", "hook"],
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
  const [stale, setStale] = useState("");
  const [path, setPath] = useState(readPath);
  const [connecting, setConnecting] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(
    null,
  );

  const latest = useRef(toast);
  latest.current = toast;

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
    if (!Array.isArray(overview.providers) || !Array.isArray(stats.data))
      throw new Error("That answer didn't come from Sendpool.");
    setData({ overview, meta, stats: stats.data, savings });
    setStale("");
  }, []);

  const run = useCallback<Shell["run"]>(
    async (task, done) => {
      const before = latest.current;
      try {
        await task();
        await refresh();
        // Without a message, success only clears an error that was there before it.
        setToast((shown) =>
          done
            ? { text: done, bad: false }
            : shown?.bad && shown === before
              ? null
              : shown,
        );
        keepFocus();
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
    // Keeps the page live. A failed poll keeps the last numbers and says so.
    const timer = setInterval(() => {
      if (!savedKey() || document.hidden) return;
      const now = new Date().toISOString();
      refresh().catch((err: unknown) => {
        if (err instanceof KeyRejected) signOut(err.message);
        else setStale((since) => since || now);
      });
    }, 30_000);
    return () => clearInterval(timer);
  }, [refresh, signOut]);
  useEffect(() => {
    const change = () => {
      setPath(readPath());
      keepFocus();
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
          if (prototypeAsked) location.reload();
          setKey(next);
        }}
      />
    );
  if (!data)
    return (
      <div className="gate" aria-busy={!down}>
        {down ? (
          <div className="card">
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
  if (Prototype)
    return (
      <Suspense>
        <Prototype {...shell} />
      </Suspense>
    );
  const selected = data.overview.providers.find((item) => item.id === argument);
  const connect = () => setConnecting(true);
  return (
    <div className="app">
      <Side
        {...shell}
        page={page}
        stale={stale}
        current={page === "p" ? argument : ""}
        onForget={() => signOut("")}
      />
      <main tabIndex={-1}>
        {page === "sends" ? (
          <SendsPage {...shell} provider={argument} />
        ) : page === "routes" ? (
          <RoutesPage {...shell} />
        ) : page === "suppressions" ? (
          <SuppressionsPage {...shell} />
        ) : page === "webhooks" ? (
          <WebhooksPage {...shell} />
        ) : page === "p" && selected ? (
          <ServicePage key={selected.id} {...shell} provider={selected} />
        ) : page === "p" || page === "providers" ? (
          <ServicesPage {...shell} onConnect={connect} />
        ) : (
          <OverviewPage {...shell} onConnect={connect} />
        )}
      </main>
      {connecting ? (
        <NewProvider {...shell} onClose={() => setConnecting(false)} />
      ) : null}
      {toast ? (
        <Toast
          key={`${toast.bad} ${toast.text}`}
          {...toast}
          onClose={() => setToast(null)}
        />
      ) : null}
    </div>
  );
}

function Side({
  overview,
  meta,
  run,
  page,
  stale,
  current,
  onForget,
}: Shell & {
  page: string;
  stale: string;
  current: string;
  onForget: () => void;
}) {
  const endpoint = meta.publicUrl ?? location.origin;
  return (
    <aside className="side">
      <a href="#/" className="brand">
        <Logo />
        Sendpool
      </a>
      <nav aria-label="Pages">
        {PAGES.map(([id, name, icon]) => (
          <a
            key={id}
            href={`#/${id}`}
            aria-current={page === id && !current ? "page" : undefined}
          >
            <Icon name={icon} />
            {name}
          </a>
        ))}
      </nav>
      {overview.providers.length ? (
        <nav className="connected" aria-label="Connected services">
          <h2>Connected</h2>
          {overview.providers.map((provider) => {
            const [state, tone] = stateOf(provider);
            return (
              <a
                key={provider.id}
                href={`#/p/${encodeURIComponent(provider.id)}`}
                aria-current={current === provider.id ? "page" : undefined}
                title={state}
              >
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span className="cut">{provider.name}</span>
                <span className={`dot ${tone}`} />
                <span className="sr">{state}</span>
              </a>
            );
          })}
        </nav>
      ) : null}
      {stale ? (
        <output className="stale">
          Not updating since {clock(stale)}. Still trying.
        </output>
      ) : null}
      <footer>
        <button
          type="button"
          className="endpoint"
          title="Copy the API address"
          onClick={() =>
            run(
              () => navigator.clipboard.writeText(endpoint),
              "API address copied",
            )
          }
        >
          <span>
            <small>API address</small>
            <code>{endpoint.replace(/^https?:\/\//, "")}</code>
          </span>
          <Icon name="copy" />
        </button>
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
      </footer>
    </aside>
  );
}

function Login({
  error,
  onKey,
}: { error: string; onKey: (key: string) => void }) {
  return (
    <div className="gate">
      <form
        className="card"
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
            // biome-ignore lint/a11y/noAutofocus: the only control on this screen
            autoFocus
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
