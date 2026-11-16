import { nextUtcMidnight } from "./periods.ts";
import type { ProviderErrorKind } from "./types.ts";

const MINUTE = 60_000;

/**
 * How long to leave a provider out of rotation after a failed attempt.
 * Permanent payload errors do not cool a provider down: the next message may be valid.
 */
export function cooldownUntil(
  kind: ProviderErrorKind,
  status: number | undefined,
  message: string,
  now: Date,
): Date | null {
  if (kind === "permanent") return null;
  if (kind === "auth") return new Date(now.getTime() + 5 * MINUTE);
  if (kind === "timeout") return new Date(now.getTime() + MINUTE);
  if (/daily/i.test(message)) return nextUtcMidnight(now);
  if (status != null && status >= 500) return new Date(now.getTime() + MINUTE);
  return new Date(now.getTime() + 15 * MINUTE);
}
