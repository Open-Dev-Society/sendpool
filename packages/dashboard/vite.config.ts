import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { docs } from "./docs.ts";

// Which Sendpool the dev server talks to.
const api = process.env.SENDPOOL_API ?? "http://localhost:8787";

export default defineConfig({
  plugins: [docs(), react()],
  server: {
    port: 5173,
    proxy: {
      "/emails": api,
      "/v1": api,
      "/health": api,
      "/hooks": api,
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: true,
    // Over a hundred logos: load the few in view, not all of them in the script.
    assetsInlineLimit: (file) => (file.includes("/logos/") ? false : undefined),
  },
});
