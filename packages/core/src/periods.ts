/** Quota windows use UTC, matching providers such as Resend that reset at 00:00 UTC. */
export function dayPeriod(now: Date): string {
  return `day:${now.toISOString().slice(0, 10)}`;
}

export function monthPeriod(now: Date): string {
  return `month:${now.toISOString().slice(0, 7)}`;
}

export function nextUtcMidnight(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
}
