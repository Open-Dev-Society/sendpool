export type SendpoolEmail = {
  from: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  reply_to?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
  attachments?: { filename: string; content: string; content_type?: string }[];
  sendpool?: {
    strategy?: "quota" | "failover" | "cost" | "round-robin";
    provider?: string;
    fallback?: string[];
  };
};

export type SendpoolAttempt = {
  provider: string;
  status: "sent" | "failed";
  retryable: boolean;
  error: string | null;
  provider_message_id: string | null;
  duration_ms: number;
};

export type SendpoolSend = {
  id: string;
  status: string;
  from: string;
  to: string[];
  subject: string;
  provider: string | null;
  provider_message_id: string | null;
  attempts: SendpoolAttempt[];
  created_at: string;
  error?: string | null;
};

export type SendpoolErrorBody = {
  statusCode: number;
  name: string;
  message: string;
  attempts?: SendpoolAttempt[];
};

export class SendpoolError extends Error {
  statusCode: number;
  errorName: string;
  body: SendpoolErrorBody;

  constructor(body: SendpoolErrorBody) {
    super(body.message);
    this.name = "SendpoolError";
    this.statusCode = body.statusCode;
    this.errorName = body.name;
    this.body = body;
  }
}

export class Sendpool {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    apiKey: string,
    options: { baseUrl?: string; fetch?: typeof fetch } = {},
  ) {
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? "http://localhost:8787").replace(
      /\/$/,
      "",
    );
    this.fetchImpl = options.fetch ?? fetch;
  }

  readonly emails = {
    send: (
      email: SendpoolEmail,
      options: { idempotencyKey?: string } = {},
    ): Promise<SendpoolSend> =>
      this.request<SendpoolSend>("/emails", {
        method: "POST",
        body: email,
        idempotencyKey: options.idempotencyKey,
      }),
    sendBatch: (
      emails: SendpoolEmail[],
      options: { idempotencyKey?: string } = {},
    ): Promise<{ data: (SendpoolSend | { error: SendpoolErrorBody })[] }> =>
      this.request("/emails/batch", {
        method: "POST",
        body: emails,
        idempotencyKey: options.idempotencyKey,
      }),
    get: (id: string): Promise<SendpoolSend & { events: unknown[] }> =>
      this.request(`/emails/${encodeURIComponent(id)}`),
    list: (limit = 25): Promise<{ data: SendpoolSend[] }> =>
      this.request(`/emails?limit=${limit}`),
  };

  private async request<T>(
    path: string,
    init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
  ): Promise<T> {
    const headers = new Headers({ authorization: `Bearer ${this.apiKey}` });
    if (init.body !== undefined)
      headers.set("content-type", "application/json");
    if (init.idempotencyKey)
      headers.set("idempotency-key", init.idempotencyKey);
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    if (!response.ok) {
      const body = (
        parsed && typeof parsed === "object" ? parsed : {}
      ) as Partial<SendpoolErrorBody>;
      throw new SendpoolError({
        statusCode: response.status,
        name: body.name ?? "request_failed",
        message: body.message ?? response.statusText,
        attempts: body.attempts,
      });
    }
    return parsed as T;
  }
}
