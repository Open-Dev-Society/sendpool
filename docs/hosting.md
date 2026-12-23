# Self-hosting

Sendpool is one program and one database. Pick one way to run it. [Start here](start.md) has the first steps for Docker and Node.js.

## Before others can reach it

- Set your own `SENDPOOL_API_KEY`. It is the only thing between the internet and your services.
- Set your own `SENDPOOL_SECRET`, and keep a copy somewhere else. If you lose it, you have to enter every service's key again.
- Put it behind a web server that adds https. Sendpool itself only speaks http.
- Set `SENDPOOL_PUBLIC_URL` to that https address, so [delivery tracking](delivery.md) works.

Sendpool doesn't limit how many requests someone can make. Do that in your web server if you need it.

## Settings

Set these in `.env`, then restart.

| Name | What it does |
|---|---|
| `SENDPOOL_API_KEY` | Required, at least 8 characters. You sign in with it, and your apps send with it. |
| `SENDPOOL_SECRET` | Required, at least 16 characters. Encrypts the keys of your services. |
| `SENDPOOL_PUBLIC_URL` | The address others reach Sendpool at, such as `https://send.example.com`. |
| `SENDPOOL_SEED_MOCK` | `true` adds two test services to a new database. |
| `SENDPOOL_CORS_ORIGIN` | Which website may call the API from a browser. `*`, the default, is every website. They still need the key. |
| `PORT` | 8787 if you leave it out. |
| `DATABASE_PATH` | The SQLite file. A path without a leading `/` starts in `packages/server`. |
| `DATABASE_URL` | A `postgres://` address, to use Postgres in place of SQLite. |
| `SENDPOOL_DASHBOARD_DIST` | Where the built dashboard is. You only need it if you moved it. |

Docker Compose passes on the first four. Add the others under `environment` in `docker-compose.yml` if you need them.

## Docker

```bash
docker compose up --build -d
```

It starts again by itself after a restart of the machine. The database is in the volume `sendpool-data`, which stays when you rebuild. `docker compose logs -f` shows what it prints.

## Node.js

You need Node.js 22.18 or newer and pnpm 10.

```bash
pnpm install
pnpm start
```

`pnpm start` builds the dashboard first. The database is `packages/server/data/sendpool.sqlite`. Node.js prints a warning that SQLite is experimental in some versions. You can ignore it.

## Cloudflare Workers

The database is Cloudflare D1. Log in and create it:

```bash
pnpm install
pnpm --filter @opendevsociety/sendpool-dashboard build
cd packages/server
npx wrangler login
npx wrangler d1 create sendpool
```

Put the `database_id` it prints in `packages/server/wrangler.toml`. Then set the secrets and deploy:

```bash
npx wrangler secret put SENDPOOL_API_KEY
npx wrangler secret put SENDPOOL_SECRET
npx wrangler secret put SENDPOOL_PUBLIC_URL
npx wrangler deploy
```

To try it on your own computer first:

```bash
cp .dev.vars.example .dev.vars
npx wrangler dev
```

Workers can't connect to port 25. If an SMTP server has a bad certificate, they only report an internal error.

## Postgres

SQLite is enough for one server. To use Postgres, set `DATABASE_URL` in `.env`:

```bash
DATABASE_URL=postgres://user:password@localhost:5432/sendpool
```

Sendpool creates its tables when it starts. It doesn't move data over from SQLite. The automated tests run on SQLite only.

## Back up

You need two things: the database and your `SENDPOOL_SECRET`. The keys in the database can't be read without it.

With Docker:

```bash
docker compose stop
docker compose cp sendpool:/data ./sendpool-backup
docker compose start
```

With Node.js, stop Sendpool and copy the whole folder. Recent changes can be in the files next to `sendpool.sqlite`:

```bash
cp -r packages/server/data ./sendpool-backup
```

On Cloudflare, in `packages/server`:

```bash
npx wrangler d1 export sendpool --remote --output sendpool-backup.sql
```

To restore, stop Sendpool, put the files back in the same place and start it with the same `SENDPOOL_SECRET`.

## Update

Back up first. The database is brought up to date when the new version starts.

```bash
git pull
```

Then start it again:

- Docker: `docker compose up --build -d`
- Node.js: `pnpm install`, then `pnpm start`
- Cloudflare: build the dashboard and run `npx wrangler deploy`, as above
