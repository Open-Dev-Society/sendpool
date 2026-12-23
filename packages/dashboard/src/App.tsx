import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import { DigitField } from "./digits.tsx";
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
import { SendPage } from "./send.tsx";
import { stateOf } from "./table.tsx";
import {
  Field,
  Icon,
  Logo,
  Menu,
  Toast,
  clock,
  decode,
  keepFocus,
} from "./ui.tsx";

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
        <div className="glass">
          <Brand />
          <div className="well">
            <h1>Sendpool isn't answering</h1>
            <p>{down} You are still signed in.</p>
            <button type="button" className="primary" onClick={start}>
              Try again
            </button>
          </div>
        </div>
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
      />
      <div className="scrim" />
      <main tabIndex={-1}>
        {page === "sends" ? (
          <SendsPage {...shell} provider={argument} />
        ) : page === "send" ? (
          <SendPage key={argument} {...shell} id={argument} />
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
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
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
      <div className="glass lists">
        <header>
          <Brand />
          <button
            type="button"
            className="bare"
            aria-label="Close menu"
            popoverTarget="menu"
            popoverTargetAction="hide"
          >
            <Icon name="x" />
          </button>
        </header>
        <div className="well">
          <nav aria-label="Pages">
            {PAGES.map(([id, name, icon]) => (
              <a
                key={id}
                href={`#/${id}`}
                aria-current={page === id && !current ? "page" : undefined}
              >
                <Icon name={icon} />
                <span>{name}</span>
              </a>
            ))}
            <a href="#/docs/start">
              <Icon name="book" />
              <span>Docs</span>
            </a>
          </nav>
          {overview.providers.length ? (
            <nav className="connected" aria-label="Connected services">
              <h2>Connected</h2>
              <div>
                {overview.providers.map((provider) => {
                  const [state, tone] = stateOf(provider);
                  return (
                    <a
                      key={provider.id}
                      href={`#/p/${encodeURIComponent(provider.id)}`}
                      aria-current={
                        current === provider.id ? "page" : undefined
                      }
                      title={state}
                    >
                      <Avatar name={provider.name} seed={seedOf(provider)} />
                      <span className="cut">{provider.name}</span>
                      {tone === "good" ? null : (
                        <>
                          <span className={`dot ${tone}`} />
                          <span className="sr">{state}</span>
                        </>
                      )}
                    </a>
                  );
                })}
              </div>
            </nav>
          ) : null}
          {stale ? (
            <output className="stale">
              Not updating since {clock(stale)}. Still trying.
            </output>
          ) : null}
        </div>
      </div>
      <footer className="glass">
        <div className="well endpoint">
          <div>
            <output className={copied ? "copied" : undefined}>
              {copied ? "Copied" : "API address"}
            </output>
            <p className="cut" title={endpoint}>
              {endpoint.replace(/^https?:\/\//, "")}
            </p>
          </div>
          <button
            type="button"
            className="bare"
            aria-label="Copy the API address"
            onClick={async () => {
              if (await run(() => navigator.clipboard.writeText(endpoint)))
                setCopied(true);
            }}
          >
            <Icon name={copied ? "check" : "copy"} />
          </button>
        </div>
        <Menu
          label="Account"
          className="well account"
          trigger={<Icon name="user" />}
          items={[
            {
              label: "Docs",
              icon: "book",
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
      <div className="glass">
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
    </div>
  );
}

function Brand() {
  return (
    <a href="#/" className="brand">
      <Logo />
      Sendpool
    </a>
  );
}

/** Everything before the app itself, on the full digit panel. */
function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="gate">
      <div>
        <DigitField glow="side" rim />
        {children}
      </div>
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
        className="glass"
        onSubmit={(event) => {
          event.preventDefault();
          const key = new FormData(event.currentTarget).get("key");
          if (key?.toString().trim()) onKey(key.toString().trim());
        }}
      >
        <Brand />
        <div className="well">
          <h1>Sign in</h1>
          <Field
            label="API key"
            link={
              <DocLink page="start" section="Your sign-in key" className="get">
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
        </div>
      </form>
    </Gate>
  );
}
