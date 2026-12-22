import { type FormEvent, useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type CatalogEntry,
  type CatalogField,
  type ProviderRecord,
  type SendRecord,
  api,
} from "./api.ts";
import { Avatar, Dialog, Field, Icon, numberOrNull, text } from "./ui.tsx";

function providerBody(entry: CatalogEntry, data: FormData) {
  const pick = (fields: CatalogField[], group: string, keepEmpty: boolean) =>
    Object.fromEntries(
      fields
        .map((field) => [field.key, text(data.get(`${group}.${field.key}`))])
        .filter(([, value]) => keepEmpty || value),
    ) as Record<string, string>;
  return {
    name: text(data.get("name")),
    secrets: pick(entry.secretFields, "secret", false),
    config: pick(entry.configFields, "config", true),
    priority: numberOrNull(data.get("priority")) ?? undefined,
    costPerThousand: numberOrNull(data.get("cost")),
    includedMonthly: numberOrNull(data.get("included")),
    dailyLimit: numberOrNull(data.get("daily")),
    monthlyLimit: numberOrNull(data.get("monthly")),
  };
}

function Secret({ field, saved }: { field: CatalogField; saved: boolean }) {
  return (
    <input
      name={`secret.${field.key}`}
      type="password"
      autoComplete="off"
      required={field.required && !saved}
      placeholder={saved ? "Saved. Type to replace it" : field.placeholder}
    />
  );
}

function Config({
  field,
  value,
}: { field: CatalogField; value: string | undefined }) {
  const name = `config.${field.key}`;
  if (!field.options)
    return (
      <input
        name={name}
        defaultValue={value ?? ""}
        placeholder={field.placeholder}
        required={field.required}
      />
    );
  return (
    <select name={name} defaultValue={value ?? field.options[0]?.value}>
      {field.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Fields({
  entry,
  provider,
}: { entry: CatalogEntry; provider?: ProviderRecord }) {
  const [main, ...secrets] = entry.secretFields;
  const required = [
    ...secrets.filter((field) => field.required),
    ...entry.configFields.filter((field) => field.required),
  ];
  const optional = [...secrets, ...entry.configFields].filter(
    (field) => !field.required,
  );
  const control = (field: CatalogField) => (
    <Field key={field.key} label={field.label} hint={field.hint} full>
      {entry.secretFields.includes(field) ? (
        <Secret field={field} saved={Boolean(provider)} />
      ) : (
        <Config field={field} value={provider?.config[field.key]} />
      )}
    </Field>
  );
  return (
    <>
      <Field label="Name">
        <input
          name="name"
          required
          defaultValue={provider?.name ?? entry.name}
        />
      </Field>
      <Field label="Priority">
        <input
          name="priority"
          type="number"
          title="Lower numbers are tried first"
          defaultValue={provider?.priority ?? 100}
        />
      </Field>
      {main ? (
        <Field label={main.label} full>
          <span className="affix">
            <Avatar name={entry.name} seed={entry.id} />
            <Secret field={main} saved={Boolean(provider)} />
          </span>
        </Field>
      ) : null}
      {required.map(control)}
      <Field label="Price per 1,000">
        <span className="affix">
          <b>$</b>
          <input
            name="cost"
            type="number"
            min="0"
            step="any"
            placeholder="Not set"
            defaultValue={provider?.costPerThousand ?? ""}
          />
        </span>
      </Field>
      <Field label="Free per month">
        <input
          name="included"
          type="number"
          min="0"
          placeholder="None"
          title="Emails your plan already covers. Cost routing uses these first."
          defaultValue={provider?.includedMonthly ?? ""}
        />
      </Field>
      <Field label="Daily limit">
        <input
          name="daily"
          type="number"
          min="0"
          placeholder="No limit"
          defaultValue={provider?.dailyLimit ?? ""}
        />
      </Field>
      <Field label="Monthly limit">
        <input
          name="monthly"
          type="number"
          min="0"
          placeholder="No limit"
          defaultValue={provider?.monthlyLimit ?? ""}
        />
      </Field>
      {optional.length > 0 ? (
        <details className="full">
          <summary>
            More settings <Icon name="chevron" />
          </summary>
          <div className="fields">{optional.map(control)}</div>
        </details>
      ) : null}
    </>
  );
}

export function ProviderSettings({
  meta,
  run,
  provider,
}: Shell & { provider: ProviderRecord }) {
  const entry = meta.providers.find((item) => item.id === provider.kind);
  if (!entry) return <p className="empty">This provider type is not known.</p>;
  return (
    <form
      id="settings"
      className="fields"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = providerBody(entry, new FormData(form));
        run(async () => {
          await api(`/v1/providers/${provider.id}`, { method: "PATCH", body });
          for (const input of form.querySelectorAll<HTMLInputElement>(
            "input[type=password]",
          ))
            input.value = "";
        }, `${body.name} saved`);
      }}
    >
      <Fields entry={entry} provider={provider} />
      <button type="submit" className="primary full">
        Save changes
      </button>
    </form>
  );
}

export function RoutingSettings({ overview, meta, run }: Shell) {
  const current = overview.routes.find((route) => route.isDefault);
  const [picked, setPicked] = useState(current?.strategy ?? "failover");
  return (
    <form
      id="settings"
      className="strategies"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () =>
            current
              ? api(`/v1/routes/${current.id}`, {
                  method: "PATCH",
                  body: { ...current, strategy: picked, enabled: true },
                })
              : api("/v1/routes", {
                  method: "POST",
                  body: { name: "Default", strategy: picked, isDefault: true },
                }),
          "Routing saved",
        );
      }}
    >
      <fieldset>
        <legend>How should Sendpool pick a provider?</legend>
        {meta.strategies.map((strategy) => (
          <label key={strategy.id}>
            <input
              type="radio"
              name="strategy"
              value={strategy.id}
              checked={picked === strategy.id}
              onChange={() => setPicked(strategy.id)}
            />
            <span>
              <strong>{STRATEGY[strategy.id]?.[0] ?? strategy.id}</strong>
              <small>{STRATEGY[strategy.id]?.[1] ?? strategy.summary}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="primary">
        Save routing
      </button>
    </form>
  );
}

export const STRATEGY: Record<string, [string, string]> = {
  cost: ["Lowest cost", "Free emails first, then the cheapest price"],
  failover: ["In order", "Lowest priority number first, next one if it fails"],
  quota: ["Most room left", "Whoever is furthest from their limit"],
  "round-robin": ["Take turns", "Each send starts with the next provider"],
};

export function NewProvider({
  overview,
  meta,
  run,
  go,
  onClose,
}: Shell & { onClose: () => void }) {
  const [entry, setEntry] = useState<CatalogEntry | null>(null);
  const [query, setQuery] = useState("");
  if (!entry) {
    const found = meta.providers.filter((item) =>
      `${item.name} ${item.id} ${item.summary}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
    return (
      <Dialog title="Connect a provider" onClose={onClose} wide>
        <input
          type="search"
          aria-label="Search services"
          placeholder={`Search ${meta.providers.length} services`}
          // biome-ignore lint/a11y/noAutofocus: first control of a dialog the user opened
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul className="services">
          {found.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => setEntry(item)}>
                <Avatar name={item.name} seed={item.id} />
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {overview.providers.some(
                      (provider) => provider.kind === item.id,
                    )
                      ? "Already connected"
                      : item.summary}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {found.length === 0 ? (
          <p className="empty">No service matches that.</p>
        ) : null}
      </Dialog>
    );
  }
  return (
    <Dialog title={`Connect ${entry.name}`} onClose={onClose} wide>
      <p>
        {entry.summary}{" "}
        <a href={entry.docsUrl} target="_blank" rel="noreferrer">
          Docs
        </a>
      </p>
      {entry.tosNote ? <p className="notice">{entry.tosNote}</p> : null}
      <form
        className="fields"
        onSubmit={async (event) => {
          event.preventDefault();
          const body = providerBody(entry, new FormData(event.currentTarget));
          let id = "";
          const connected = await run(async () => {
            const created = await api<ProviderRecord>("/v1/providers", {
              method: "POST",
              body: { ...body, kind: entry.id, enabled: true },
            });
            id = created.id;
          }, `${body.name} connected`);
          if (!connected) return;
          onClose();
          go(`p/${encodeURIComponent(id)}`);
        }}
      >
        <Fields entry={entry} />
        {entry.preset ? <Preset preset={entry.preset} /> : null}
        <div className="actions full">
          <button type="button" onClick={() => setEntry(null)}>
            Back
          </button>
          <button type="submit" className="primary">
            Connect
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Preset({ preset }: { preset: NonNullable<CatalogEntry["preset"]> }) {
  const fill = (event: FormEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    const set = (name: string, value: number | undefined) => {
      const input = form?.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.value = `${value ?? ""}`;
    };
    set("daily", preset.daily);
    set("monthly", preset.monthly);
  };
  return (
    <div className="preset full">
      <p>
        <strong>On the free plan?</strong> {preset.note} Read on {preset.asOf},{" "}
        <a href={preset.source} target="_blank" rel="noreferrer">
          source
        </a>
        .
      </p>
      <button type="button" onClick={fill}>
        Use free limits
      </button>
    </div>
  );
}

export function TestSend({
  provider,
  run,
  onClose,
}: Shell & { provider: ProviderRecord | null; onClose: () => void }) {
  const [result, setResult] = useState<SendRecord | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={provider ? `Test ${provider.name}` : "Send a test"}
      onClose={onClose}
    >
      <p>
        This sends one real email and uses quota.{" "}
        {provider
          ? "Only this provider is tried."
          : "Your default route picks."}
      </p>
      <form
        className="fields"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setBusy(true);
          setResult(null);
          await run(async () => {
            const sent = await api<SendRecord>("/emails", {
              method: "POST",
              body: {
                from: text(data.get("from")),
                to: [text(data.get("to"))],
                subject: "Sendpool test",
                text: "If you can read this, the route works.",
                sendpool: provider ? { provider: provider.id } : undefined,
              },
            });
            setResult(sent);
          });
          setBusy(false);
        }}
      >
        <Field label="From" hint="An address this provider has verified" full>
          <input name="from" required placeholder="You <you@your-domain.com>" />
        </Field>
        <Field label="To" full>
          <input
            name="to"
            type="email"
            required
            placeholder="you@example.com"
          />
        </Field>
        {result ? (
          <output className="notice good full">
            <Icon name="check" /> Accepted by {result.provider}. Check the inbox
            to confirm it arrived.
          </output>
        ) : null}
        <button type="submit" className="primary full" disabled={busy}>
          {busy ? "Sending" : "Send test"}
        </button>
      </form>
    </Dialog>
  );
}
