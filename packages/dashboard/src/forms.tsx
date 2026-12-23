import { type ClipboardEvent, useEffect, useState } from "react";
import type { Shell } from "./App.tsx";
import {
  type CatalogEntry,
  type CatalogField,
  Invalid,
  type KeyCheck,
  type ProviderRecord,
  type SendRecord,
  type SmtpService,
  api,
  seedOf,
} from "./api.ts";
import { DocLink } from "./docs.tsx";
import { Avatar } from "./logos.tsx";
import { type Senders, Verify, track, unverified } from "./setup.tsx";
import {
  Dialog,
  Empty,
  Field,
  Icon,
  Menu,
  full,
  numberOrNull,
  text,
} from "./ui.tsx";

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

function Secret({
  field,
  saved,
  value,
  first,
}: {
  field: CatalogField;
  saved: boolean;
  value?: string;
  /** The box to start typing in. */
  first?: boolean;
}) {
  return (
    <input
      name={`secret.${field.key}`}
      type="password"
      autoComplete="off"
      defaultValue={value}
      data-first={first || undefined}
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
  pasted,
  problem,
  paid,
}: {
  entry: CatalogEntry;
  provider?: ProviderRecord;
  service?: SmtpService;
  name?: string;
  /** The key they pasted to get here. */
  pasted?: string;
  /** Why the service turned the key down. */
  problem?: string;
  /** The service says the account pays, so only the price is missing. */
  paid?: boolean;
}) {
  const plan = provider || paid ? undefined : planOf(entry, service);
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
  const keyUrl = service ? service.keyUrl : entry.keyUrl;
  const getKey =
    keyUrl && !provider ? (
      <a href={keyUrl} target="_blank" rel="noreferrer">
        {service && !login ? "Get your login" : "Get your key"}
        <Icon name="out" />
      </a>
    ) : undefined;
  const control = (field: CatalogField) => (
    <Field
      link={login && field.key === "apiSecret" ? getKey : undefined}
      hint={login && field.key === "apiSecret" ? service?.keyPath : undefined}
      key={field.key}
      label={(login && field.key === "apiSecret" && login[1]) || field.label}
      full
    >
      {entry.secretFields.includes(field) ? (
        <Secret
          field={field}
          saved={Boolean(provider)}
          first={Boolean(login) && field.key === "apiSecret"}
        />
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
        <Field
          label={main.label}
          hint={[service?.username, provider ? "" : (service ?? entry).keyPath]
            .filter(Boolean)
            .join(" ")}
          link={getKey}
          full
        >
          <Secret
            field={main}
            saved={Boolean(provider)}
            value={pasted}
            first={!provider}
          />
        </Field>
      ) : null}
      {required.map(control)}
      {problem ? (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      ) : null}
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
      ) : plan || provider || paid ? (
        <>
          {paid ? (
            <output className="notice">
              {entry.name} says this is a paid plan. Add your price to compare
              it with the others.
            </output>
          ) : null}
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
          {plan || provider || paid ? null : (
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
  if (!entry) return <p>This kind of service is not supported.</p>;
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

/** How the default route picks a service. It can be changed back the same way. */
export function StrategyPicker({ overview, run }: Shell) {
  const current = overview.routes.find((route) => route.isDefault);
  const active = current?.enabled ? current.strategy : "failover";
  const pick = (id: string, name: string) =>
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
    );
  const label = STRATEGY[active]?.[0] ?? active;
  return (
    <Menu
      label={`Picks by: ${label}`}
      className="pick"
      trigger={
        <>
          <span>{label}</span>
          <Icon name="chevron" />
        </>
      }
      items={Object.entries(STRATEGY).map(([id, [name, summary]]) => ({
        label: name,
        hint: summary,
        chosen: id === active,
        onSelect: () => pick(id, name),
      }))}
    />
  );
}

export const STRATEGY: Record<string, [string, string]> = {
  cost: ["Lowest cost", "Free emails first, then the cheapest price"],
  failover: ["In order", "The first in your order, the next one if it fails"],
  quota: ["Most room left", "The service furthest from its limit"],
  "round-robin": ["Take turns", "Each send starts with the next service"],
};

export function NewProvider({
  onClose,
  ...shell
}: Shell & { onClose: () => void }) {
  const { overview, meta, run, go } = shell;
  const [picked, setPicked] = useState<Service | null>(null);
  const [region, setRegion] = useState("");
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const [paid, setPaid] = useState(false);
  const [made, setMade] = useState<[ProviderRecord, KeyCheck] | null>(null);
  useEffect(() => {
    if (paid)
      document
        .querySelector<HTMLElement>("dialog[open] input[name=cost]")
        ?.focus();
  }, [paid]);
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
    setPasted("");
    setProblem("");
    setPaid(false);
  };
  /** A pasted key says which service it belongs to. Typing never jumps. */
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const key = event.clipboardData
      .getData("text")
      .trim()
      .replace(/^Bearer\s+|^["']|["']$/g, "");
    const owner = services.find(
      ({ entry, regions }) =>
        !regions.length &&
        entry.keyPrefix &&
        key.startsWith(entry.keyPrefix) &&
        /^\S{16,}$/.test(key),
    );
    if (!owner) return;
    event.preventDefault();
    pick(owner);
    setPasted(key);
  };
  if (made)
    return (
      <TestSend
        {...shell}
        provider={made[0]}
        checked={made[1]}
        onClose={onClose}
      />
    );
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
          aria-label="Search services or paste an API key"
          placeholder="Search or paste an API key"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onPaste={paste}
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
                  <ul>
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
                              <span title="Connected">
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
          <Empty title="No service matches">
            <p>Any service with an SMTP login works too.</p>
            <button
              type="button"
              className="primary"
              onClick={() => pick(smtp)}
            >
              Connect with SMTP
            </button>
          </Empty>
        )}
      </Dialog>
    );
  }
  const { entry, regions } = picked;
  const service = regions.find((item) => item.id === region);
  // The account rules only matter to someone adding a second account.
  const again = overview.providers.some(
    (provider) => seedOf(provider) === picked.id,
  );
  const note = service ? service.note : again ? entry.tosNote : undefined;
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
          if (checking) return;
          const form = event.currentTarget;
          const body = {
            ...providerBody(entry, new FormData(form)),
            kind: entry.id,
            enabled: true,
          };
          setChecking(true);
          setProblem("");
          let check: KeyCheck = { status: "unknown", domains: [] };
          try {
            check = await api<KeyCheck>("/v1/providers/check", {
              method: "POST",
              body,
            });
          } catch (err) {
            if (err instanceof Invalid) {
              setProblem(err.message);
              setChecking(false);
              form.querySelector<HTMLElement>("input[type=password]")?.focus();
              return;
            }
            // Only a clear no stops it. If the check itself failed, saving still can work.
          }
          const plan = check.plan ?? {};
          // Treating a paid account as free would spend money and call it saved.
          if (plan.free === false && !paid && !body.costPerThousand) {
            setPaid(true);
            setChecking(false);
            return;
          }
          if (plan.free) {
            const preset = service?.preset ?? entry.preset;
            const monthly = plan.monthly ?? preset?.monthly ?? null;
            Object.assign(body, {
              costPerThousand: 0,
              includedMonthly: monthly,
              monthlyLimit: monthly,
              dailyLimit: plan.daily ?? preset?.daily ?? null,
            });
          } else {
            body.monthlyLimit = lower(body.monthlyLimit, plan.monthly);
            body.dailyLimit = lower(body.dailyLimit, plan.daily);
          }
          let created: ProviderRecord | undefined;
          await run(async () => {
            created = await api<ProviderRecord>("/v1/providers", {
              method: "POST",
              body,
            });
          });
          setChecking(false);
          if (!created) return;
          setMade([created, check]);
          go(`p/${encodeURIComponent(created.id)}`);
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
          pasted={pasted}
          problem={problem}
          paid={paid}
        />
        <div className="actions full">
          {(service ?? entry).keyUrl ? null : entry.id === "mock" ? (
            <DocLink page="start" section="Try it without an account">
              Setup guide
            </DocLink>
          ) : !service && entry.id === "smtp" ? (
            <DocLink page="connect" section="Any SMTP service">
              Setup guide
            </DocLink>
          ) : (
            <a
              href={service?.docsUrl ?? entry.docsUrl}
              target="_blank"
              rel="noreferrer"
            >
              Setup guide
            </a>
          )}
          <button type="button" onClick={() => pick(null)}>
            Back
          </button>
          <button type="submit" className="primary" aria-disabled={checking}>
            {checking ? "Checking" : "Connect service"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const lower = (mine: number | null, theirs?: number) =>
  mine === null ? (theirs ?? null) : Math.min(mine, theirs ?? mine);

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

/** Services list verified domains, and sometimes single addresses. */
const addressAt = (domain: string) =>
  domain.includes("@") ? domain : `hello@${domain}`;
const senderOf = (check?: KeyCheck) =>
  check?.domains[0] ? addressAt(check.domains[0]) : "";

// Tests nearly always go to the same inbox, so this browser remembers it.
const TEST_TO = "sendpool.testTo";
const lastTo = () => {
  try {
    return localStorage.getItem(TEST_TO) ?? "";
  } catch {
    return "";
  }
};
const remember = (to: string) => {
  try {
    localStorage.setItem(TEST_TO, to);
  } catch {}
};

export function TestSend({
  provider,
  meta,
  run,
  onClose,
  checked,
}: Shell & {
  provider: ProviderRecord | null;
  onClose: () => void;
  /** What the service said when it was connected a moment ago. */
  checked?: KeyCheck;
}) {
  const [check, setCheck] = useState(checked);
  const [problem, setProblem] = useState("");
  const [from, setFrom] = useState(() => senderOf(checked));
  // Undefined while it's being asked, null when there is nothing left to verify.
  const [known, setKnown] = useState<
    (Senders & { supported: true }) | null | undefined
  >(provider && !checked?.domains.length ? undefined : null);
  const [tracking, setTracking] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  useEffect(() => {
    if (provider && known === undefined)
      unverified(provider).then((answer) => {
        setFrom((typed) => typed || answer.from);
        setKnown(answer.known);
      });
  }, [provider, known]);
  const id = provider?.id;
  useEffect(() => {
    if (!id || checked) return;
    let open = true;
    api<KeyCheck>("/v1/providers/check", { method: "POST", body: { id } }).then(
      (answer) => {
        if (!open) return;
        setCheck(answer);
        setFrom((typed) => typed || senderOf(answer));
      },
      (err: unknown) => {
        if (open && err instanceof Invalid) setProblem(err.message);
      },
    );
    return () => {
      open = false;
    };
  }, [id, checked]);
  const [result, setResult] = useState<SendRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const off = provider?.enabled === false;
  if (provider && known === undefined)
    return (
      <Dialog title={`Test ${provider.name}`} onClose={onClose}>
        <p className="wait" aria-live="polite">
          Looking for your verified addresses
        </p>
      </Dialog>
    );
  if (provider && known)
    return (
      <Dialog key="verify" title="Verify your address" onClose={onClose}>
        <Verify
          provider={provider}
          known={known}
          onReady={(address) => {
            setFrom(address);
            setConfirmed(address);
            setKnown(null);
          }}
          onSkip={() => setKnown(null)}
        />
      </Dialog>
    );
  return (
    <Dialog
      key="test"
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
          remember(text(data.get("to")));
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
        {confirmed && !result ? (
          <p className="notice good full">
            <Icon name="done" />
            You can send from {confirmed}.
          </p>
        ) : checked && !result ? (
          <p className="notice good full">
            <Icon name="done" />
            {checked.status === "ok"
              ? `Connected, and the key works.${checked.plan?.free ? " Your free plan is set." : ""}`
              : "Connected. Send a test to check the key."}
          </p>
        ) : null}
        {problem ? (
          <p className="notice bad" role="alert">
            {problem}
          </p>
        ) : null}
        <Field label="From" full>
          <input
            name="from"
            required
            list="senders"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            title="An address this service has verified"
            placeholder="Ada <ada@example.com>"
          />
          <datalist id="senders">
            {check?.domains.map((domain) => (
              <option key={domain} value={addressAt(domain)} />
            ))}
          </datalist>
        </Field>
        <Field label="To" full>
          <input
            name="to"
            type="email"
            required
            defaultValue={lastTo()}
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
            <Icon name="done" /> Accepted
            {provider ? "" : ` by ${result.provider}`}. Check the inbox.
          </output>
        ) : null}
        {result &&
        provider &&
        !tracking &&
        !["smtp", "mock"].includes(provider.kind) ? (
          !meta.publicUrl?.startsWith("https:") ? (
            // Services can't report to this address yet, and the docs say what to do.
            <DocLink
              page="delivery"
              section="Turn on delivery tracking"
              className="full"
            >
              Delivery tracking needs a public address
            </DocLink>
          ) : (
            <button
              type="button"
              className="full"
              title="See when each email is delivered or bounces"
              onClick={async () =>
                setTracking(
                  await run(() => track(provider), "Delivery tracking is on"),
                )
              }
            >
              Turn on delivery tracking
            </button>
          )
        ) : null}
        <div className="actions full">
          <button type="submit" className="primary" aria-disabled={busy || off}>
            <Icon name="send" /> {busy ? "Sending" : "Send test"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
