export const STRATEGIES = ["quota", "failover", "cost", "round-robin"] as const;

export type Strategy = (typeof STRATEGIES)[number];

export type EventType =
  | "accepted"
  | "delivered"
  | "bounced"
  | "complained"
  | "opened"
  | "clicked"
  | "deferred"
  | "unsubscribed";

export type ProviderErrorKind = "retryable" | "permanent" | "auth" | "timeout";

export type EmailTag = { name: string; value: string };

export type EmailAttachment = {
  filename: string;
  /** Base64-encoded file contents, without a data: URL prefix. */
  content: string;
  contentType?: string;
};

/** Provider-agnostic message. Addresses keep the caller's "Name <email>" form. */
export type OutboundEmail = {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo?: string;
  subject: string;
  html?: string;
  text?: string;
  headers: Record<string, string>;
  tags: EmailTag[];
  attachments: EmailAttachment[];
};

export type SendOptions = {
  strategy?: Strategy;
  provider?: string;
  fallback: string[];
};

export type ProviderSnapshot = {
  id: string;
  kind: string;
  enabled: boolean;
  /** Lower numbers are tried first by the failover strategy. */
  priority: number;
  /** US dollars per 1,000 emails past includedMonthly. The user sets this. Null means unknown, not free. */
  costPerThousand: number | null;
  /** Emails per UTC month the plan or free tier already covers. */
  includedMonthly: number | null;
  dailyLimit: number | null;
  dailyUsed: number;
  monthlyLimit: number | null;
  monthlyUsed: number;
  cooldownUntil: string | null;
};

export type RoutePlanInput = {
  strategy: Strategy;
  preferred?: string;
  fallbacks?: string[];
  providers: ProviderSnapshot[];
  recipientCount: number;
  roundRobinCursor?: number;
  now: Date;
};

export type SkipReason = { id: string; reason: string };

export type RoutePlan = {
  order: string[];
  skipped: SkipReason[];
  nextCursor?: number;
};

export type ProviderSecrets = {
  apiKey: string;
  apiSecret?: string;
  webhookSecret?: string;
};

export type ProviderCallContext = {
  providerId: string;
  secrets: ProviderSecrets;
  config: Record<string, string>;
  fetch: typeof fetch;
  idempotencyKey?: string;
  timeoutMs?: number;
  now?: Date;
};

export type NormalizedEvent = {
  type: EventType;
  providerMessageId?: string;
  email?: string;
  reason?: string;
  occurredAt?: string;
  /** When true, the address is added to the shared suppression list. */
  suppress: boolean;
};

export type ProviderSendResult = {
  providerMessageId: string;
  messageIds?: string[];
  syntheticEvents?: NormalizedEvent[];
};

export type WebhookInput = {
  rawBody: string;
  headers: Record<string, string>;
  /** "POST" if left out. Elastic Email also uses GET, with the event in the query. */
  method?: string;
  /** Path and query as received, such as "/hooks/providers/p_1?token=x". */
  url?: string;
};

/** What the service itself says about the account's plan. Nothing here is worked out or guessed. */
export type AccountPlan = {
  free?: boolean;
  /** Emails the account may send a month, and a day. */
  monthly?: number;
  daily?: number;
};

export type ProviderAdapter = {
  id: string;
  send(
    email: OutboundEmail,
    ctx: ProviderCallContext,
  ): Promise<ProviderSendResult>;
  /**
   * One read-only, free call that proves the credentials. It throws ProviderSendError kind
   * "auth" only when the service definitely refused them. Any other error means it couldn't
   * tell, such as a valid key that may send but not read. Left out when a service has no such
   * call. `domains`: the domains or sender addresses this account has verified, if it says.
   */
  check?(
    ctx: ProviderCallContext,
  ): Promise<{ domains?: string[]; plan?: AccountPlan }>;
  parseWebhook(
    input: WebhookInput,
    ctx: ProviderCallContext,
  ): NormalizedEvent[] | Promise<NormalizedEvent[]>;
  verifyWebhook?(
    input: WebhookInput,
    ctx: ProviderCallContext,
  ): boolean | Promise<boolean>;
};

export type Attempt = {
  providerId: string;
  status: "sent" | "failed";
  retryable?: boolean;
  kind?: ProviderErrorKind;
  statusCode?: number;
  error?: string;
  providerMessageId?: string;
  durationMs: number;
};

export type SendExecutor = {
  send(providerId: string, email: OutboundEmail): Promise<ProviderSendResult>;
};

export type ExecuteSuccess = {
  ok: true;
  providerId: string;
  providerMessageId: string;
  messageIds: string[];
  attempts: Attempt[];
  syntheticEvents: NormalizedEvent[];
};

export type ExecuteFailure = {
  ok: false;
  attempts: Attempt[];
  error: ProviderSendError | null;
};

export class ProviderSendError extends Error {
  providerId: string;
  retryable: boolean;
  kind: ProviderErrorKind;
  status?: number;

  constructor(
    message: string,
    providerId: string,
    retryable: boolean,
    kind: ProviderErrorKind,
    status?: number,
  ) {
    super(message);
    this.name = "ProviderSendError";
    this.providerId = providerId;
    this.retryable = retryable;
    this.kind = kind;
    this.status = status;
  }
}
