import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { dashboardHandler } from "./dashboard.ts";
import { loadEnv } from "./env.ts";
import { openPostgres } from "./postgres.ts";
import { seedMockProviders } from "./seed.ts";
import { openSqlite } from "./sqlite.ts";
import { Store } from "./store.ts";
import { VERSION } from "./version.ts";

const here = dirname(fileURLToPath(import.meta.url));
// The first file to set a variable wins, so .env.local comes first.
loadEnv(resolve(here, "../../../.env.local"));
loadEnv();
// `pnpm start` runs in packages/server, and the README puts .env in the repo root.
loadEnv(resolve(here, "../../../.env"));

const apiKey = process.env.SENDPOOL_API_KEY ?? "";
const secret = process.env.SENDPOOL_SECRET ?? "";
if (apiKey.length < 8) {
  console.error(
    "Set SENDPOOL_API_KEY (at least 8 characters). Copy .env.example to .env to start locally.",
  );
  process.exit(1);
}
if (secret.length < 16) {
  console.error(
    "Set SENDPOOL_SECRET to at least 16 characters. It encrypts provider keys at rest.",
  );
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
const db = databaseUrl?.startsWith("postgres")
  ? openPostgres(databaseUrl)
  : openSqlite(process.env.DATABASE_PATH || "./data/sendpool.sqlite");
const store = new Store(db, secret);
await store.migrate();
if (process.env.SENDPOOL_SEED_MOCK === "true") await seedMockProviders(store);

const dist =
  process.env.SENDPOOL_DASHBOARD_DIST || resolve(here, "../../dashboard/dist");
const app = createApp({
  store,
  apiKey,
  corsOrigin: process.env.SENDPOOL_CORS_ORIGIN,
  publicUrl: process.env.SENDPOOL_PUBLIC_URL,
  serveDashboard: dashboardHandler(dist),
});

if (apiKey === "sp_dev_change_me" || secret === "dev-only-secret-change-me") {
  console.warn(
    "Sendpool is using the development API key and secret. Change both before exposing this port.",
  );
}

const port = Number(process.env.PORT || 8787);
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    void respond(req, res, Buffer.concat(chunks)).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "request failed";
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({ statusCode: 500, name: "internal_error", message }),
      );
    });
  });
});

server.listen(port, () => {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "sendpool listening",
      version: VERSION,
      port,
      dashboard: dist,
    }),
  );
});

async function respond(
  req: import("node:http").IncomingMessage,
  res: import("node:http").ServerResponse,
  body: Buffer,
): Promise<void> {
  const host = req.headers.host ?? `localhost:${port}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    if (Array.isArray(value))
      for (const item of value) headers.append(key, item);
    else headers.set(key, value);
  }
  const method = req.method ?? "GET";
  const request = new Request(`http://${host}${req.url ?? "/"}`, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : body,
  });
  const response = await app.fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  res.end(Buffer.from(await response.arrayBuffer()));
}
