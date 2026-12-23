import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type DailyStat,
  type DayTotal,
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
import { Dither } from "./dither.tsx";
import { DocLink, Docs } from "./docs.tsx";
import { NewProvider } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import { OverviewPage } from "./overview.tsx";
import {
  RoutesPage,
  SendsPage,
  SuppressionsPage,
  WebhooksPage,
} from "./pages.tsx";
import { ServicePage, ServicesPage } from "./providers.tsx";
import { Mark, serviceState } from "./status.tsx";
import {
  Brand,
  Field,
  Icon,
  Logo,
  Menu,
  Round,
  Toast,
  clock,
  decode,
  full,
  keepFocus,
} from "./ui.tsx";

export type Data = {
  overview: Overview;
  meta: Meta;
  stats: DailyStat[];
  days: DayTotal[];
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
  ["sends", "Sends", "mail"],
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
      api<{ data: DailyStat[]; days: DayTotal[] }>("/v1/stats?days=60"),
      api<Savings>("/v1/savings?days=30"),
    ]);
    if (!Array.isArray(overview.providers) || !Array.isArray(stats.data))
      throw new Error("That answer didn't come from Sendpool.");
    setData({ overview, meta, stats: stats.data, days: stats.days, savings });
    setStale("");
  }, []);

  const run = useCallback<Shell["run"]>(
    async (task, done) => {
      const before = latest.current;
      try {
        await task();
        await refresh();
        // An error that came up while this ran is newer, so it stays. Without a
        // message, success only clears an error that was there before it.
        setToast((shown) =>
          shown?.bad && shown !== before
            ? shown
            : done
              ? { text: done, bad: false }
              : shown?.bad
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
      // The page scrolls on a phone, the panel on a desktop.
      scrollTo(0, 0);
      document.querySelector("main")?.scrollTo(0, 0);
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

  // Before signing in too: the docs also say which key to use.
  if (path.split("/")[0] === "docs") return <Docs path={path} />;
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
  if (!data && !down)
    return (
      <div className="loading" aria-busy="true">
        <Logo />
      </div>
    );
  if (!data)
    return (
      <Gate>
        <Brand />
        <h1>Sendpool isn't answering</h1>
        <p>{down} You are still signed in.</p>
        <button type="button" className="primary" onClick={start}>
          Try again
        </button>
      </Gate>
    );

  const [page = "", argument = ""] = path.split("/").map(decode);
  const shell: Shell = { ...data, refresh, run, go };
  const selected = data.overview.providers.find((item) => item.id === argument);
  const connect = () => setConnecting(true);
  return (
    <div className="app">
      <TopBar stale={stale} />
      <Side
        {...shell}
        page={page === "send" ? "sends" : page}
        stale={stale}
        current={page === "p" ? argument : ""}
        onForget={() => signOut("")}
        onConnect={connect}
      />
      <div className="scrim" />
      <main tabIndex={-1}>
        {page === "sends" || page === "send" ? (
          <SendsPage {...shell} open={page === "send" ? argument : ""} />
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
  onConnect,
}: Shell & {
  page: string;
  stale: string;
  current: string;
  onForget: () => void;
  onConnect: () => void;
}) {
  const endpoint = meta.publicUrl ?? location.origin;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const counts: Record<string, number> = {
    providers: overview.providers.length,
    routes: overview.routes.length,
    suppressions: overview.suppressionCount,
    webhooks: overview.webhooks.length,
  };
  const side = useRef<HTMLElement>(null);
  const close = () => {
    if (side.current?.matches(":popover-open")) side.current.hidePopover();
  };
  useEffect(() => {
    // Turned sideways or resized, the menu is a column again.
    const wide = matchMedia("(min-width: 1024px)");
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  });
  return (
    // Below 1024px this is a menu that slides in; above it, the popover never opens.
    // biome-ignore lint/a11y/useKeyWithClickEvents: only follows the links inside, which take keys
    <aside
      ref={side}
      id="menu"
      className="side"
      popover="auto"
      onToggle={(event) => {
        if (event.newState === "open") setInert(true);
        // A tap outside leaves the keyboard nowhere: back to the menu button.
        else if (document.activeElement === document.body)
          document
            .querySelector<HTMLElement>(".topbar button")
            ?.focus({ preventScroll: true });
      }}
      onBeforeToggle={(event) => {
        // Before the browser hands focus back to the menu button.
        if (event.newState === "closed") setInert(false);
      }}
      onClick={(event) => {
        if ((event.target as Element).closest("a")) close();
      }}
    >
      <header>
        <Brand />
        <Menu
          label="Account"
          className="bare"
          trigger={<Icon name="user" />}
          items={[
            {
              label: "Docs",
              icon: "book",
              hint: "Opens in a new tab",
              onSelect: () => open("#/docs/start", "_blank"),
            },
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
        <button
          type="button"
          className="bare close"
          aria-label="Close menu"
          popoverTarget="menu"
          popoverTargetAction="hide"
        >
          <Icon name="x" />
        </button>
      </header>
      <div className="scroll">
        <nav aria-label="Pages">
          {PAGES.map(([id, name, icon]) => (
            <a
              key={id}
              href={`#/${id}`}
              aria-current={page === id && !current ? "page" : undefined}
            >
              <Icon name={icon} />
              <span>{name}</span>
              {counts[id] ? <small>{full(counts[id])}</small> : null}
            </a>
          ))}
        </nav>
        <nav aria-labelledby="connected">
          <header>
            <h2 id="connected">Connected</h2>
            <Round
              icon="plus"
              label="Connect service"
              onClick={() => {
                close();
                onConnect();
              }}
            />
          </header>
          {overview.providers.map((provider) => {
            const [state, tone] = serviceState(provider);
            return (
              <a
                key={provider.id}
                href={`#/p/${encodeURIComponent(provider.id)}`}
                aria-current={current === provider.id ? "page" : undefined}
                title={state}
              >
                <Avatar name={provider.name} seed={seedOf(provider)} />
                <span className="cut">{provider.name}</span>
                {tone === "good" ? null : (
                  <>
                    <Mark tone={tone} />
                    <span className="sr">{state}</span>
                  </>
                )}
              </a>
            );
          })}
        </nav>
      </div>
      <footer>
        {stale ? (
          <output className="stale">
            Not updating since {clock(stale)}. Still trying.
          </output>
        ) : null}
        <a href="#/docs/start">
          <Icon name="book" />
          <span>Docs</span>
        </a>
        <button
          type="button"
          className="endpoint"
          aria-label={`Copy the API address ${endpoint}`}
          title="Copy the API address"
          onClick={async () => {
            if (await run(() => navigator.clipboard.writeText(endpoint)))
              setCopied(true);
          }}
        >
          <small aria-live="polite">{copied ? "Copied" : "API address"}</small>
          <code className="cut">{endpoint.replace(/^https?:\/\//, "")}</code>
          <Icon name={copied ? "check" : "copy"} />
        </button>
      </footer>
    </aside>
  );
}

/** Keeps the keyboard in the open menu. The scrim keeps taps off the page. */
function setInert(inert: boolean) {
  for (const part of document.querySelectorAll<HTMLElement>("main, .topbar"))
    part.inert = inert;
}

/** Phones and tablets: the name, and the button that brings the menu in. */
function TopBar({ stale }: { stale: string }) {
  return (
    <div className="topbar">
      <Brand />
      {stale ? <span className="late">Not updating</span> : null}
      <button
        type="button"
        className="bare"
        aria-label="Open menu"
        popoverTarget="menu"
      >
        <Icon name="menu" />
      </button>
    </div>
  );
}

/** Everything before the app itself: one card in front of the clouds. */
function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="gate">
      <Dither />
      <div className="card">{children}</div>
    </div>
  );
}

function Login({
  error,
  onKey,
}: { error: string; onKey: (key: string) => void }) {
  return (
    <Gate>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const key = new FormData(event.currentTarget).get("key");
          if (key?.toString().trim()) onKey(key.toString().trim());
        }}
      >
        <Brand />
        <h1>Sign in</h1>
        <p>Use the API key you started Sendpool with.</p>
        <Field
          label="API key"
          link={
            <DocLink page="start" section="Your sign-in key">
              Where is my key?
            </DocLink>
          }
        >
          <input
            name="key"
            type="password"
            autoComplete="current-password"
            required
            // biome-ignore lint/a11y/noAutofocus: the only control on this screen
            autoFocus
          />
        </Field>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="primary">
          Sign in
        </button>
      </form>
    </Gate>
  );
}
