import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["packages/**/*.test.ts"],
    testTimeout: 20_000,
    env: {
      NODE_NO_WARNINGS: "1",
    },
  },
});
