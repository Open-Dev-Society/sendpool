import {
  type ProviderErrorKind,
  ProviderSendError,
} from "@opendevsociety/sendpool-core";

export type HttpResult = {
  status: number;
  json: unknown;
  text: string;
  headers: Headers;
};

export async function requestJson(options: {
  providerId: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** Exact bytes to send. Use this when a signature was computed over a specific string. */
  rawBody?: string;
  form?: FormData;
  fetch: typeof fetch;
  timeoutMs?: number;
}): Promise<HttpResult> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const payload =
    options.form ??
    options.rawBody ??
    (options.body === undefined ? undefined : JSON.stringify(options.body));
  try {
    const response = await options.fetch(options.url, {
      method: options.method ?? "POST",
      headers: options.headers,
      body: payload,
      signal: controller.signal,
    });
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!response.ok)
      throw errorFromResponse(options.providerId, response.status, text);
    return { status: response.status, json, text, headers: response.headers };
  } catch (error) {
    if (error instanceof ProviderSendError) throw error;
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError" || name === "TimeoutError") {
      throw new ProviderSendError(
        `${options.providerId} timed out after ${timeoutMs}ms`,
        options.providerId,
        true,
        "timeout",
      );
    }
    const message = error instanceof Error ? error.message : "network error";
    throw new ProviderSendError(message, options.providerId, true, "timeout");
  } finally {
    clearTimeout(timer);
  }
}

export function errorFromResponse(
  providerId: string,
  status: number,
  body: string,
): ProviderSendError {
  const quota = /quota|credit|limit|too many|rate|throttl/i.test(body);
  let kind: ProviderErrorKind = "permanent";
  let retryable = false;
  if (
    status === 429 ||
    status === 408 ||
    status === 402 ||
    status >= 500 ||
    quota
  ) {
    kind = "retryable";
    retryable = true;
  } else if (status === 401 || status === 403) {
    kind = "auth";
    retryable = true;
  }
  return new ProviderSendError(
    extractMessage(body) || `HTTP ${status}`,
    providerId,
    retryable,
    kind,
    status,
  );
}

export function extractMessage(body: string): string {
  try {
    const json = JSON.parse(body) as Record<string, unknown>;
    const direct = json.message ?? json.Message ?? json.error ?? json.title;
    if (typeof direct === "string" && direct.trim()) return direct.trim();
    if (
      direct &&
      typeof direct === "object" &&
      "message" in direct &&
      typeof direct.message === "string"
    ) {
      return direct.message;
    }
  } catch {
    // not JSON
  }
  const trimmed = body.trim();
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
}

export function endpoint(
  baseUrl: string | undefined,
  fallback: string,
  path: string,
): string {
  const base = (baseUrl?.trim() || fallback).replace(/\/$/, "");
  return `${base}${path}`;
}

export function compact(
  body: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export function basicAuth(user: string, password: string): string {
  return `Basic ${btoa(`${user}:${password}`)}`;
}
