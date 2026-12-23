# Contributing to Sendpool

Sendpool is an [Open Dev Society](https://opendevsociety.org) project. Issues and pull requests are welcome, including from people sending their first patch.

By contributing, you agree that your contribution is licensed under the Apache License 2.0.

## What we will not take

Patches that help someone open, rotate, or automate extra accounts at one provider. Several providers ban that, and it is outside what Sendpool is for. A user connects accounts they already have.

## Setup

Node.js 22.18 or newer and pnpm 10.

```bash
pnpm install
cp .env.example .env
pnpm test
pnpm typecheck
pnpm lint
```

`pnpm start` builds the dashboard and starts the API on port 8787. `pnpm dev` starts the API only, and `pnpm dev:dashboard` starts Vite on port 5173 with the API proxied.

## Tests

Routing tests live in `packages/core`. Adapter tests mock `fetch` and live in `packages/providers`. The HTTP failover test uses the in-memory SQLite database and the mock provider. Run `pnpm test`.

Please add a test when you change routing, an adapter request, or a webhook parser.

## Adding a provider

1. Add an adapter in `packages/providers/src/adapters/` that implements `ProviderAdapter` from `@opendevsociety/sendpool-core`: `send`, `parseWebhook`, and `verifyWebhook` when a signing scheme exists.
2. Register it in `packages/providers/src/index.ts`.
3. Add a catalog entry in `packages/providers/src/catalog.ts` so the dashboard can render the form. Only include a terms note or a free-plan preset when you can point at the official page you read, and date it.
4. Add a mocked HTTP test that locks the URL, the auth header, and one webhook payload.
5. Run `pnpm test -u`. It writes `docs/services.md` again from the catalog.
6. If you could not confirm a field against current official docs, mark it with `NOTE(unverified):` and mention it in the pull request.

Use `fetch`. Do not add a provider SDK. The same code runs on Cloudflare Workers, and most SDKs assume Node.

## Docs

The pages in `docs/` are shown on GitHub and in the dashboard at `#/docs`. Bold text means a label on the screen and the headings in `docs/trouble.md` are real messages, and the tests check both. If you rename a button or a message, the test tells you which page to change.

## Good first issues

Look for the `good first issue` label. Create that label in the repository settings if it is not there yet. Concrete starting points:

- Capture a real webhook fixture for a provider whose parser is marked unverified, and adjust the parser to match it.
- Surface `lastStatus` from outbound webhooks on the dashboard.
- Improve an empty state or a form hint without changing the API.

## Pull requests

Keep the change focused. Fill in the pull request template. CI runs lint, typecheck, and tests.

Do not commit `.env`, provider keys, or a populated SQLite file.
