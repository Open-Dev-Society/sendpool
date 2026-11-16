import type { Store } from "./store.ts";

/** Idempotent sandbox: a provider that always rate-limits, and one that accepts. */
export async function seedMockProviders(store: Store): Promise<void> {
  const providers = await store.listProviders();
  if (!providers.some((provider) => provider.id === "mock-primary")) {
    await store.createProvider({
      id: "mock-primary",
      kind: "mock",
      name: "Mock primary",
      secrets: {},
      config: { failMode: "always-429" },
      priority: 10,
      costPerThousand: 0,
    });
  }
  if (!providers.some((provider) => provider.id === "mock-backup")) {
    await store.createProvider({
      id: "mock-backup",
      kind: "mock",
      name: "Mock backup",
      secrets: {},
      config: { failMode: "never" },
      priority: 20,
      costPerThousand: 0,
    });
  }
  const routes = await store.listRoutes();
  if (routes.length === 0) {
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
}
