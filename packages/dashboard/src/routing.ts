import { planRoute } from "../../core/src/plan.ts";
import type { Strategy } from "../../core/src/types.ts";
import type { Overview, ProviderRecord } from "./api.ts";

export function isCooling(provider: ProviderRecord): boolean {
  return (
    provider.cooldownUntil != null &&
    Date.parse(provider.cooldownUntil) > Date.now()
  );
}

/** The order the router itself would try for one email on the default route. */
export function nextInLine(overview: Overview): {
  strategy: string;
  order: string[];
} {
  const route = overview.routes.find((item) => item.isDefault && item.enabled);
  const strategy = route?.strategy ?? "failover";
  const pool = overview.providers.filter(
    (provider) =>
      !route?.providerIds?.length || route.providerIds.includes(provider.id),
  );
  const { order } = planRoute({
    strategy: strategy as Strategy,
    providers: pool.map((provider) => ({
      ...provider,
      includedMonthly: provider.includedMonthly ?? null,
    })),
    recipientCount: 1,
    now: new Date(),
  });
  return { strategy, order };
}
