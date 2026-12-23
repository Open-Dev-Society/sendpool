import type { Store } from "./store.ts";

/**
 * Sandbox for a brand new database: a provider that always rate-limits, and one that accepts.
 * Later starts leave everything alone, so a removed one stays removed.
 */
export async function seedMockProviders(store: Store): Promise<void> {
  const [providers, routes] = await Promise.all([
    store.listProviders(),
    store.listRoutes(),
  ]);
  if (providers.length > 0 || routes.length > 0) return;
  await store.createProvider({
    id: "mock-primary",
    kind: "mock",
    name: "Mock primary",
    secrets: {},
    config: { failMode: "always-429" },
    priority: 10,
    costPerThousand: 0,
  });
  await store.createProvider({
    id: "mock-backup",
    kind: "mock",
    name: "Mock backup",
    secrets: {},
    config: { failMode: "never" },
    priority: 20,
    costPerThousand: 0,
  });
  await store.createRoute({
    name: "Default",
    strategy: "failover",
    providerIds: null,
    tag: null,
    fromDomain: null,
    isDefault: true,
    enabled: true,
  });
}
