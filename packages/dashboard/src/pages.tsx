import { useEffect, useRef, useState } from "react";
import type { Shell } from "./App.tsx";
import {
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
import { SendRead } from "./send.tsx";
import {
  Badge,
  isProblem,
  isRescued,
  sendState,
  stateName,
  toneOf,
} from "./status.tsx";
import {
  type Head,
  List,
  SEND_HEADS,
  SendList,
  SendTable,
  useMore,
} from "./table.tsx";
import {
  Bar,
  Dialog,
  Empty,
  Field,
  Icon,
  Menu,
  Switch,
  decode,
  full,
  text,
  useMedia,
  when,
} from "./ui.tsx";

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
    <Empty title="This list didn't load">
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
    history.replaceState(
      null,
      "",
      `#/${page}${filter || next ? `/${filter}` : ""}${next ? `/${encodeURIComponent(next)}` : ""}`,
    );
    setQuery(next);
  };
  return [query, search] as const;
}

type Filter = { provider: string; query: string; show: string };

/** The filter is in the address: #/sends/service/text/problems. An open email has none of its own. */
const filterInHash = (): Filter | null => {
  const [, page, provider = "", query = "", show = ""] = location.hash
    .split("/")
    .map(decode);
  return page === "sends" ? { provider, query, show } : null;
};
const hashOf = ({ provider, query, show }: Filter) =>
  `#/sends/${[provider, query, show].map(encodeURIComponent).join("/")}`.replace(
    /\/+$/,
    "",
  );

const SHOW = [
  ["", "All", () => true],
  ["problems", "Problems", isProblem],
  ["rescued", "Rescued", isRescued],
] as const;

/** Every send in a table. With one open, the table becomes a narrow list beside it. */
export function SendsPage(props: Shell & { open: string }) {
  const { overview, run, go, open } = props;
  const { providers } = overview;
  const {
    rows: sends,
    failed,
    load,
  } = useList<SendRecord>("/emails?limit=200", run);
  const [filter, setFilter] = useState<Filter>(
    () => filterInHash() ?? { provider: "", query: "", show: "" },
  );
  useEffect(() => {
    // Opening an email keeps the filter, so the list beside it stays the same.
    const sync = () => setFilter((now) => filterInHash() ?? now);
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);
  const change = (part: Partial<Filter>) => {
    const next = { ...filter, ...part };
    setFilter(next);
    if (open) return;
    // Replaced, so typing doesn't fill the Back button with letters.
    if (part.query !== undefined) history.replaceState(null, "", hashOf(next));
    else go(hashOf(next).slice(2));
  };
  // Follows the app's own refresh, so there is nothing to press.
  // biome-ignore lint/correctness/useExhaustiveDependencies: overview is the tick
  useEffect(() => {
    if (sends) load().catch(() => undefined);
  }, [overview]);

  const words = filter.query.trim().toLowerCase();
  const matching = (sends ?? []).filter(
    (send) =>
      (!filter.provider || triedBy(send, filter.provider)) &&
      `${send.subject} ${send.to.join(" ")} ${send.from} ${send.id}`
        .toLowerCase()
        .includes(words),
  );
  const wanted = SHOW.find(([id]) => id === filter.show)?.[2] ?? SHOW[0][2];
  const rows = matching.filter(wanted);
  const { shown, more } = useMore(rows, JSON.stringify(filter));

  const picked = providers.find((item) => item.id === filter.provider);
  const tools = (
    <div className="tools">
      <div className="tabs">
        {SHOW.map(([id, name, test]) => (
          <button
            key={id}
            type="button"
            aria-pressed={wanted === test}
            onClick={() => change({ show: id })}
          >
            {name}
            {sends ? <small>{matching.filter(test).length}</small> : null}
          </button>
        ))}
      </div>
      <Menu
        label={`Service: ${picked?.name ?? "All services"}`}
        className="pick"
        trigger={
          <>
            {picked ? (
              <Avatar name={picked.name} seed={seedOf(picked)} />
            ) : (
              <Icon name="server" />
            )}
            <span className="cut">{picked?.name ?? "All services"}</span>
            <Icon name="chevron" />
          </>
        }
        items={[
          {
            label: "All services",
            icon: "server",
            chosen: !picked,
            onSelect: () => change({ provider: "" }),
          },
          ...providers.map((item) => ({
            label: item.name,
            icon: <Avatar name={item.name} seed={seedOf(item)} />,
            chosen: item === picked,
            onSelect: () => change({ provider: item.id }),
          })),
        ]}
      />
      <input
        type="search"
        aria-label="Search sends"
        placeholder="Search"
        value={filter.query}
        onChange={(event) => change({ query: event.target.value })}
      />
    </div>
  );
  const nothing = failed ? (
    <CouldNotLoad retry={() => run(load)} />
  ) : sends?.length === 0 ? (
    <Empty title="Nothing sent yet">
      <p>
        Every email your app sends shows here, with the services that were
        tried.
      </p>
    </Empty>
  ) : sends ? (
    <Empty title="No email matches">
      <p>Only the latest 200 emails are searched.</p>
    </Empty>
  ) : null;

  // The list beside an open email needs the room.
  const wide = useMedia("(min-width: 1280px)");
  const [read, setRead] = useState<SendRecord | null>(null);
  if (open) {
    const known =
      read?.id === open
        ? read
        : [...(sends ?? []), ...overview.sends].find(({ id }) => id === open);
    const state = known ? sendState(known) : null;
    return (
      <>
        <Bar
          back={["Sends", hashOf(filter)]}
          title={
            <span className="cut" title={known?.subject}>
              {known?.subject ?? "Email"}
            </span>
          }
          mark={
            state ? (
              <Badge tone={toneOf(state)}>{stateName(state)}</Badge>
            ) : null
          }
        />
        <div className="inbox">
          {wide ? (
            <aside aria-label="Other sends">
              {tools}
              {rows.length ? (
                <div className="scroll">
                  <SendList sends={shown} providers={providers} open={open} />
                  {more}
                </div>
              ) : (
                nothing
              )}
            </aside>
          ) : null}
          <SendRead key={open} {...props} id={open} onLoad={setRead} />
        </div>
      </>
    );
  }
  return (
    <>
      <Bar
        title="Sends"
        count={
          sends?.length === 200
            ? "Latest 200"
            : sends?.length
              ? full(sends.length)
              : undefined
        }
      />
      {tools}
      {rows.length ? (
        <>
          <SendTable sends={shown} providers={providers} />
          {more}
        </>
      ) : (
        (nothing ?? <List heads={SEND_HEADS} className="sends" />)
      )}
    </>
  );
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
      <Bar
        title="Routes"
        count={
          overview.routes.length ? full(overview.routes.length) : undefined
        }
      >
        <DocLink page="routing" section="Different rules for different email">
          When to add one
        </DocLink>
        {overview.routes.length ? add : null}
      </Bar>
      {overview.routes.length ? (
        <>
          <List
            className="routes"
            heads={[
              ["Route"],
              ["Used when"],
              ["Picks by"],
              ["Services"],
              ["On"],
              ["Actions", "act"],
            ]}
          >
            {shown.map((route) => (
              <tr key={route.id}>
                <td>
                  <strong title={route.name}>{route.name}</strong>
                </td>
                <td data-label="Used when">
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
                <td data-label="On">
                  <Switch
                    quiet
                    label={`${route.name} is on`}
                    on={route.enabled}
                    onChange={(enabled) =>
                      run(
                        () =>
                          api(`/v1/routes/${route.id}`, {
                            method: "PATCH",
                            body: { ...route, enabled },
                          }),
                        `${route.name} is ${enabled ? "on" : "off"}`,
                      )
                    }
                  />
                </td>
                <td>
                  <Menu
                    label={`${route.name} actions`}
                    className="bare"
                    trigger={<Icon name="dots" />}
                    items={[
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
        <Empty title="No routes yet">
          <p>
            Every email takes the order on the Overview. A route gives some of
            them their own.
          </p>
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
            <div className="actions full">
              <button type="submit" className="primary">
                Add route
              </button>
            </div>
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
      <Bar
        title="Suppressions"
        count={rows?.length ? full(overview.suppressionCount) : undefined}
      >
        <DocLink page="delivery" section="Suppressions">
          How addresses get here
        </DocLink>
      </Bar>
      <div className="tools">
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
      </div>
      {rows?.length ? (
        <>
          <List heads={heads} className="blocked">
            {shown.map((row) => (
              <tr key={row.email}>
                <td title={row.email}>{row.email}</td>
                <td data-label="Why" title={row.detail ?? undefined}>
                  {why(row)}
                  {row.detail ? `: ${row.detail}` : ""}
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
        <Empty title="Nobody is blocked">
          <p>
            Addresses that bounce for good, complain or unsubscribe land here by
            themselves.
          </p>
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
      <Bar
        title="Webhooks"
        count={
          overview.webhooks.length ? full(overview.webhooks.length) : undefined
        }
      >
        <DocLink page="delivery" section="Send events to your app">
          What your app receives
        </DocLink>
      </Bar>
      <div className="tools">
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
      </div>
      {overview.webhooks.length ? (
        <>
          <List
            className="hooks"
            heads={[
              ["Address"],
              ["Status", "state"],
              ["Last answer"],
              ["Actions", "act"],
            ]}
          >
            {shown.map((hook) => (
              <tr key={hook.id}>
                <td title={hook.url}>
                  <code>{hook.url}</code>
                </td>
                <td data-label="Status">
                  <Badge
                    tone={
                      hook.lastError
                        ? "bad"
                        : hook.lastStatus === null
                          ? "off"
                          : "good"
                    }
                  >
                    {hook.lastError
                      ? "Failing"
                      : hook.lastStatus === null
                        ? "Not used yet"
                        : "Working"}
                  </Badge>
                </td>
                <td
                  data-label="Last answer"
                  title={hook.lastError ?? undefined}
                >
                  {hook.lastError ??
                    (hook.lastStatus === null ? "None" : hook.lastStatus)}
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
        <Empty title="No webhooks yet">
          <p>
            Add an address in your app to hear about deliveries and bounces as
            they happen.
          </p>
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
