import {
  type Attempt,
  type OutboundEmail,
  type ProviderSecrets,
  type ProviderSnapshot,
  type Strategy,
  dayPeriod,
  monthPeriod,
  newId,
  toMicros,
} from "@opendevsociety/sendpool-core";
import { decryptString, encryptString } from "./crypto.ts";
import type { Db } from "./db.ts";
import { PRICING, SCHEMA } from "./schema.ts";

const STALE_PENDING_MS = 60_000;

export type PublicProvider = {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  priority: number;
  /** Null when the user never gave a price. */
  costPerThousand: number | null;
  includedMonthly: number | null;
  dailyLimit: number | null;
  dailyUsed: number;
  monthlyLimit: number | null;
  monthlyUsed: number;
  cooldownUntil: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  config: Record<string, string>;
  createdAt: string;
};

export type ProviderDraft = {
  id?: string;
  kind: string;
  name: string;
  secrets?: Partial<ProviderSecrets>;
  config?: Record<string, string>;
  enabled?: boolean;
  priority?: number;
  costPerThousand?: number | null;
  includedMonthly?: number | null;
  dailyLimit?: number | null;
  monthlyLimit?: number | null;
};

type StatField = "sent" | "failed" | "delivered" | "bounced";
export type DailyStat = { date: string; provider: string } & Record<
  StatField,
  number
>;
/**
 * Whole emails per UTC day, each counted once however many providers were tried.
 * Rescued ones went out after another provider failed. Bounced ones are in neither
 * `delivered` nor `rescued`.
 */
export type DayTotal = { date: string } & Record<
  "sent" | "delivered" | "rescued" | "bounced" | "failed",
  number
>;
/** Money is in US dollars. */
export type Savings = {
  currency: "USD";
  emails: number;
  freeEmails: number;
  unpricedEmails: number;
  spent: number;
  baseline: number | null;
  baselineProvider: string | null;
  saved: number | null;
};

/** Recipients of a send. In JSON.stringify output `","` only ever separates two entries. */
const EMAILS = ["to_json", "cc_json", "bcc_json"]
  .map(
    (column) =>
      `CASE WHEN s.${column} = '[]' THEN 0 ELSE 1 + (LENGTH(s.${column}) - LENGTH(REPLACE(s.${column}, '","', ''))) / 3 END`,
  )
  .join(" + ");

type StatRow = { day: string; provider_id: string | null; n: number };

export type StoredSend = {
  id: string;
  idempotencyKey: string | null;
  requestId: string | null;
  status: "pending" | "sent" | "failed";
  providerId: string | null;
  providerMessageId: string | null;
  messageIds: string[];
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  tags: { name: string; value: string }[];
  strategy: string | null;
  error: string | null;
  attempts: Attempt[];
  createdAt: string;
  updatedAt: string;
};

/** What can happen after the hand-over, the most telling first. Webhooks can arrive in any order. */
const TELLING = [
  "complained",
  "bounced",
  "unsubscribed",
  "clicked",
  "opened",
  "delivered",
  "deferred",
];
export const mostTelling = (types: string[]): string | null =>
  TELLING.find((type) => types.includes(type)) ?? null;

export type StoredEvent = {
  id: string;
  sendId: string | null;
  type: string;
  providerId: string | null;
  providerMessageId: string | null;
  email: string | null;
  reason: string | null;
  createdAt: string;
};

export type StoredRoute = {
  id: string;
  name: string;
  strategy: Strategy;
  providerIds: string[] | null;
  tag: string | null;
  fromDomain: string | null;
  isDefault: boolean;
  enabled: boolean;
};

export type StoredWebhook = {
  id: string;
  url: string;
  secret: string;
  enabled: boolean;
  lastStatus: number | null;
  lastError: string | null;
  lastDeliveryAt: string | null;
  createdAt: string;
};

export type StoredSuppression = {
  email: string;
  reason: string;
  sourceProvider: string | null;
  detail: string | null;
  createdAt: string;
};

type ProviderRow = {
  id: string;
  kind: string;
  name: string;
  secrets_enc: string;
  config_json: string;
  enabled: number;
  priority: number;
  cost_micros?: number | string | null;
  included_monthly?: number | string | null;
  daily_limit: number | null;
  monthly_limit: number | null;
  cooldown_until: string | null;
  last_error: string | null;
  last_error_at: string | null;
  created_at: string;
  updated_at: string;
  daily_used?: number | null;
  monthly_used?: number | null;
};

type SendRow = {
  id: string;
  idempotency_key: string | null;
  request_id: string | null;
  status: "pending" | "sent" | "failed";
  provider_id: string | null;
  provider_message_id: string | null;
  message_ids: string | null;
  from_addr: string;
  to_json: string;
  cc_json: string;
  bcc_json: string;
  subject: string;
  tags_json: string;
  strategy: string | null;
  error: string | null;
  attempts_json: string;
  created_at: string;
  updated_at: string;
};

export class Store {
  private readonly db: Db;
  private readonly secret: string;

  constructor(db: Db, secret: string) {
    this.db = db;
    this.secret = secret;
  }

  async migrate(): Promise<void> {
    await this.db.exec(SCHEMA);
    await this.db.run(
      "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?) ON CONFLICT (version) DO NOTHING",
      [1, new Date().toISOString()],
    );
    await this.db.exec(PRICING);
  }

  async ping(): Promise<void> {
    await this.db.get("SELECT 1 AS ok");
  }

  async listProviders(now = new Date()): Promise<PublicProvider[]> {
    const rows = await this.db.all<ProviderRow>(
      `SELECT p.*, c.cost_micros, c.included_monthly, COALESCE(d.used, 0) AS daily_used, COALESCE(m.used, 0) AS monthly_used
       FROM providers p
       LEFT JOIN provider_pricing c ON c.provider_id = p.id
       LEFT JOIN quota_counters d ON d.provider_id = p.id AND d.period = ?
       LEFT JOIN quota_counters m ON m.provider_id = p.id AND m.period = ?
       ORDER BY p.priority ASC, p.id ASC`,
      [dayPeriod(now), monthPeriod(now)],
    );
    return rows.map((row) => toPublicProvider(row));
  }

  async getProvider(
    id: string,
    now = new Date(),
  ): Promise<(PublicProvider & { secrets: ProviderSecrets }) | undefined> {
    const row = await this.db.get<ProviderRow>(
      `SELECT p.*, c.cost_micros, c.included_monthly, COALESCE(d.used, 0) AS daily_used, COALESCE(m.used, 0) AS monthly_used
       FROM providers p
       LEFT JOIN provider_pricing c ON c.provider_id = p.id
       LEFT JOIN quota_counters d ON d.provider_id = p.id AND d.period = ?
       LEFT JOIN quota_counters m ON m.provider_id = p.id AND m.period = ?
       WHERE p.id = ?`,
      [dayPeriod(now), monthPeriod(now), id],
    );
    if (!row) return undefined;
    return {
      ...toPublicProvider(row),
      secrets: await this.readSecrets(row.secrets_enc),
    };
  }

  snapshots(providers: PublicProvider[]): ProviderSnapshot[] {
    return providers.map((provider) => ({
      id: provider.id,
      kind: provider.kind,
      enabled: provider.enabled,
      priority: provider.priority,
      costPerThousand: provider.costPerThousand,
      includedMonthly: provider.includedMonthly,
      dailyLimit: provider.dailyLimit,
      dailyUsed: provider.dailyUsed,
      monthlyLimit: provider.monthlyLimit,
      monthlyUsed: provider.monthlyUsed,
      cooldownUntil: provider.cooldownUntil,
    }));
  }

  async createProvider(
    draft: ProviderDraft,
    now = new Date(),
  ): Promise<PublicProvider> {
    const id = draft.id ?? (await this.uniqueId(slug(draft.name)));
    const timestamp = now.toISOString();
    await this.db.run(
      `INSERT INTO providers (
        id, kind, name, secrets_enc, config_json, enabled, priority,
        daily_limit, monthly_limit, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        draft.kind,
        draft.name,
        await encryptString(
          this.secret,
          JSON.stringify(normalizeSecrets(draft.secrets)),
        ),
        JSON.stringify(draft.config ?? {}),
        draft.enabled === false ? 0 : 1,
        draft.priority ?? 100,
        draft.dailyLimit ?? null,
        draft.monthlyLimit ?? null,
        timestamp,
        timestamp,
      ],
    );
    await this.setPricing(
      id,
      draft.costPerThousand ?? null,
      draft.includedMonthly ?? null,
    );
    const created = await this.getProvider(id, now);
    if (!created) throw new Error("Provider insert did not persist.");
    return withoutSecrets(created);
  }

  async updateProvider(
    id: string,
    draft: ProviderDraft,
    now = new Date(),
  ): Promise<PublicProvider | undefined> {
    const current = await this.getProvider(id, now);
    if (!current) return undefined;
    const secrets = { ...current.secrets };
    if (draft.secrets?.apiKey) secrets.apiKey = draft.secrets.apiKey;
    if (draft.secrets?.apiSecret) secrets.apiSecret = draft.secrets.apiSecret;
    if (draft.secrets?.webhookSecret)
      secrets.webhookSecret = draft.secrets.webhookSecret;
    const config = { ...current.config, ...(draft.config ?? {}) };
    for (const [key, value] of Object.entries(config))
      if (!value) delete config[key];
    await this.db.run(
      `UPDATE providers SET
        name = ?, secrets_enc = ?, config_json = ?, enabled = ?, priority = ?,
        daily_limit = ?, monthly_limit = ?, updated_at = ?
       WHERE id = ?`,
      [
        draft.name || current.name,
        await encryptString(
          this.secret,
          JSON.stringify(normalizeSecrets(secrets)),
        ),
        JSON.stringify(config),
        draft.enabled == null
          ? boolInt(current.enabled)
          : boolInt(draft.enabled),
        draft.priority ?? current.priority,
        draft.dailyLimit === undefined ? current.dailyLimit : draft.dailyLimit,
        draft.monthlyLimit === undefined
          ? current.monthlyLimit
          : draft.monthlyLimit,
        now.toISOString(),
        id,
      ],
    );
    await this.setPricing(
      id,
      draft.costPerThousand === undefined
        ? current.costPerThousand
        : draft.costPerThousand,
      draft.includedMonthly === undefined
        ? current.includedMonthly
        : draft.includedMonthly,
    );
    const updated = await this.getProvider(id, now);
    return updated && withoutSecrets(updated);
  }

  private async setPricing(
    id: string,
    costPerThousand: number | null,
    includedMonthly: number | null,
  ): Promise<void> {
    await this.db.run(
      `INSERT INTO provider_pricing (provider_id, cost_micros, included_monthly) VALUES (?, ?, ?)
       ON CONFLICT (provider_id) DO UPDATE SET cost_micros = excluded.cost_micros, included_monthly = excluded.included_monthly`,
      [
        id,
        costPerThousand == null ? null : toMicros(costPerThousand),
        includedMonthly,
      ],
    );
  }

  async deleteProvider(id: string): Promise<boolean> {
    const existing = await this.db.get<{ id: string }>(
      "SELECT id FROM providers WHERE id = ?",
      [id],
    );
    if (!existing) return false;
    await this.db.run("DELETE FROM quota_counters WHERE provider_id = ?", [id]);
    await this.db.run("DELETE FROM provider_pricing WHERE provider_id = ?", [
      id,
    ]);
    await this.db.run("DELETE FROM providers WHERE id = ?", [id]);
    return true;
  }

  async noteFailure(
    id: string,
    error: string,
    cooldownUntil: string | null,
    now: Date,
  ): Promise<void> {
    await this.db.run(
      "UPDATE providers SET last_error = ?, last_error_at = ?, cooldown_until = ?, updated_at = ? WHERE id = ?",
      [error, now.toISOString(), cooldownUntil, now.toISOString(), id],
    );
  }

  async noteSuccess(id: string, now: Date): Promise<void> {
    await this.db.run(
      "UPDATE providers SET last_error = NULL, last_error_at = NULL, cooldown_until = NULL, updated_at = ? WHERE id = ?",
      [now.toISOString(), id],
    );
  }

  /**
   * Take quota before the provider is called, so simultaneous sends cannot pass
   * a ceiling together. Returns why there is no room, or the month's count from
   * just before this hold, so two sends cannot both be priced on the last free email.
   */
  async reserveQuota(
    provider: Pick<PublicProvider, "id" | "dailyLimit" | "monthlyLimit">,
    amount: number,
    now: Date,
  ): Promise<{ full: string } | { full: null; monthlyUsed: number }> {
    const day = dayPeriod(now);
    if (
      (await this.take(provider.id, day, amount, provider.dailyLimit)) === null
    )
      return { full: "daily ceiling reached" };
    const used = await this.take(
      provider.id,
      monthPeriod(now),
      amount,
      provider.monthlyLimit,
    );
    if (used === null) {
      await this.giveBack(provider.id, day, amount);
      return { full: "monthly ceiling reached" };
    }
    return { full: null, monthlyUsed: used - amount };
  }

  async releaseQuota(id: string, amount: number, now: Date): Promise<void> {
    await this.giveBack(id, dayPeriod(now), amount);
    await this.giveBack(id, monthPeriod(now), amount);
  }

  /** The counter after taking, or null when the limit leaves no room. */
  private async take(
    id: string,
    period: string,
    amount: number,
    limit: number | null,
  ): Promise<number | null> {
    if (limit != null && amount > limit) return null;
    const row = await this.db.get<{ used: number }>(
      `INSERT INTO quota_counters (provider_id, period, used) VALUES (?, ?, ?)
       ON CONFLICT (provider_id, period) DO UPDATE SET used = quota_counters.used + excluded.used
       ${limit == null ? "" : "WHERE quota_counters.used + excluded.used <= ?"}
       RETURNING used`,
      limit == null ? [id, period, amount] : [id, period, amount, limit],
    );
    return row ? Number(row.used) : null;
  }

  private async giveBack(
    id: string,
    period: string,
    amount: number,
  ): Promise<void> {
    await this.db.run(
      "UPDATE quota_counters SET used = used - ? WHERE provider_id = ? AND period = ?",
      [amount, id, period],
    );
  }

  async sentByKey(idempotencyKey: string): Promise<StoredSend | undefined> {
    const row = await this.db.get<SendRow>(
      "SELECT * FROM sends WHERE idempotency_key = ? AND status = 'sent'",
      [idempotencyKey],
    );
    return row ? toSend(row) : undefined;
  }

  async claimSend(input: {
    idempotencyKey: string | null;
    requestId: string;
    email: OutboundEmail;
    strategy: string;
    now: Date;
  }): Promise<{ mode: "new" | "replay" | "conflict"; send: StoredSend }> {
    if (!input.idempotencyKey) {
      const send = await this.insertPending(newId("em"), input);
      return { mode: "new", send };
    }
    const existing = await this.db.get<SendRow>(
      "SELECT * FROM sends WHERE idempotency_key = ?",
      [input.idempotencyKey],
    );
    if (existing) return this.reuse(existing, input);
    try {
      const send = await this.insertPending(newId("em"), input);
      return { mode: "new", send };
    } catch (error) {
      if (!isUniqueError(error)) throw error;
      const raced = await this.db.get<SendRow>(
        "SELECT * FROM sends WHERE idempotency_key = ?",
        [input.idempotencyKey],
      );
      if (!raced) throw error;
      return this.reuse(raced, input);
    }
  }

  async completeSend(
    id: string,
    fields: {
      providerId: string;
      providerMessageId: string;
      messageIds: string[];
      attempts: Attempt[];
      price: { micros: number | null; free: number };
      now: Date;
    },
  ): Promise<void> {
    // Price first: a crash in between leaves a pending send, not an unpriced one.
    // ponytail: a send rounds to a whole micro-dollar, exact for prices in steps of $0.001 per 1,000.
    await this.db.run(
      `INSERT INTO send_prices (send_id, price_micros, free_emails) VALUES (?, ?, ?)
       ON CONFLICT (send_id) DO UPDATE SET price_micros = excluded.price_micros, free_emails = excluded.free_emails`,
      [
        id,
        fields.price.micros == null ? null : Math.round(fields.price.micros),
        fields.price.free,
      ],
    );
    await this.db.run(
      `UPDATE sends SET status = 'sent', provider_id = ?, provider_message_id = ?, message_ids = ?, attempts_json = ?, error = NULL, updated_at = ? WHERE id = ?`,
      [
        fields.providerId,
        fields.providerMessageId,
        packIds(fields.messageIds),
        JSON.stringify(fields.attempts),
        fields.now.toISOString(),
        id,
      ],
    );
  }

  async failSend(
    id: string,
    error: string,
    attempts: Attempt[],
    now: Date,
  ): Promise<void> {
    await this.db.run(
      "UPDATE sends SET status = 'failed', error = ?, attempts_json = ?, updated_at = ? WHERE id = ?",
      [error, JSON.stringify(attempts), now.toISOString(), id],
    );
  }

  async getSend(id: string): Promise<StoredSend | undefined> {
    const row = await this.db.get<SendRow>("SELECT * FROM sends WHERE id = ?", [
      id,
    ]);
    return row ? toSend(row) : undefined;
  }

  /** What a send cost in US dollars, fixed when it was accepted. Null when unknown. */
  async costOf(sendId: string): Promise<number | null> {
    const row = await this.db.get<{ price_micros: number | string | null }>(
      `SELECT p.price_micros FROM send_prices p JOIN sends s ON s.id = p.send_id
       WHERE p.send_id = ? AND s.status = 'sent'`,
      [sendId],
    );
    return row?.price_micros == null ? null : Number(row.price_micros) / 1e6;
  }

  async listSends(
    limit: number,
  ): Promise<(StoredSend & { lastEvent: string | null })[]> {
    const latest = "FROM sends ORDER BY created_at DESC LIMIT ?";
    const [rows, events] = await Promise.all([
      this.db.all<SendRow>(`SELECT * ${latest}`, [limit]),
      this.db.all<{ send_id: string; type: string }>(
        `SELECT DISTINCT send_id, type FROM events WHERE send_id IN (SELECT id ${latest})`,
        [limit],
      ),
    ]);
    const types = new Map<string, string[]>();
    for (const { send_id, type } of events)
      types.set(send_id, [...(types.get(send_id) ?? []), type]);
    return rows.map((row) => ({
      ...toSend(row),
      lastEvent: mostTelling(types.get(row.id) ?? []),
    }));
  }

  async findSendByProviderMessage(
    providerMessageId: string,
  ): Promise<StoredSend | undefined> {
    const row = await this.db.get<SendRow>(
      `SELECT * FROM sends
       WHERE provider_message_id = ?
          OR (message_ids IS NOT NULL AND message_ids LIKE ? ESCAPE '\\')
       ORDER BY created_at DESC LIMIT 1`,
      [providerMessageId, likePacked(providerMessageId)],
    );
    return row ? toSend(row) : undefined;
  }

  async addEvent(input: {
    sendId: string | null;
    type: string;
    providerId: string | null;
    providerMessageId: string | null;
    email: string | null;
    reason: string | null;
    now: Date;
  }): Promise<StoredEvent> {
    const id = newId("evt");
    const createdAt = input.now.toISOString();
    await this.db.run(
      `INSERT INTO events (id, send_id, type, provider_id, provider_message_id, email, reason, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.sendId,
        input.type,
        input.providerId,
        input.providerMessageId,
        input.email,
        input.reason,
        null,
        createdAt,
      ],
    );
    return {
      id,
      sendId: input.sendId,
      type: input.type,
      providerId: input.providerId,
      providerMessageId: input.providerMessageId,
      email: input.email,
      reason: input.reason,
      createdAt,
    };
  }

  async listEvents(sendId: string): Promise<StoredEvent[]> {
    const rows = await this.db.all<{
      id: string;
      send_id: string | null;
      type: string;
      provider_id: string | null;
      provider_message_id: string | null;
      email: string | null;
      reason: string | null;
      created_at: string;
    }>("SELECT * FROM events WHERE send_id = ? ORDER BY created_at ASC", [
      sendId,
    ]);
    return rows.map((row) => ({
      id: row.id,
      sendId: row.send_id,
      type: row.type,
      providerId: row.provider_id,
      providerMessageId: row.provider_message_id,
      email: row.email,
      reason: row.reason,
      createdAt: row.created_at,
    }));
  }

  async suppressed(emails: string[]): Promise<string[]> {
    if (emails.length === 0) return [];
    const marks = emails.map(() => "?").join(", ");
    const rows = await this.db.all<{ email: string }>(
      `SELECT email FROM suppressions WHERE email IN (${marks})`,
      emails,
    );
    return rows.map((row) => row.email);
  }

  async listSuppressions(limit = 200): Promise<StoredSuppression[]> {
    const rows = await this.db.all<{
      email: string;
      reason: string;
      source_provider: string | null;
      detail: string | null;
      created_at: string;
    }>("SELECT * FROM suppressions ORDER BY created_at DESC LIMIT ?", [limit]);
    return rows.map((row) => ({
      email: row.email,
      reason: row.reason,
      sourceProvider: row.source_provider,
      detail: row.detail,
      createdAt: row.created_at,
    }));
  }

  /** Daily totals per provider, oldest first. Days with nothing are left out. */
  async stats(since: Date): Promise<DailyStat[]> {
    const from = since.toISOString();
    const [sent, failed, events] = await Promise.all([
      this.db.all<StatRow>(
        `SELECT substr(created_at, 1, 10) AS day, provider_id, COUNT(*) AS n FROM sends
         WHERE created_at >= ? AND status = 'sent' GROUP BY substr(created_at, 1, 10), provider_id`,
        [from],
      ),
      // ponytail: scans attempt logs in the window, add an attempts table if this gets slow.
      this.db.all<StatRow>(
        `SELECT substr(s.created_at, 1, 10) AS day, p.id AS provider_id, COUNT(*) AS n
         FROM sends s JOIN providers p
           ON s.attempts_json LIKE '%"providerId":"' || p.id || '","status":"failed"%'
         WHERE s.created_at >= ? GROUP BY substr(s.created_at, 1, 10), p.id`,
        [from],
      ),
      this.db.all<StatRow & { type: string }>(
        `SELECT substr(created_at, 1, 10) AS day, provider_id, type, COUNT(*) AS n FROM events
         WHERE created_at >= ? AND type IN ('delivered', 'bounced', 'complained')
         GROUP BY substr(created_at, 1, 10), provider_id, type`,
        [from],
      ),
    ]);
    const days = new Map<string, DailyStat>();
    const add = (row: StatRow, field: StatField) => {
      if (!row.provider_id) return;
      const key = `${row.day} ${row.provider_id}`;
      const stat = days.get(key) ?? {
        date: row.day,
        provider: row.provider_id,
        sent: 0,
        failed: 0,
        delivered: 0,
        bounced: 0,
      };
      stat[field] += Number(row.n);
      days.set(key, stat);
    };
    for (const row of sent) add(row, "sent");
    for (const row of failed) add(row, "failed");
    for (const row of events)
      add(row, row.type === "delivered" ? "delivered" : "bounced");
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Whole emails per day, oldest first. Days with nothing are left out. */
  async days(since: Date): Promise<DayTotal[]> {
    const event = (types: string) =>
      `EXISTS (SELECT 1 FROM events e WHERE e.send_id = s.id AND e.type IN (${types}))`;
    const rows = await this.db.all<
      { day: string } & Record<Exclude<keyof DayTotal, "date">, number>
    >(
      `SELECT day, COUNT(*) - SUM(failed) - SUM(pending) AS sent, SUM(failed) AS failed,
         SUM(bounced) AS bounced,
         SUM(CASE WHEN bounced = 0 THEN delivered ELSE 0 END) AS delivered,
         SUM(CASE WHEN bounced = 0 THEN rescued ELSE 0 END) AS rescued
       FROM (
         SELECT substr(s.created_at, 1, 10) AS day,
           CASE WHEN s.status = 'failed' THEN 1 ELSE 0 END AS failed,
           CASE WHEN s.status = 'pending' THEN 1 ELSE 0 END AS pending,
           CASE WHEN s.status = 'sent' AND s.attempts_json LIKE '%"status":"failed"%' THEN 1 ELSE 0 END AS rescued,
           CASE WHEN s.status = 'sent' AND ${event("'bounced', 'complained'")} THEN 1 ELSE 0 END AS bounced,
           CASE WHEN s.status = 'sent' AND ${event("'delivered', 'opened', 'clicked'")} THEN 1 ELSE 0 END AS delivered
         FROM sends s WHERE s.created_at >= ?
       ) AS emails GROUP BY day ORDER BY day`,
      [since.toISOString()],
    );
    return rows.map((row) => ({
      date: row.day,
      sent: Number(row.sent),
      delivered: Number(row.delivered),
      rescued: Number(row.rescued),
      bounced: Number(row.bounced),
      failed: Number(row.failed),
    }));
  }

  /** What sends since then cost, against sending the priced ones through the lowest priority number. */
  async savings(since: Date, now: Date): Promise<Savings> {
    // Read from the start of the month: earlier sends have used up part of the
    // baseline provider's included volume.
    const rows = await this.db.all<
      Record<"month" | "emails" | "unpriced" | "free" | "micros", string> & {
        inside: number;
      }
    >(
      `SELECT substr(s.created_at, 1, 7) AS month,
         CASE WHEN s.created_at >= ? THEN 1 ELSE 0 END AS inside,
         SUM(${EMAILS}) AS emails,
         SUM(CASE WHEN p.price_micros IS NULL THEN ${EMAILS} ELSE 0 END) AS unpriced,
         SUM(p.free_emails) AS free, SUM(p.price_micros) AS micros
       FROM sends s LEFT JOIN send_prices p ON p.send_id = s.id
       WHERE s.status = 'sent' AND s.created_at >= ?
       GROUP BY 1, 2 ORDER BY 1, 2`,
      [since.toISOString(), `${since.toISOString().slice(0, 7)}-01`],
    );
    const [provider] = await this.listProviders(now);
    const rate =
      provider?.costPerThousand == null
        ? null
        : toMicros(provider.costPerThousand);
    const cost = (emails: number) =>
      (Math.max(0, emails - (provider?.includedMonthly ?? 0)) * (rate ?? 0)) /
      1000;
    const total = { emails: 0, free: 0, unpriced: 0, spent: 0, baseline: 0 };
    const before = new Map<string, number>();
    for (const row of rows) {
      const priced = Number(row.emails) - Number(row.unpriced);
      if (!Number(row.inside)) {
        before.set(row.month, priced);
        continue;
      }
      const earlier = before.get(row.month) ?? 0;
      total.emails += Number(row.emails);
      total.unpriced += Number(row.unpriced);
      total.free += Number(row.free);
      total.spent += Number(row.micros);
      total.baseline += Math.round(cost(earlier + priced) - cost(earlier));
    }
    return {
      currency: "USD",
      emails: total.emails,
      freeEmails: total.free,
      unpricedEmails: total.unpriced,
      spent: total.spent / 1_000_000,
      baseline: rate == null ? null : total.baseline / 1_000_000,
      baselineProvider: provider?.id ?? null,
      saved: rate == null ? null : (total.baseline - total.spent) / 1_000_000,
    };
  }

  async countSuppressions(): Promise<number> {
    const row = await this.db.get<{ count: number | string }>(
      "SELECT COUNT(*) AS count FROM suppressions",
    );
    return Number(row?.count ?? 0);
  }

  async suppress(
    email: string,
    reason: string,
    sourceProvider: string | null,
    detail: string | null,
    now: Date,
  ): Promise<void> {
    await this.db.run(
      `INSERT INTO suppressions (email, reason, source_provider, detail, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET reason = excluded.reason, source_provider = excluded.source_provider, detail = excluded.detail`,
      [email.toLowerCase(), reason, sourceProvider, detail, now.toISOString()],
    );
  }

  async unsuppress(email: string): Promise<boolean> {
    const existing = await this.db.get<{ email: string }>(
      "SELECT email FROM suppressions WHERE email = ?",
      [email.toLowerCase()],
    );
    if (!existing) return false;
    await this.db.run("DELETE FROM suppressions WHERE email = ?", [
      email.toLowerCase(),
    ]);
    return true;
  }

  async listRoutes(): Promise<StoredRoute[]> {
    const rows = await this.db.all<{
      id: string;
      name: string;
      strategy: Strategy;
      provider_ids_json: string | null;
      tag: string | null;
      from_domain: string | null;
      is_default: number;
      enabled: number;
    }>("SELECT * FROM routes ORDER BY is_default DESC, created_at ASC");
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      strategy: row.strategy,
      providerIds: row.provider_ids_json
        ? (JSON.parse(row.provider_ids_json) as string[])
        : null,
      tag: row.tag,
      fromDomain: row.from_domain,
      isDefault: row.is_default === 1,
      enabled: row.enabled === 1,
    }));
  }

  async createRoute(
    input: Omit<StoredRoute, "id">,
    now = new Date(),
  ): Promise<StoredRoute> {
    if (input.isDefault)
      await this.db.run(
        "UPDATE routes SET is_default = 0 WHERE is_default = 1",
      );
    const id = newId("route");
    const timestamp = now.toISOString();
    await this.db.run(
      `INSERT INTO routes (id, name, strategy, provider_ids_json, tag, from_domain, is_default, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.name,
        input.strategy,
        input.providerIds ? JSON.stringify(input.providerIds) : null,
        input.tag,
        input.fromDomain,
        boolInt(input.isDefault),
        boolInt(input.enabled),
        timestamp,
        timestamp,
      ],
    );
    const created = (await this.listRoutes()).find((route) => route.id === id);
    if (!created) throw new Error("Route insert did not persist.");
    return created;
  }

  async updateRoute(
    id: string,
    input: Omit<StoredRoute, "id">,
    now = new Date(),
  ): Promise<StoredRoute | undefined> {
    const existing = (await this.listRoutes()).find((route) => route.id === id);
    if (!existing) return undefined;
    if (input.isDefault)
      await this.db.run(
        "UPDATE routes SET is_default = 0 WHERE is_default = 1 AND id <> ?",
        [id],
      );
    await this.db.run(
      "UPDATE routes SET name = ?, strategy = ?, provider_ids_json = ?, tag = ?, from_domain = ?, is_default = ?, enabled = ?, updated_at = ? WHERE id = ?",
      [
        input.name,
        input.strategy,
        input.providerIds ? JSON.stringify(input.providerIds) : null,
        input.tag,
        input.fromDomain,
        boolInt(input.isDefault),
        boolInt(input.enabled),
        now.toISOString(),
        id,
      ],
    );
    return (await this.listRoutes()).find((route) => route.id === id);
  }

  async deleteRoute(id: string): Promise<boolean> {
    const existing = await this.db.get<{ id: string }>(
      "SELECT id FROM routes WHERE id = ?",
      [id],
    );
    if (!existing) return false;
    await this.db.run("DELETE FROM routes WHERE id = ?", [id]);
    return true;
  }

  async listWebhooks(): Promise<StoredWebhook[]> {
    const rows = await this.db.all<{
      id: string;
      url: string;
      secret: string;
      enabled: number;
      last_status: number | null;
      last_error: string | null;
      last_delivery_at: string | null;
      created_at: string;
    }>("SELECT * FROM webhook_endpoints ORDER BY created_at ASC");
    return rows.map(toWebhook);
  }

  async createWebhook(url: string, now = new Date()): Promise<StoredWebhook> {
    const id = newId("wh");
    const secret = newId("whsec");
    const createdAt = now.toISOString();
    await this.db.run(
      "INSERT INTO webhook_endpoints (id, url, secret, enabled, created_at) VALUES (?, ?, ?, 1, ?)",
      [id, url, secret, createdAt],
    );
    return {
      id,
      url,
      secret,
      enabled: true,
      lastStatus: null,
      lastError: null,
      lastDeliveryAt: null,
      createdAt,
    };
  }

  async deleteWebhook(id: string): Promise<boolean> {
    const existing = await this.db.get<{ id: string }>(
      "SELECT id FROM webhook_endpoints WHERE id = ?",
      [id],
    );
    if (!existing) return false;
    await this.db.run("DELETE FROM webhook_endpoints WHERE id = ?", [id]);
    return true;
  }

  async touchWebhook(
    id: string,
    status: number,
    error: string | null,
    now: Date,
  ): Promise<void> {
    await this.db.run(
      "UPDATE webhook_endpoints SET last_status = ?, last_error = ?, last_delivery_at = ? WHERE id = ?",
      [status, error, now.toISOString(), id],
    );
  }

  async getCursor(key: string): Promise<number> {
    const row = await this.db.get<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?",
      [key],
    );
    return row ? Number(row.value) || 0 : 0;
  }

  async setCursor(key: string, value: number): Promise<void> {
    await this.db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [key, String(value)],
    );
  }

  private async reuse(
    existing: SendRow,
    input: { now: Date; idempotencyKey: string | null },
  ): Promise<{ mode: "new" | "replay" | "conflict"; send: StoredSend }> {
    if (existing.status === "sent")
      return { mode: "replay", send: toSend(existing) };
    const age = input.now.getTime() - new Date(existing.updated_at).getTime();
    if (existing.status === "pending" && age < STALE_PENDING_MS)
      return { mode: "conflict", send: toSend(existing) };
    await this.db.run(
      "UPDATE sends SET status = 'pending', error = NULL, attempts_json = '[]', updated_at = ? WHERE id = ?",
      [input.now.toISOString(), existing.id],
    );
    const send = await this.getSend(existing.id);
    if (!send) throw new Error("Send disappeared during idempotency takeover.");
    return { mode: "new", send };
  }

  private async insertPending(
    id: string,
    input: {
      idempotencyKey: string | null;
      requestId: string;
      email: OutboundEmail;
      strategy: string;
      now: Date;
    },
  ): Promise<StoredSend> {
    const timestamp = input.now.toISOString();
    await this.db.run(
      `INSERT INTO sends (
        id, idempotency_key, request_id, status, from_addr, to_json, cc_json, bcc_json, subject, tags_json, strategy, attempts_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      [
        id,
        input.idempotencyKey,
        input.requestId,
        input.email.from,
        JSON.stringify(input.email.to),
        JSON.stringify(input.email.cc),
        JSON.stringify(input.email.bcc),
        input.email.subject,
        JSON.stringify(input.email.tags),
        input.strategy,
        timestamp,
        timestamp,
      ],
    );
    const send = await this.getSend(id);
    if (!send) throw new Error("Send insert did not persist.");
    return send;
  }

  private async readSecrets(payload: string): Promise<ProviderSecrets> {
    const parsed = JSON.parse(
      await decryptString(this.secret, payload),
    ) as Partial<ProviderSecrets>;
    return normalizeSecrets(parsed);
  }

  private async uniqueId(base: string): Promise<string> {
    let id = base;
    let suffix = 2;
    while (await this.db.get("SELECT id FROM providers WHERE id = ?", [id])) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    return id;
  }
}

/** Create and update answer over HTTP, and keys are write-only there. */
function withoutSecrets({
  secrets: _,
  ...provider
}: PublicProvider & { secrets: ProviderSecrets }): PublicProvider {
  return provider;
}

function toPublicProvider(row: ProviderRow): PublicProvider {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    enabled: Number(row.enabled) === 1,
    priority: Number(row.priority),
    costPerThousand:
      row.cost_micros == null ? null : Number(row.cost_micros) / 1_000_000,
    includedMonthly:
      row.included_monthly == null ? null : Number(row.included_monthly),
    dailyLimit: row.daily_limit == null ? null : Number(row.daily_limit),
    dailyUsed: Number(row.daily_used ?? 0),
    monthlyLimit: row.monthly_limit == null ? null : Number(row.monthly_limit),
    monthlyUsed: Number(row.monthly_used ?? 0),
    cooldownUntil: row.cooldown_until,
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
    config: parseConfig(row.config_json),
    createdAt: row.created_at,
  };
}

function toSend(row: SendRow): StoredSend {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    requestId: row.request_id,
    status: row.status,
    providerId: row.provider_id,
    providerMessageId: row.provider_message_id,
    messageIds: unpackIds(row.message_ids),
    from: row.from_addr,
    to: JSON.parse(row.to_json) as string[],
    cc: JSON.parse(row.cc_json) as string[],
    bcc: JSON.parse(row.bcc_json) as string[],
    subject: row.subject,
    tags: JSON.parse(row.tags_json) as { name: string; value: string }[],
    strategy: row.strategy,
    error: row.error,
    attempts: JSON.parse(row.attempts_json) as Attempt[],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toWebhook(row: {
  id: string;
  url: string;
  secret: string;
  enabled: number;
  last_status: number | null;
  last_error: string | null;
  last_delivery_at: string | null;
  created_at: string;
}): StoredWebhook {
  return {
    id: row.id,
    url: row.url,
    secret: row.secret,
    enabled: Number(row.enabled) === 1,
    lastStatus: row.last_status == null ? null : Number(row.last_status),
    lastError: row.last_error,
    lastDeliveryAt: row.last_delivery_at,
    createdAt: row.created_at,
  };
}

function parseConfig(value: string): Record<string, string> {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const config: Record<string, string> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (typeof entry === "string") config[key] = entry;
    }
    return config;
  } catch {
    return {};
  }
}

function normalizeSecrets(
  secrets: Partial<ProviderSecrets> | undefined,
): ProviderSecrets {
  return {
    apiKey: secrets?.apiKey ?? "",
    apiSecret: secrets?.apiSecret,
    webhookSecret: secrets?.webhookSecret,
  };
}

function slug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "provider";
}

function boolInt(value: boolean): number {
  return value ? 1 : 0;
}

function packIds(ids: string[]): string {
  return `|${ids.join("|")}|`;
}

function unpackIds(value: string | null): string[] {
  if (!value) return [];
  return value.split("|").filter(Boolean);
}

function likePacked(id: string): string {
  const escaped = id
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
  return `%|${escaped}|%`;
}

function isUniqueError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /unique|23505/i.test(message);
}
