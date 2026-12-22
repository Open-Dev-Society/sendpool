import { useEffect, useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type ProviderRecord,
  type SendRecord,
  type Suppression,
  type WebhookRecord,
  api,
  seedOf,
} from "./api.ts";
import { STRATEGY } from "./forms.tsx";
import { Avatar } from "./logos.tsx";
import {
  Bar,
  Dialog,
  Empty,
  Field,
  Ground,
  Icon,
  Menu,
  Round,
  ago,
  text,
} from "./ui.tsx";

/** Loads a list once, and says so when it can't. */
export function useList<T>(path: string, run: Shell["run"]) {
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

const when = (value: string) =>
  new Date(value).toLocaleString("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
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
  const nameOf = (id: string | null) =>
    overview.providers.find((item) => item.id === id)?.name ?? id ?? "None";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<SendRecord | null>(null);
  const rows = (sends ?? []).filter(
    (send) =>
      (!provider || send.provider === provider) &&
      `${send.subject} ${send.to.join(" ")} ${send.from} ${send.id}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <Bar title="Sends">
        <input
          type="search"
          aria-label="Search sends"
          placeholder="Subject, address or id"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Provider"
          value={provider}
          onChange={(event) =>
            go(`sends/${encodeURIComponent(event.target.value)}`)
          }
        >
          <option value="">Every service</option>
          {overview.providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <Round
          icon="refresh"
          label="Refresh"
          onClick={() => run(load, "Up to date")}
        />
      </Bar>
      {rows.length > 0 ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>To</th>
                <th>Service</th>
                <th>Status</th>
                <th className="date">Sent</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((send) => (
                <tr key={send.id}>
                  <td>
                    <button
                      type="button"
                      className="link"
                      title={send.subject}
                      onClick={() =>
                        run(async () =>
                          setOpen(await api<SendRecord>(`/emails/${send.id}`)),
                        )
                      }
                    >
                      {send.subject}
                    </button>
                  </td>
                  <td data-label="To" title={send.to.join(", ")}>
                    {send.to.join(", ")}
                  </td>
                  <td data-label="Service" title={nameOf(send.provider)}>
                    {nameOf(send.provider)}
                  </td>
                  <td data-label="Status">
                    <Status value={send.status} />
                  </td>
                  <td data-label="Sent">{when(send.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Ground />
        </div>
      ) : failed ? (
        <CouldNotLoad retry={() => run(load)} />
      ) : (
        <Empty>
          <p>
            {sends === null
              ? "Loading sends"
              : sends.length === 0
                ? "Nothing sent yet. Your first email will show up here."
                : "No send matches that. This page covers the latest 200."}
          </p>
        </Empty>
      )}
      {open ? <SendDetail send={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Sends as one-line rows. Each opens its full story. */
export function Log({
  sends,
  providers,
  run,
}: {
  sends: SendRecord[];
  providers: ProviderRecord[];
  run: Shell["run"];
}) {
  const [open, setOpen] = useState<SendRecord | null>(null);
  return (
    <>
      <ul className="log">
        {sends.map((send) => (
          <li key={send.id}>
            <button
              type="button"
              onClick={() =>
                run(async () =>
                  setOpen(await api<SendRecord>(`/emails/${send.id}`)),
                )
              }
            >
              <time dateTime={send.created_at}>{ago(send.created_at)}</time>
              <span>
                <strong className="cut">{send.subject}</strong>
                <small className="cut">{send.to.join(", ")}</small>
              </span>
              <Path send={send} providers={providers} />
            </button>
          </li>
        ))}
      </ul>
      {open ? <SendDetail send={open} onClose={() => setOpen(null)} /> : null}
    </>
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
    </span>
  );
}

export function SendDetail({
  send,
  onClose,
}: { send: SendRecord; onClose: () => void }) {
  return (
    <Dialog title={send.subject} onClose={onClose} size="drawer">
      <p>
        {send.from} to {send.to.join(", ")}
      </p>
      <h3>Route taken</h3>
      <ol className="steps">
        {send.attempts.map((attempt, index) => (
          <li key={`${attempt.provider}-${index}`}>
            <Status value={attempt.status} />
            <span>
              <strong>{attempt.provider}</strong>
              <small>
                {attempt.error ?? `Accepted in ${attempt.duration_ms} ms`}
              </small>
            </span>
          </li>
        ))}
        {send.attempts.length === 0 ? (
          <li>{send.error ?? "No provider was tried."}</li>
        ) : null}
      </ol>
      {send.events?.length ? (
        <>
          <h3>Events</h3>
          <ol className="steps">
            {send.events.map((event) => (
              <li key={event.id}>
                <Status value={event.type} />
                <span>
                  <strong>{event.email}</strong>
                  <small>{event.reason ?? event.type}</small>
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <p className="hint">{send.id}. Message bodies are never stored.</p>
    </Dialog>
  );
}

function Status({ value }: { value: string }) {
  const bad = ["failed", "bounced", "complained"].includes(value);
  const good = ["sent", "delivered", "opened", "clicked"].includes(value);
  return (
    <span className={`status ${bad ? "bad" : good ? "good" : ""}`}>
      {value}
    </span>
  );
}

export function RoutesPage({ overview, meta, run }: Shell) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Bar title="Routes">
        <button
          type="button"
          className="primary"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" /> New route
        </button>
      </Bar>
      <p className="lede">
        A tag or a sender domain picks the route. Everything else uses the
        default. A provider named on the request always wins.
      </p>
      {overview.routes.length ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Route</th>
                <th>Used when</th>
                <th>Picks by</th>
                <th>Services</th>
                <th>State</th>
                <th>
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {overview.routes.map((route) => (
                <tr key={route.id}>
                  <td>
                    <strong title={route.name}>{route.name}</strong>
                  </td>
                  <td data-label="Used when" className="wrap">
                    {[
                      route.tag && `Tag is ${route.tag}`,
                      route.fromDomain && `Sender is ${route.fromDomain}`,
                      route.isDefault && "Nothing else matches",
                    ]
                      .filter(Boolean)
                      .join(", ") || "Never. It has no tag or sender"}
                  </td>
                  <td data-label="Picks by">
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
                      "All that are on"
                    )}
                  </td>
                  <td data-label="State">
                    <span className="state">
                      <span
                        className={route.enabled ? "dot good" : "dot off"}
                      />
                      {route.enabled ? "On" : "Off"}
                    </span>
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
                          label: "Delete",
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
            </tbody>
          </table>
          <Ground />
        </div>
      ) : null}
      {overview.routes.length === 0 ? (
        <Empty>
          <p>No routes yet. Sendpool tries providers in priority order.</p>
        </Empty>
      ) : null}
      {adding ? (
        <Dialog title="New route" onClose={() => setAdding(false)} size="wide">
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
              <legend>Only use these providers. Leave empty for all.</legend>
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

export function SuppressionsPage({ run }: Shell) {
  const { rows, failed, load } = useList<Suppression>("/v1/suppressions", run);
  return (
    <>
      <Bar title="Suppressions">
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
            <Icon name="plus" /> Block
          </button>
        </form>
      </Bar>
      <p className="lede">
        A hard bounce, complaint or unsubscribe at one provider blocks that
        address at all of them.
      </p>
      {rows?.length ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Address</th>
                <th>Why</th>
                <th>Reported by</th>
                <th className="date">Since</th>
                <th>
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.email}>
                  <td title={row.email}>{row.email}</td>
                  <td data-label="Why" className="wrap">
                    <Status value={row.reason} /> {row.detail}
                  </td>
                  <td data-label="Reported by">
                    {row.sourceProvider ?? "You"}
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
            </tbody>
          </table>
          <Ground />
        </div>
      ) : failed ? (
        <CouldNotLoad retry={() => run(load)} />
      ) : (
        <Empty>
          <p>{rows ? "Nobody is blocked." : "Loading addresses"}</p>
        </Empty>
      )}
    </>
  );
}

export function WebhooksPage({ overview, run }: Shell) {
  const [created, setCreated] = useState<WebhookRecord | null>(null);
  return (
    <>
      <Bar title="Webhooks">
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
            <Icon name="plus" /> Add
          </button>
        </form>
      </Bar>
      <p className="lede">
        Sendpool posts deliveries, bounces and complaints from every provider to
        these URLs in one format.
      </p>
      {overview.webhooks.length ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>URL</th>
                <th>Signing secret</th>
                <th>Last delivery</th>
                <th>
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {overview.webhooks.map((hook) => (
                <tr key={hook.id}>
                  <td title={hook.url}>{hook.url}</td>
                  <td data-label="Secret">{hook.secret}</td>
                  <td data-label="Last delivery" className="wrap">
                    {hook.lastStatus === null ? (
                      "Not used yet"
                    ) : hook.lastError ? (
                      <span className="status bad raw">{hook.lastError}</span>
                    ) : (
                      <span className="status good">{hook.lastStatus}</span>
                    )}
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
            </tbody>
          </table>
          <Ground />
        </div>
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
          <p>This is the only time it is shown in full.</p>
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
