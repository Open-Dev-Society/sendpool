import { expect, it } from "vitest";
import { seedMockProviders } from "./seed.ts";
import { openSqlite } from "./sqlite.ts";
import { Store } from "./store.ts";

it("adds the test providers once, and never brings a removed one back", async () => {
  const store = new Store(openSqlite(":memory:"), "test-secret-value");
  await store.migrate();
  const ids = async () => (await store.listProviders()).map(({ id }) => id);
  await seedMockProviders(store);
  expect(await ids()).toEqual(["mock-primary", "mock-backup"]);
  await store.deleteProvider("mock-primary");
  await seedMockProviders(store);
  expect(await ids()).toEqual(["mock-backup"]);
  await store.deleteProvider("mock-backup");
  await seedMockProviders(store);
  expect(await ids()).toEqual([]);
});
