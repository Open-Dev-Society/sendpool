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
  subject: string;
  provider: string | null;
  provider_message_id: string | null;
  strategy: string | null;
  error: string | null;
  attempts: Attempt[];
  created_at: string;
  events?: {
    id: string;
    type: string;
    email: string | null;
    reason: string | null;
    created_at: string;
  }[];
};

export type ProviderRecord = {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  priority: number;
  costPerThousand: number;
  dailyLimit: number | null;
  dailyUsed: number;
  monthlyLimit: number | null;
  monthlyUsed: number;
  cooldownUntil: string | null;
  lastError: string | null;
  config: Record<string, string>;
};

export type CatalogField = {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
};

export type CatalogEntry = {
  id: string;
  name: string;
  summary: string;
  docsUrl: string;
  secretFields: CatalogField[];
  configFields: CatalogField[];
  tosNote?: string;
  preset?: {
    daily?: number;
    monthly?: number;
    asOf: string;
    source: string;
    note: string;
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
  const text = await response.text();
  const data = text ? (JSON.parse(text) as { message?: string }) : {};
  if (response.status === 401) {
    clearKey();
    throw new Error("That API key was rejected.");
  }
  if (!response.ok)
    throw new Error(data.message || `Request failed (${response.status}).`);
  return data as T;
}
