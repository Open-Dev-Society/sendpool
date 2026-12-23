import type { ProviderRecord, SendRecord } from "./api.ts";
import { isCooling } from "./routing.ts";
import { Icon, clock } from "./ui.tsx";

/** Green works, amber needs a look soon, red has failed, and off is simply not in use. */
export type Tone = "good" | "warn" | "bad" | "off";

/** What can be known about an email, the most telling first. */
const STATE: Record<string, [string, Tone]> = {
  complained: ["Marked as spam", "bad"],
  bounced: ["Bounced", "bad"],
  unsubscribed: ["Unsubscribed", "off"],
  clicked: ["Clicked", "good"],
  opened: ["Opened", "good"],
  delivered: ["Delivered", "good"],
  deferred: ["Delayed", "warn"],
  // Handed over, but nobody has said it arrived.
  sent: ["Accepted", "off"],
  pending: ["Sending", "off"],
  failed: ["Not sent", "bad"],
};
export const STATES = Object.keys(STATE);
export const stateName = (state: string) => STATE[state]?.[0] ?? state;
export const toneOf = (state: string): Tone => STATE[state]?.[1] ?? "off";
/** Webhooks can arrive out of order, so rank decides, not time. */
export const furthest = (states: string[]) =>
  STATES.find((state) => states.includes(state)) ?? "sent";

export const sendState = (send: SendRecord) =>
  furthest([send.status, send.last_event ?? ""]);
export const isProblem = (send: SendRecord) =>
  ["bad", "warn"].includes(toneOf(sendState(send)));
/** A service failed, and another one took the email. */
export const isRescued = (send: SendRecord) =>
  send.status === "sent" &&
  toneOf(sendState(send)) !== "bad" &&
  send.attempts.some((attempt) => attempt.status === "failed");

/** How a service is doing, in a few words. */
export function serviceState(provider: ProviderRecord): [string, Tone] {
  if (!provider.enabled) return ["Off", "off"];
  if (isCooling(provider))
    return [`Resting until ${clock(provider.cooldownUntil)}`, "bad"];
  const { dailyLimit, dailyUsed, monthlyLimit, monthlyUsed } = provider;
  if (dailyLimit !== null && dailyUsed >= dailyLimit)
    return ["Daily limit reached", "bad"];
  if (monthlyLimit !== null && monthlyUsed >= monthlyLimit)
    return ["Monthly limit reached", "bad"];
  if (provider.lastError) return ["Last try failed", "warn"];
  if (
    (dailyLimit !== null && dailyUsed >= dailyLimit * 0.9) ||
    (monthlyLimit !== null && monthlyUsed >= monthlyLimit * 0.9)
  )
    return ["Near its limit", "warn"];
  return ["Working", "good"];
}

export function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** The same four states as a small round mark. A word has to stand next to it. */
export function Mark({ tone }: { tone: Tone }) {
  return (
    <span className={`mark ${tone}`} aria-hidden="true">
      {tone === "off" ? (
        <svg className="icon line" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" strokeDasharray="3.6 3.47" />
        </svg>
      ) : (
        <Icon
          name={({ good: "done", warn: "warn", bad: "fail" } as const)[tone]}
        />
      )}
    </span>
  );
}
