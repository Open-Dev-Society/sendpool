import { createApp } from "./app.ts";
import { type D1Like, openD1 } from "./d1.ts";
import { seedMockProviders } from "./seed.ts";
import { Store } from "./store.ts";

export interface Env {
  DB: D1Like;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  SENDPOOL_API_KEY: string;
  SENDPOOL_SECRET: string;
  SENDPOOL_SEED_MOCK?: string;
  SENDPOOL_CORS_ORIGIN?: string;
  SENDPOOL_PUBLIC_URL?: string;
}

let booted: Promise<ReturnType<typeof createApp>> | undefined;

function boot(env: Env): Promise<ReturnType<typeof createApp>> {
  booted ??= (async () => {
    const store = new Store(openD1(env.DB), env.SENDPOOL_SECRET);
    await store.migrate();
    if (env.SENDPOOL_SEED_MOCK === "true") await seedMockProviders(store);
    return createApp({
      store,
      apiKey: env.SENDPOOL_API_KEY,
      corsOrigin: env.SENDPOOL_CORS_ORIGIN,
      publicUrl: env.SENDPOOL_PUBLIC_URL,
    });
  })().catch((error: unknown) => {
    booted = undefined;
    throw error;
  });
  return booted;
}

const API = [/^\/health$/, /^\/emails(\/|$)/, /^\/v1(\/|$)/, /^\/hooks(\/|$)/];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (!API.some((pattern) => pattern.test(path)) && env.ASSETS)
      return env.ASSETS.fetch(request);
    try {
      return (await boot(env)).fetch(request);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Worker failed to start.";
      return Response.json(
        { statusCode: 500, name: "internal_error", message },
        { status: 500 },
      );
    }
  },
};
