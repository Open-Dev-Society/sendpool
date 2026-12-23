import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type ProviderRecord,
  type SendRecord,
  type Suppression,
  type WebhookRecord,
  api,
  seedOf,
  triedBy,
} from "./api.ts";
import { DocLink } from "./docs.tsx";
import { STRATEGY } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import {
  Bar,
  Dialog,
  Empty,
  Field,
  Icon,
  Menu,
  Round,
  ago,
  decode,
  text,
} from "./ui.tsx";
import "./styles.css";
// After the shared styles, which it adds to.
import "./pages.css";

/** Loads a list, and again when `version` changes. Says so when it can't. */
export function useList<T>(path: string, run: Shell["run"], version?: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    try {
      setRows((await api<{ data: T[] }>(path)).data);
      setFailed(false);
    } catch (err) {
      setFailed(true);
      throw err;
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once per visit
  useEffect(() => {
    run(load);
  }, []);
  const seen = useRef(version);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new version reloads
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    // The rows on screen are still right, so a failure here can stay quiet.
    load().catch(() => {});
  }, [version]);
  return { rows, failed, load };
}

function CouldNotLoad({ retry }: { retry: () => void }) {
  return (
    <Empty>
      <p>Sendpool couldn't load this list.</p>
      <button type="button" className="primary" onClick={retry}>
        Try again
      </button>
    </Empty>
  );
}

const searchInHash = () => decode(location.hash.split("/")[3] ?? "");

/** The search text, kept as the third part of the address: #/page/filter/text. */
export function useSearch() {
  const [query, setQuery] = useState(searchInHash);
  useEffect(() => {
    const sync = () => setQuery(searchInHash());
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);
  const search = (next: string) => {
    const [, page, filter = ""] = location.hash.split("/");
    // Replaced, so typing doesn't fill the Back button with letters.
    history.replaceState(null, "", hashFor(page ?? "", filter, next));
    setQuery(next);
  };
  return [query, search] as const;
}

/** `filter` is already encoded, the search text is not. */
const hashFor = (page: string, filter: string, query: string) =>
  `#/${page}${filter || query ? `/${filter}` : ""}${query ? `/${encodeURIComponent(query)}` : ""}`;

/** The first 50 of a long list, and the button that shows more of it. */
export function useMore<T>(rows: T[], reset = "") {
  const [open, setOpen] = useState({ reset, count: 50 });
  // A new search starts from the top again.
  const count = open.reset === reset ? open.count : 50;
  return {
    shown: rows.slice(0, count),
    more:
      rows.length > count ? (
        <button
          type="button"
          className="show-more"
          onClick={() => setOpen({ reset, count: count + 50 })}
        >
          Show more
        </button>
      ) : null,
  };
}

/** A column's name and class. "go" and "act" columns are named for screen readers only. */
type Head = [string, ("date" | "most" | "go" | "act")?];

/** A list page's table. Without rows it holds the place of what is loading. */
function List({ heads, children }: { heads: Head[]; children?: ReactNode }) {
  return (
    <div className="table" aria-busy={children ? undefined : true}>
      <table>
        <thead>
          <tr>
            {heads.map(([name, kind]) => (
              <th key={name} className={kind}>
                {kind === "go" || kind === "act" ? (
                  <span className="sr">{name}</span>
                ) : (
                  name
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children ??
            [...Array(12).keys()].map((row) => (
              <tr key={row} className="bones">
                {heads.map(([name, kind]) => (
                  <td key={name}>
                    {kind === "go" || kind === "act" ? null : (
                      <i className="bone" />
                    )}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

const when = (value: string) =>
  new Date(value).toLocaleString("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

export function SendsPage({
  overview,
  run,
  provider,
  go,
}: Shell & { provider: string }) {
  const {
    rows: sends,
    failed,
    load,
  } = useList<SendRecord>("/emails?limit=200", run);
  const serviceOf = (id: string | null) =>
    overview.providers.find((item) => item.id === id);
  const [query, search] = useSearch();
  const picked = serviceOf(provider);
  const filter = (id: string) =>
    go(hashFor("sends", encodeURIComponent(id), query).slice(2));
  // Follows the app's own refresh, so there is nothing to press.
  // biome-ignore lint/correctness/useExhaustiveDependencies: overview is the tick
  useEffect(() => {
    if (sends) load().catch(() => undefined);
  }, [overview]);
  const rows = (sends ?? []).filter(
    (send) =>
      (!provider || triedBy(send, provider)) &&
      `${send.subject} ${send.to.join(" ")} ${send.from} ${send.id}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const { shown, more } = useMore(rows, `${provider}/${query}`);
  const heads: Head[] = [
    ["Subject"],
    ["To"],
    ["Service"],
    ["Sent", "date"],
    ["Open", "go"],
  ];
  return (
    <>
      <Bar title="Sends">
        <input
          type="search"
          aria-label="Search sends"
          placeholder="Search"
          value={query}
          onChange={(event) => search(event.target.value)}
        />
        <Menu
          label={`Service: ${picked?.name ?? "All services"}`}
          className="filter"
          trigger={
            <>
              {picked ? (
                <Avatar name={picked.name} seed={seedOf(picked)} />
              ) : null}
              <span className="cut">{picked?.name ?? "All services"}</span>
              <Icon name="chevron" />
            </>
          }
          items={[
            { label: "All services", onSelect: () => filter("") },
            ...overview.providers.map((item) => ({
              label: item.name,
              icon: <Avatar name={item.name} seed={seedOf(item)} />,
              onSelect: () => filter(item.id),
            })),
          ]}
        />
      </Bar>
      {rows.length > 0 ? (
        <>
          <List heads={heads}>
            {shown.map((send) => {
              const service = serviceOf(send.provider);
              const name = service?.name ?? send.provider;
              return (
                <tr key={send.id} className="open">
                  <td>
                    <span className="named">
                      <a
                        className="link cut"
                        title={`${send.subject}\n${send.to.join(", ")}`}
                        href={`#/send/${encodeURIComponent(send.id)}`}
                      >
                        {send.subject}
                      </a>
                      <Flag status={send.status} />
                    </span>
                  </td>
                  <td data-label="To">{send.to.join(", ")}</td>
                  <td data-label="Service">
                    {name ? (
                      <span className="named">
                        <Avatar
                          name={name}
                          seed={service ? seedOf(service) : name}
                        />
                        <span className="cut">{name}</span>
                      </span>
                    ) : (
                      "None"
                    )}
                  </td>
                  <td data-label="Sent">{when(send.created_at)}</td>
                  <td className="go">
                    <Icon name="chevron" />
                  </td>
                </tr>
              );
            })}
          </List>
          {more}
        </>
      ) : failed ? (
        <CouldNotLoad retry={() => run(load)} />
      ) : sends === null ? (
        <List heads={heads} />
      ) : (
        <Empty>
          <p>
            {sends.length === 0
              ? "Nothing sent yet."
              : "Nothing in the latest 200 sends matches."}
          </p>
        </Empty>
      )}
    </>
  );
}

/** Sends as one-line rows. Each opens its own page. */
export function Log({
  sends,
  providers,
}: {
  sends: SendRecord[];
  providers: ProviderRecord[];
}) {
  return (
    <ul className="log">
      {sends.map((send) => (
        <li key={send.id}>
          <a href={`#/send/${encodeURIComponent(send.id)}`}>
            <time dateTime={send.created_at}>{ago(send.created_at)}</time>
            <span>
              <strong className="cut">{send.subject}</strong>
              <small className="cut">{send.to.join(", ")}</small>
            </span>
            <Path send={send} providers={providers} />
            <Icon name="chevron" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Which services this email went through. A failed one is struck out. */
function Path({
  send,
  providers,
}: { send: SendRecord; providers: ProviderRecord[] }) {
  return (
    <span className="path">
      {send.attempts.length === 0 ? (
        <span className="none">No service took it</span>
      ) : null}
      {send.attempts.slice(-3).map((hop, index) => {
        const provider = providers.find((item) => item.id === hop.provider);
        const failed = hop.status === "failed";
        const name = provider?.name ?? hop.provider;
        return (
          <span
            key={`${hop.provider}-${index}`}
            className={failed ? "missed" : undefined}
            title={hop.error ?? `Accepted by ${name}`}
          >
            <Avatar
              name={name}
              seed={provider ? seedOf(provider) : hop.provider}
            />
            {failed ? <span className="sr">{name} failed</span> : <b>{name}</b>}
          </span>
        );
      })}
      {send.attempts.length && send.status === "failed" ? (
        <Flag status="failed" />
      ) : null}
    </span>
  );
}

/** Only what needs a look. A send that went out says nothing. */
function Flag({ status }: { status: string }) {
  const [text, tone] =
    {
      failed: ["Not sent", "bad"],
      bounced: ["Bounced", "bad"],
      complained: ["Marked as spam", "bad"],
      pending: ["Sending", ""],
    }[status] ?? [];
  return text ? <span className={`flag ${tone}`}>{text}</span> : null;
}

export function RoutesPage({ overview, meta, run }: Shell) {
  const [adding, setAdding] = useState(false);
  const { shown, more } = useMore(overview.routes);
  const add = (
    <button type="button" className="primary" onClick={() => setAdding(true)}>
      <Icon name="plus" /> Add route
    </button>
  );
  return (
    <>
      <Bar title="Routes">
        <DocLink
          page="routing"
          section="Different rules for different email"
          className="more-link"
        >
          When to add one
        </DocLink>
        {overview.routes.length ? add : null}
      </Bar>
      {overview.routes.length ? (
        <>
          <List
            heads={[
              ["Route"],
              ["Used when"],
              ["Picks by"],
              ["Services"],
              ["Actions", "act"],
            ]}
          >
            {shown.map((route) => (
              <tr key={route.id}>
                <td>
                  <span className="named">
                    <strong className="cut" title={route.name}>
                      {route.name}
                    </strong>
                    {route.enabled ? null : <span className="flag">Off</span>}
                  </span>
                </td>
                <td data-label="Used when" className="wrap">
                  {[
                    route.tag && `Tag is ${route.tag}`,
                    route.fromDomain && `Sender is ${route.fromDomain}`,
                    route.isDefault && "Nothing else matches",
                  ]
                    .filter(Boolean)
                    .join(", ") || "Never, it has no tag or sender"}
                </td>
                <td data-label="Picks by" title={STRATEGY[route.strategy]?.[1]}>
                  {STRATEGY[route.strategy]?.[0] ?? route.strategy}
                </td>
                <td data-label="Services">
                  {route.providerIds?.length ? (
                    <span className="tiles">
                      {route.providerIds.map((id) => {
                        const provider = overview.providers.find(
                          (item) => item.id === id,
                        );
                        return (
                          <span key={id} title={provider?.name ?? id}>
                            <Avatar
                              name={provider?.name ?? id}
                              seed={provider ? seedOf(provider) : id}
                            />
                            <span className="sr">{provider?.name ?? id}</span>
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    "All"
                  )}
                </td>
                <td className="end">
                  <Menu
                    label={`${route.name} actions`}
                    className="round"
                    trigger={<Icon name="dots" />}
                    items={[
                      {
                        label: route.enabled ? "Turn off" : "Turn on",
                        icon: "power",
                        onSelect: () =>
                          run(
                            () =>
                              api(`/v1/routes/${route.id}`, {
                                method: "PATCH",
                                body: { ...route, enabled: !route.enabled },
                              }),
                            "Route saved",
                          ),
                      },
                      {
                        label: "Delete route",
                        icon: "trash",
                        danger: true,
                        onSelect: () =>
                          run(
                            () =>
                              api(`/v1/routes/${route.id}`, {
                                method: "DELETE",
                              }),
                            `${route.name} deleted`,
                          ),
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </List>
          {more}
        </>
      ) : (
        <Empty>
          <p>No routes yet.</p>
          {add}
        </Empty>
      )}
      {adding ? (
        <Dialog title="Add route" onClose={() => setAdding(false)} size="wide">
          <form
            className="fields route"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const pool = data.getAll("pool").map(String);
              const saved = await run(
                () =>
                  api("/v1/routes", {
                    method: "POST",
                    body: {
                      name: text(data.get("name")),
                      strategy: text(data.get("strategy")),
                      tag: text(data.get("tag")) || null,
                      fromDomain: text(data.get("fromDomain")) || null,
                      providerIds: pool.length ? pool : null,
                      isDefault: data.has("isDefault"),
                    },
                  }),
                "Route added",
              );
              if (saved) setAdding(false);
            }}
          >
            <Field label="Name">
              <input name="name" required placeholder="Receipts" />
            </Field>
            <Field label="Picks by">
              <select name="strategy" defaultValue="cost">
                {meta.strategies.map((strategy) => (
                  <option key={strategy.id} value={strategy.id}>
                    {STRATEGY[strategy.id]?.[0] ?? strategy.id}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="When the tag is">
              <input name="tag" placeholder="receipts" />
            </Field>
            <Field label="When the sender domain is">
              <input name="fromDomain" placeholder="billing.example.com" />
            </Field>
            <fieldset className="full checks">
              <legend title="Leave all of them empty to use every service">
                Only these services
              </legend>
              {overview.providers.map((provider) => (
                <label key={provider.id}>
                  <input type="checkbox" name="pool" value={provider.id} />
                  <span>{provider.name}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="full checks">
              <legend className="sr">Default</legend>
              <label>
                <input type="checkbox" name="isDefault" />
                <span>Make this the default route</span>
              </label>
            </fieldset>
            <button type="submit" className="primary full">
              Add route
            </button>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}

/** Why an address is blocked, in words that follow it. */
const REASON: Record<string, string> = {
  bounced: "Bounced",
  complained: "Marked as spam",
  unsubscribed: "Unsubscribed",
};

export function SuppressionsPage({ overview, run }: Shell) {
  const { rows, failed, load } = useList<Suppression>("/v1/suppressions", run);
  const { shown, more } = useMore(rows ?? []);
  const why = (row: Suppression) => {
    if (row.reason === "manual") return "You blocked it";
    const source = overview.providers.find(
      (item) => item.id === row.sourceProvider,
    );
    const name = source?.name ?? row.sourceProvider;
    return `${REASON[row.reason] ?? row.reason}${name ? ` at ${name}` : ""}`;
  };
  const heads: Head[] = [
    ["Address"],
    ["Why"],
    ["Since", "date"],
    ["Actions", "act"],
  ];
  return (
    <>
      <Bar title="Suppressions">
        <DocLink page="delivery" section="Suppressions" className="more-link">
          How addresses get here
        </DocLink>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const email = text(new FormData(form).get("email"));
            const saved = await run(async () => {
              await api("/v1/suppressions", {
                method: "POST",
                body: { email, reason: "manual" },
              });
              await load();
            }, `${email} is blocked`);
            if (saved) form.reset();
          }}
        >
          <input
            name="email"
            type="email"
            required
            aria-label="Address to block"
            placeholder="person@example.com"
          />
          <button type="submit" className="primary">
            Block address
          </button>
        </form>
      </Bar>
      {rows?.length ? (
        <>
          <List heads={heads}>
            {shown.map((row) => (
              <tr key={row.email}>
                <td title={row.email}>{row.email}</td>
                <td data-label="Why" className="wrap">
                  <span>
                    {why(row)}
                    {row.detail ? `: ${row.detail}` : ""}
                  </span>
                </td>
                <td data-label="Since">{when(row.createdAt)}</td>
                <td>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      run(async () => {
                        await api(
                          `/v1/suppressions/${encodeURIComponent(row.email)}`,
                          { method: "DELETE" },
                        );
                        await load();
                      }, `${row.email} can get email again`)
                    }
                  >
                    Unblock
                  </button>
                </td>
              </tr>
            ))}
          </List>
          {more}
        </>
      ) : failed ? (
        <CouldNotLoad retry={() => run(load)} />
      ) : rows ? (
        <Empty>
          <p>Nobody is blocked.</p>
        </Empty>
      ) : (
        <List heads={heads} />
      )}
    </>
  );
}

export function WebhooksPage({ overview, run }: Shell) {
  const [created, setCreated] = useState<WebhookRecord | null>(null);
  const { shown, more } = useMore(overview.webhooks);
  return (
    <>
      <Bar title="Webhooks">
        <DocLink
          page="delivery"
          section="Send events to your app"
          className="more-link"
        >
          What your app receives
        </DocLink>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const url = text(new FormData(form).get("url"));
            const saved = await run(async () => {
              setCreated(
                await api<WebhookRecord>("/v1/webhooks", {
                  method: "POST",
                  body: { url },
                }),
              );
            }, "Webhook added");
            if (saved) form.reset();
          }}
        >
          <input
            name="url"
            type="url"
            required
            aria-label="Webhook URL"
            placeholder="https://example.com/hooks/sendpool"
          />
          <button type="submit" className="primary">
            Add webhook
          </button>
        </form>
      </Bar>
      {overview.webhooks.length ? (
        <>
          <List
            heads={[
              ["URL", "most"],
              ["Problem", "go"],
              ["Actions", "act"],
            ]}
          >
            {shown.map((hook) => (
              <tr key={hook.id}>
                <td title={hook.url}>{hook.url}</td>
                <td className="wrap">
                  {hook.lastError ? (
                    <span className="flag bad">
                      Last delivery failed: {hook.lastError}
                    </span>
                  ) : null}
                </td>
                <td>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      run(
                        () =>
                          api(`/v1/webhooks/${hook.id}`, {
                            method: "DELETE",
                          }),
                        "Webhook removed",
                      )
                    }
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </List>
          {more}
        </>
      ) : (
        <Empty>
          <p>No webhooks yet.</p>
        </Empty>
      )}
      {created ? (
        <Dialog
          title="Copy the signing secret"
          onClose={() => setCreated(null)}
        >
          <p>It won't be shown in full again.</p>
          <code>{created.secret}</code>
          <button
            type="button"
            className="primary"
            onClick={() =>
              run(
                () => navigator.clipboard.writeText(created.secret),
                "Secret copied",
              )
            }
          >
            <Icon name="copy" /> Copy secret
          </button>
        </Dialog>
      ) : null}
    </>
  );
}
