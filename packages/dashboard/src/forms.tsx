import { type FormEvent, useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type CatalogEntry,
  type CatalogField,
  type ProviderRecord,
  type SendRecord,
  type SmtpService,
  api,
  seedOf,
} from "./api.ts";
import { Avatar } from "./logos.tsx";
import { Dialog, Field, Icon, numberOrNull, text } from "./ui.tsx";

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
    config: pick(
      entry.configFields.filter((field) => data.has(`config.${field.key}`)),
      "config",
      true,
    ),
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
  service,
}: {
  entry: CatalogEntry;
  provider?: ProviderRecord;
  service?: SmtpService;
}) {
  const [first, ...secrets] = entry.secretFields;
  const main = first && service ? { ...first, hint: service.username } : first;
  const required = [
    ...secrets.filter((field) => field.required),
    ...entry.configFields.filter(
      (field) =>
        field.required ||
        (field.key === "host" && entry.services && !service?.host),
    ),
  ];
  // The service is picked from the list before this form, so it isn't asked again.
  const optional = [...secrets, ...entry.configFields].filter(
    (field) =>
      !required.includes(field) && !(entry.services && field.key === "service"),
  );
  const mustFill = (field: CatalogField) =>
    field.required || required.includes(field);
  const control = (field: CatalogField) => (
    <Field
      key={field.key}
      label={field.label}
      // The catalog's host hint is about named services. Here the host is asked for.
      hint={
        field.key === "host" && required.includes(field)
          ? undefined
          : field.hint
      }
      full
    >
      {entry.secretFields.includes(field) ? (
        <Secret field={field} saved={Boolean(provider)} />
      ) : (
        <Config
          field={{ ...field, required: mustFill(field) }}
          value={provider?.config[field.key]}
        />
      )}
    </Field>
  );
  return (
    <>
      {service ? (
        <input type="hidden" name="config.service" value={service.id} />
      ) : null}
      <Field label="Name">
        <input
          name="name"
          required
          defaultValue={provider?.name ?? service?.name ?? entry.name}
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
        <Field label={main.label} hint={main.hint} full>
          <span className="affix">
            <Avatar
              name={provider?.name ?? service?.name ?? entry.name}
              seed={provider ? seedOf(provider) : (service?.id ?? entry.id)}
            />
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
  if (!entry) return <p className="lede">This provider type is not known.</p>;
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
      <div className="scroll">
        <Fields
          entry={entry}
          provider={provider}
          service={entry.services?.find(
            (item) => item.id === provider.config.service,
          )}
        />
      </div>
      <button type="submit" className="primary full">
        Save changes
      </button>
    </form>
  );
}

/** One click to change how the default route picks. It can be changed back the same way. */
export function StrategyPicker({ overview, run }: Shell) {
  const current = overview.routes.find((route) => route.isDefault);
  const active = current?.enabled ? current.strategy : "failover";
  return (
    <div className="segments">
      {Object.entries(STRATEGY).map(([id, [name, summary]]) => (
        <button
          type="button"
          key={id}
          title={summary}
          aria-pressed={active === id}
          onClick={() =>
            run(
              () =>
                current
                  ? api(`/v1/routes/${current.id}`, {
                      method: "PATCH",
                      body: { ...current, strategy: id, enabled: true },
                    })
                  : api("/v1/routes", {
                      method: "POST",
                      body: { name: "Default", strategy: id, isDefault: true },
                    }),
              `Sendpool now picks by: ${name.toLowerCase()}`,
            )
          }
        >
          {name}
        </button>
      ))}
    </div>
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
  const [picked, setPicked] = useState<Service | null>(null);
  const [query, setQuery] = useState("");
  const services: Service[] = meta.providers
    .flatMap((entry): Service[] => [
      {
        id: entry.id,
        name: entry.id === "smtp" ? "Any SMTP server" : entry.name,
        summary: entry.summary,
        entry,
      },
      ...(entry.services ?? []).map((service) => ({
        id: service.id,
        name: service.name,
        summary: service.host ?? "Your own server",
        entry,
        service,
      })),
    ])
    // "Any SMTP server" opens its group, then every name in order.
    .sort(
      (a, b) =>
        Number(b.id === "smtp") - Number(a.id === "smtp") ||
        a.name.localeCompare(b.name),
    );
  if (!picked) {
    const found = services.filter((item) =>
      `${item.name} ${item.id} ${item.summary}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
    return (
      <Dialog
        key="pick"
        title="Connect a service"
        onClose={onClose}
        size="wide"
      >
        <input
          type="search"
          aria-label="Search services"
          placeholder={`Search ${services.length} services`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {found.length > 0 ? (
          <div className="picker">
            {(
              [
                ["Direct, with delivery and bounce tracking", false],
                ["Over SMTP", true],
              ] as const
            ).map(([title, smtp]) => {
              const group = found.filter(
                (item) => (item.entry.id === "smtp") === smtp,
              );
              return group.length ? (
                <section key={title}>
                  <h3>{title}</h3>
                  <ul>
                    {group.map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => setPicked(item)}>
                          <Avatar name={item.name} seed={item.id} />
                          <span>
                            <strong>{item.name}</strong>
                            <small>
                              {overview.providers.some(
                                (provider) => seedOf(provider) === item.id,
                              )
                                ? "Already connected"
                                : item.summary}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null;
            })}
          </div>
        ) : null}
        {found.length === 0 ? (
          <div className="empty">
            <p>Not on the list? Any service with an SMTP login works.</p>
            <button
              type="button"
              className="primary"
              onClick={() =>
                setPicked(services.find((item) => item.id === "smtp") ?? null)
              }
            >
              Connect with SMTP
            </button>
          </div>
        ) : null}
      </Dialog>
    );
  }
  const { entry, service } = picked;
  return (
    <Dialog
      key="form"
      title={`Connect ${service || entry.id !== "smtp" ? picked.name : "an SMTP server"}`}
      onClose={onClose}
      size="wide"
    >
      <p>
        {service
          ? "Connects over SMTP. Accepted emails are tracked, later bounces go to your From mailbox."
          : entry.summary}{" "}
        <a
          href={service?.docsUrl ?? entry.docsUrl}
          target="_blank"
          rel="noreferrer"
        >
          Setup guide
        </a>
      </p>
      {service?.note || (!service && entry.tosNote) ? (
        <p className="notice">{service?.note ?? entry.tosNote}</p>
      ) : null}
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
        <Fields entry={entry} service={service} />
        {entry.preset ? <Preset preset={entry.preset} /> : null}
        <div className="actions full">
          <button type="button" onClick={() => setPicked(null)}>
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

type Service = {
  id: string;
  name: string;
  summary: string;
  entry: CatalogEntry;
  service?: SmtpService;
};

function Preset({ preset }: { preset: NonNullable<CatalogEntry["preset"]> }) {
  const fill = (event: FormEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    const set = (name: string, value: number | undefined) => {
      const input = form?.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.value = `${value ?? ""}`;
    };
    set("daily", preset.daily);
    set("monthly", preset.monthly);
    set("included", preset.monthly);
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
  const off = provider?.enabled === false;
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
          if (busy || off) return;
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
        {off ? (
          <p className="notice full">
            {provider.name} is off. Turn it on to send a test.
          </p>
        ) : null}
        {result ? (
          <output className="notice good full">
            <Icon name="check" /> Accepted by {result.provider}. Check the inbox
            to confirm it arrived.
          </output>
        ) : null}
        <button
          type="submit"
          className="primary full"
          aria-disabled={busy || off}
        >
          {busy ? "Sending" : "Send test"}
        </button>
      </form>
    </Dialog>
  );
}
