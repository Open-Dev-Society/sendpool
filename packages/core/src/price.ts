import type { ProviderSnapshot } from "./types.ts";

type Priced = Pick<
  ProviderSnapshot,
  "costPerThousand" | "includedMonthly" | "monthlyUsed"
>;

/** Dollars to whole micro-dollars. Money is stored and added up as integers. */
export function toMicros(dollars: number): number {
  return Math.round(dollars * 1_000_000);
}

/**
 * What this many more emails cost right now, in micro-dollars, and how many of
 * them cost nothing. Only the part past includedMonthly is charged. Null micros
 * means the price is unknown.
 */
export function marginalPrice(
  provider: Priced,
  emails: number,
): { micros: number | null; free: number } {
  const room = Math.max(
    0,
    (provider.includedMonthly ?? 0) - provider.monthlyUsed,
  );
  const covered = Math.min(emails, room);
  if (covered === emails || provider.costPerThousand === 0)
    return { micros: 0, free: emails };
  if (provider.costPerThousand == null) return { micros: null, free: 0 };
  return {
    micros: ((emails - covered) * toMicros(provider.costPerThousand)) / 1000,
    free: covered,
  };
}
