import { useState } from "react";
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
import { Dialog, Field, Icon, full, numberOrNull, text } from "./ui.tsx";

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
      title={[saved && "Saved. Type to replace it.", field.hint]
        .filter(Boolean)
        .join(" ")}
      placeholder={saved ? "••••••••••••" : field.placeholder}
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
        title={field.hint}
      />
    );
  return (
    <select
      name={name}
      title={field.hint}
      defaultValue={value ?? field.options[0]?.value}
    >
      {field.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * "The word apikey, and an API key." names a fixed username, so only the secret is asked for.
 * ponytail: reads the catalog's sentence. A reworded one just shows both boxes again.
 */
function fixedLogin(service?: SmtpService): [string, string] | null {
  const [, word, rest] =
    /^The word (\S+), and (?:an?|the) (.+)\.$/.exec(service?.username ?? "") ??
    [];
  return word && rest
    ? [word, rest.replace(/^[a-z](?!k_)/, (first) => first.toUpperCase())]
    : null;
}

const planOf = (
  entry: CatalogEntry,
  service?: SmtpService,
): Plan | undefined =>
  service ? service.preset : entry.preset?.trial ? undefined : entry.preset;

function Fields({
  entry,
  provider,
  service,
  name,
}: {
  entry: CatalogEntry;
  provider?: ProviderRecord;
  service?: SmtpService;
  name?: string;
}) {
  const plan = provider ? undefined : planOf(entry, service);
  const [free, setFree] = useState(true);
  const [main, ...secrets] = entry.secretFields;
  const login = provider ? null : fixedLogin(service);
  const required = [
    ...secrets.filter((field) => field.required),
    ...entry.configFields.filter(
      (field) =>
        field.required ||
        (field.key === "host" && entry.services && !service?.host),
    ),
  ];
  const optional = [...secrets, ...entry.configFields].filter(
    (field) =>
      !required.includes(field) &&
      // The service is picked before this form, and it brings its own server.
      !(entry.services && field.key === "service") &&
      !(
        service?.host &&
        ["host", "port", "security"].includes(field.key) &&
        !provider?.config[field.key]
      ),
  );
  const control = (field: CatalogField) => (
    <Field
      key={field.key}
      label={(login && field.key === "apiSecret" && login[1]) || field.label}
      full
    >
      {entry.secretFields.includes(field) ? (
        <Secret field={field} saved={Boolean(provider)} />
      ) : (
        <Config
          field={{
            ...field,
            required: field.required || required.includes(field),
            // The catalog's host hint is about named services. Here the host is asked for.
            hint:
              field.key === "host" && required.includes(field)
                ? undefined
                : field.hint,
          }}
          value={provider?.config[field.key]}
        />
      )}
    </Field>
  );
  const price = (
    <Field label="Price per 1,000 emails">
      <span className="affix">
        <b>$</b>
        <input
          name="cost"
          type="number"
          min="0"
          step="any"
          defaultValue={provider?.costPerThousand ?? ""}
        />
      </span>
    </Field>
  );
  const included = (
    <Field label="Free emails a month">
      <input
        name="included"
        type="number"
        min="0"
        title="Emails your plan already covers. Lowest cost uses these first."
        defaultValue={provider?.includedMonthly ?? ""}
      />
    </Field>
  );
  const limits = (
    <>
      <Field label="Daily limit">
        <input
          name="daily"
          type="number"
          min="0"
          title="Empty means no limit"
          defaultValue={provider?.dailyLimit ?? ""}
        />
      </Field>
      <Field label="Monthly limit">
        <input
          name="monthly"
          type="number"
          min="0"
          title="Empty means no limit"
          defaultValue={provider?.monthlyLimit ?? ""}
        />
      </Field>
    </>
  );
  const title = (
    <Field label="Name" full={Boolean(provider)}>
      <input
        name="name"
        required
        defaultValue={provider?.name ?? name ?? service?.name ?? entry.name}
      />
    </Field>
  );
  return (
    <>
      {service ? (
        <input type="hidden" name="config.service" value={service.id} />
      ) : null}
      {provider ? title : null}
      {login ? (
        <input type="hidden" name="secret.apiKey" value={login[0]} />
      ) : main ? (
        <Field label={main.label} hint={service?.username} full>
          <Secret field={main} saved={Boolean(provider)} />
        </Field>
      ) : null}
      {required.map(control)}
      {plan ? (
        <fieldset className="plan full">
          <legend className="sr">Your plan</legend>
          <label>
            <input
              type="radio"
              name="plan"
              checked={free}
              onChange={() => setFree(true)}
            />
            <strong>Free plan</strong>
            <span title={plan.note}>{allowance(plan)}</span>
          </label>
          <label>
            <input
              type="radio"
              name="plan"
              checked={!free}
              onChange={() => setFree(false)}
            />
            <strong>Paid plan</strong>
            <span>Your own price</span>
          </label>
        </fieldset>
      ) : null}
      {plan && free ? (
        // On a free plan every email costs nothing, and the plan's limits end it.
        <>
          <input type="hidden" name="cost" value="0" />
          <input type="hidden" name="included" value={plan.monthly ?? ""} />
          <input type="hidden" name="daily" value={plan.daily ?? ""} />
          <input type="hidden" name="monthly" value={plan.monthly ?? ""} />
        </>
      ) : plan || provider ? (
        <>
          {price}
          {included}
          {provider ? limits : null}
        </>
      ) : null}
      <details className="full">
        <summary>
          More settings <Icon name="chevron" />
        </summary>
        <div className="fields">
          {provider ? null : title}
          <Field label="Place in order">
            <input
              name="priority"
              type="number"
              title="Lower is tried first"
              defaultValue={provider?.priority ?? 100}
            />
          </Field>
          {plan || provider ? null : (
            <>
              {price}
              {included}
            </>
          )}
          {provider || (plan && free) ? null : limits}
          {optional.map(control)}
        </div>
      </details>
    </>
  );
}

type Plan = { daily?: number; monthly?: number; note: string };

/** "3,000 a month, 100 a day" */
const allowance = ({ monthly, daily }: Plan) =>
  [
    monthly && `${full(monthly)} emails a month`,
    daily && (monthly ? `${full(daily)} a day` : `${full(daily)} emails a day`),
  ]
    .filter(Boolean)
    .join(", ");

export function ProviderSettings({
  meta,
  run,
  provider,
  onClose,
}: Shell & { provider: ProviderRecord; onClose: () => void }) {
  const entry = meta.providers.find((item) => item.id === provider.kind);
  if (!entry)
    return <p className="lede">This kind of service is not supported.</p>;
  return (
    <form
      className="fields"
      onSubmit={async (event) => {
        event.preventDefault();
        const body = providerBody(entry, new FormData(event.currentTarget));
        const saved = await run(
          () => api(`/v1/providers/${provider.id}`, { method: "PATCH", body }),
          `${body.name} saved`,
        );
        if (saved) onClose();
      }}
    >
      <Fields
        entry={entry}
        provider={provider}
        service={entry.services?.find(
          (item) => item.id === provider.config.service,
        )}
      />
      <div className="actions full">
        <button type="submit" className="primary">
          Save changes
        </button>
      </div>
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
  failover: ["In order", "The first in your order, the next one if it fails"],
  quota: ["Most room left", "The service furthest from its limit"],
  "round-robin": ["Take turns", "Each send starts with the next service"],
};

export function NewProvider({
  overview,
  meta,
  run,
  go,
  onClose,
}: Shell & { onClose: () => void }) {
  const [picked, setPicked] = useState<Service | null>(null);
  const [region, setRegion] = useState("");
  const [query, setQuery] = useState("");
  const services = meta.providers.flatMap((entry): Service[] => [
    {
      id: entry.id,
      name: entry.id === "smtp" ? "Any SMTP server" : entry.name,
      words: entry.id,
      entry,
      regions: [],
    },
    ...grouped(entry.services ?? []).map(([name, regions]) => ({
      id: regions[0]?.id ?? name,
      name,
      words: regions.map((item) => `${item.name} ${item.host}`).join(" "),
      entry,
      regions,
    })),
  ]);
  const smtp = services.find((item) => item.id === "smtp") ?? null;
  const pick = (item: Service | null) => {
    setPicked(item);
    setRegion(item?.regions[0]?.id ?? "");
  };
  if (!picked) {
    const free = (item: Service) => {
      const plan = planOf(item.entry, item.regions[0]);
      return plan ? (plan.monthly ?? (plan.daily ?? 0) * 30) : 0;
    };
    // The most free emails first, then by name. The test service and "any" stay at the ends.
    const found = services
      .filter((item) =>
        `${item.name} ${item.words}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .sort(
        (a, b) =>
          Number(b.id === "smtp") - Number(a.id === "smtp") ||
          Number(a.id === "mock") - Number(b.id === "mock") ||
          free(b) - free(a) ||
          a.name.localeCompare(b.name),
      );
    return (
      <Dialog key="pick" title="Connect service" onClose={onClose} size="wide">
        <input
          type="search"
          aria-label="Search services"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {found.length > 0 ? (
          <div className="picker">
            {(
              [
                ["Reports deliveries and bounces", false],
                ["Sends over SMTP", true],
              ] as const
            ).map(([title, plain]) => {
              const group = found.filter(
                (item) => (item.entry.id === "smtp") === plain,
              );
              return group.length ? (
                <section key={title}>
                  <h3>{title}</h3>
                  <ul className={plain ? "plain" : "cards"}>
                    {group.map((item) => {
                      const plan = planOf(item.entry, item.regions[0]);
                      const connected = overview.providers.some((provider) =>
                        [
                          item.id,
                          ...item.regions.map((one) => one.id),
                        ].includes(seedOf(provider)),
                      );
                      return (
                        <li key={item.id}>
                          <button type="button" onClick={() => pick(item)}>
                            <Avatar name={item.name} seed={item.id} />
                            <strong title={item.name}>{item.name}</strong>
                            {plan ? (
                              <em title={plan.note}>
                                {plan.monthly
                                  ? `${full(plan.monthly)} free a month`
                                  : `${full(plan.daily ?? 0)} free a day`}
                              </em>
                            ) : null}
                            {connected ? (
                              <span className="joined" title="Connected">
                                <Icon name="check" />
                                <span className="sr">Connected</span>
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null;
            })}
          </div>
        ) : (
          <div className="empty">
            <p>No service matches.</p>
            <button
              type="button"
              className="primary"
              onClick={() => pick(smtp)}
            >
              Connect with SMTP
            </button>
          </div>
        )}
      </Dialog>
    );
  }
  const { entry, regions } = picked;
  const service = regions.find((item) => item.id === region);
  const note = service ? service.note : entry.tosNote;
  return (
    <Dialog
      key="form"
      title={picked.name}
      mark={<Avatar name={picked.name} seed={picked.id} />}
      onClose={onClose}
    >
      {note ? <p className="notice">{note}</p> : null}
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
        {regions.length > 1 ? (
          <Field
            label={service?.category === "mailbox" ? "Account" : "Region"}
            full
          >
            <select
              value={region}
              onChange={(event) => setRegion(event.target.value)}
            >
              {regions.map((item) => (
                <option key={item.id} value={item.id}>
                  {regionOf(item.name) || "Everywhere else"}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Fields
          entry={entry}
          service={service}
          name={entry.id === "smtp" && !service ? "SMTP" : picked.name}
        />
        <div className="actions full">
          <a
            href={service?.docsUrl ?? entry.docsUrl}
            target="_blank"
            rel="noreferrer"
          >
            Setup guide
          </a>
          <button type="button" onClick={() => pick(null)}>
            Back
          </button>
          <button type="submit" className="primary">
            Connect service
          </button>
        </div>
      </form>
    </Dialog>
  );
}

type Service = {
  id: string;
  name: string;
  words: string;
  entry: CatalogEntry;
  /** The same service in each region it runs in. Empty for a direct one. */
  regions: SmtpService[];
};

const regionOf = (name: string) => / \(([^)]+)\)$/.exec(name)?.[1] ?? "";

/** "Bird (EU)" and "Bird (US)" are one service. A lone "(…)" stays in its name. */
function grouped(list: SmtpService[]): [string, SmtpService[]][] {
  const groups = new Map<string, SmtpService[]>();
  for (const item of list) {
    const name = item.name.replace(/ \([^)]+\)$/, "");
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].map(([name, items]) => [
    items.length > 1 ? name : (items[0]?.name ?? name),
    items,
  ]);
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
        <Field label="From" full>
          <input
            name="from"
            required
            title="An address this service has verified"
            placeholder="Ada <ada@example.com>"
          />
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
            <Icon name="check" /> Accepted
            {provider ? "" : ` by ${result.provider}`}. Check the inbox.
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
