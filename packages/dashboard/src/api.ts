const KEY = "sendpool.apiKey";

export type Attempt = {
  provider: string;
  status: string;
  retryable: boolean;
  error: string | null;
  provider_message_id: string | null;
  duration_ms: number;
};

export type SendRecord = {
  id: string;
  status: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  tags: { name: string; value: string }[];
  subject: string;
  provider: string | null;
  provider_message_id: string | null;
  strategy: string | null;
  error: string | null;
  attempts: Attempt[];
  created_at: string;
  /** The most telling thing reported since it was handed over, or null for nothing yet. */
  last_event?: string | null;
  /** These two only come with a single send. */
  events?: SendEvent[];
  /** US dollars. Null when the price is unknown. */
  cost?: number | null;
};

export type SendEvent = {
  id: string;
  type: string;
  email: string | null;
  reason: string | null;
  createdAt: string;
};

export type ProviderRecord = {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  priority: number;
  /** US dollars. Null means nobody has entered a price yet. */
  costPerThousand: number | null;
  /** Emails a month the plan already covers. */
  includedMonthly?: number | null;
  dailyLimit: number | null;
  dailyUsed: number;
  monthlyLimit: number | null;
  monthlyUsed: number;
  cooldownUntil: string | null;
  lastError: string | null;
  config: Record<string, string>;
};

export type DailyStat = {
  date: string;
  provider: string;
  sent: number;
  failed: number;
  delivered: number;
  bounced: number;
};

/** Whole emails a day, each counted once however many services were tried. */
export type DayTotal = {
  date: string;
  sent: number;
  delivered: number;
  /** Went out after another service failed. */
  rescued: number;
  bounced: number;
  failed: number;
};

export type Savings = {
  emails: number;
  freeEmails: number;
  unpricedEmails: number;
  spent: number;
  baseline: number | null;
  baselineProvider: string | null;
  saved: number | null;
};

export type CatalogField = {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
};

export type SmtpService = {
  id: string;
  name: string;
  category: string;
  host?: string;
  username: string;
  docsUrl: string;
  /** Where a person creates this login. */
  keyUrl?: string;
  keyPath?: string;
  note?: string;
  preset?: { daily?: number; monthly?: number; note: string };
};

export type CatalogEntry = {
  id: string;
  name: string;
  summary: string;
  docsUrl: string;
  /** Where a person creates this key. */
  keyUrl?: string;
  /** The way there, when keyUrl can only open the front page. */
  keyPath?: string;
  /** How every key of this service starts. */
  keyPrefix?: string;
  secretFields: CatalogField[];
  configFields: CatalogField[];
  tosNote?: string;
  services?: SmtpService[];
  preset?: {
    daily?: number;
    monthly?: number;
    asOf: string;
    source: string;
    note: string;
    trial?: boolean;
  };
};

export type RouteRecord = {
  id: string;
  name: string;
  strategy: string;
  providerIds: string[] | null;
  tag: string | null;
  fromDomain: string | null;
  isDefault: boolean;
  enabled: boolean;
};

export type WebhookRecord = {
  id: string;
  url: string;
  secret: string;
  enabled: boolean;
  lastStatus: number | null;
  lastError: string | null;
};

export type Suppression = {
  email: string;
  reason: string;
  sourceProvider: string | null;
  detail: string | null;
  createdAt: string;
};

export type Overview = {
  providers: ProviderRecord[];
  sends: SendRecord[];
  suppressionCount: number;
  routes: RouteRecord[];
  webhooks: WebhookRecord[];
  version: string;
};

export type Meta = {
  version: string;
  publicUrl: string | null;
  strategies: { id: string; summary: string }[];
  providers: CatalogEntry[];
  webhookPath: string;
};

export function savedKey(): string {
  return localStorage.getItem(KEY) ?? "";
}

export function saveKey(key: string): void {
  localStorage.setItem(KEY, key);
}

export function clearKey(): void {
  localStorage.removeItem(KEY);
}

export class KeyRejected extends Error {}
export class NotFound extends Error {}
/** Sendpool, or the service it asked, says the input is wrong. */
export class Invalid extends Error {}

export type KeyCheck = {
  status: "ok" | "unknown";
  domains: string[];
  /** Only what the service itself says about the account. */
  plan?: { free?: boolean; monthly?: number; daily?: number };
};

/** A failed send has no service of its own, only the ones it tried. */
export const triedBy = (send: SendRecord, id: string) =>
  send.provider === id || send.attempts.some(({ provider }) => provider === id);

/** What the provider's tile colour comes from: the service, not just "smtp". */
export const seedOf = (provider: ProviderRecord): string =>
  provider.config.service || provider.kind;

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers = new Headers({ authorization: `Bearer ${savedKey()}` });
  if (init.body !== undefined) headers.set("content-type", "application/json");
  const response = await fetch(path, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (response.status === 401) {
    clearKey();
    throw new KeyRejected("That API key was rejected.");
  }
  // A proxy in front of Sendpool can answer with an HTML error page.
  const data = (await response.json().catch(() => {
    if (response.ok) throw new Error("That answer didn't come from Sendpool.");
    return {};
  })) as { message?: string };
  if (!response.ok)
    throw new (
      response.status === 404
        ? NotFound
        : response.status === 422
          ? Invalid
          : Error
    )(data.message || `Request failed (${response.status}).`);
  return data as T;
}
