# Sendpool

Why stick to one email provider? Use them all through one API: higher limits, no downtime, lower cost.

Sendpool is an open-source, self-hostable email router from [Open Dev Society](https://opendevsociety.org). You bring the API keys you already have for Resend, Amazon SES, Postmark, Mailgun, SendGrid, Brevo, MailerSend, SMTP2GO, Mailjet, Mailtrap, Elastic Email, Plunk, Mandrill, SparkPost, or ZeptoMail, or the SMTP login of any other service. Sendpool gives you one send API, spreads each provider's quota, fails over when a provider is down or capped, and turns bounces into one stream.

It is a router, not a pile of free accounts. One account per provider. Your keys. See [Provider terms](#provider-terms).

```mermaid
flowchart LR
  app[Your app] -->|POST /emails| api[Sendpool API]
  api --> router[Router]
  router --> quota[(Quota store)]
  router --> resend[Resend]
  router --> ses[Amazon SES]
  router --> postmark[Postmark]
  resend -->|webhook| norm[Normaliser]
  ses -->|webhook| norm
  postmark -->|webhook| norm
  norm --> suppress[Suppressions]
  norm --> out[Your webhook]
  dash[Dashboard] --> api
```

## Quickstart

Docker is the short path. It seeds two mock providers so you can watch failover without an API key.

```bash
docker compose up --build
```

Open <http://localhost:8787>. The development API key is `sp_dev_change_me`. Change `SENDPOOL_API_KEY` and `SENDPOOL_SECRET` before anyone else can reach the port. The server prints a warning when those defaults are in use.

Send a message. The seeded `mock-primary` provider always returns a rate limit. `mock-backup` accepts. Failover is the default route, and lower priority numbers are tried first.

```bash
curl -sS http://localhost:8787/emails \
  -H "Authorization: Bearer sp_dev_change_me" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{"from":"Sendpool Demo <demo@example.com>","to":["you@example.com"],"subject":"Hello from Sendpool","text":"Routed through whichever provider could take it."}'
```

The JSON response includes `attempts`: `mock-primary` failed, `mock-backup` accepted. Send the same curl again. The idempotency key returns the original id and does not send a second time. The first provider then cools down, so later sends skip it until the cooldown passes. The attempt list on that first id stays in the dashboard.

A hard bounce on the mock provider suppresses the address everywhere:

```bash
curl -sS http://localhost:8787/emails \
  -H "Authorization: Bearer sp_dev_change_me" \
  -H "Content-Type: application/json" \
  -H "X-Sendpool-Provider: mock-backup" \
  -d '{"from":"Sendpool Demo <demo@example.com>","to":["bounce@example.com"],"subject":"Bounce","text":"This address will be suppressed."}'
```

`complaint@`, `unsubscribe@`, and `defer@` are the other mock local-parts. `defer` is recorded and not suppressed.

### Without Docker

Node.js 22.18 or newer, and pnpm 10.

```bash
pnpm install
cp .env.example .env
pnpm start
```

`pnpm start` builds the dashboard and listens on port 8787. Put your own `SENDPOOL_API_KEY` and `SENDPOOL_SECRET` in `.env`. `SENDPOOL_SEED_MOCK=true` creates the same two mock providers. The TypeScript client in this repo can send it:

```bash
SENDPOOL_API_KEY=replace-me node examples/send.ts
```

## Send

The HTTP API matches Resend's `POST /emails`, so moving an existing Resend integration is a base-URL change plus your Sendpool key. Extra fields are optional.

```ts
import { Sendpool } from "@opendevsociety/sendpool";

const sendpool = new Sendpool(process.env.SENDPOOL_API_KEY!, {
  baseUrl: "http://localhost:8787",
});

const email = await sendpool.emails.send(
  {
    from: "Ada <ada@example.com>",
    to: ["one@example.com"],
    subject: "Your receipt",
    html: "<p>Thanks for the order.</p>",
    tags: [{ name: "stream", value: "receipts" }],
    sendpool: { strategy: "cost", fallback: ["ses-main"] },
  },
  { idempotencyKey: "receipt-1001" },
);
```

`@opendevsociety/sendpool` is the package name. It is not published to npm yet. The snippet imports it from a checkout of this repo, as `examples/send.ts` does.

`POST /emails/batch` takes a JSON array of the same objects. Each message is routed on its own. A mixed result is HTTP 207, which is a deliberate difference from Resend. Details, headers, and webhook signing are in [docs/api.md](docs/api.md).

SMTP ingest is not in v1. Point SMTP apps at a provider directly until that listener exists.

## Provider support

| Provider | Send | Webhooks normalised | Notes |
|---|---|---|---|
| Resend | Yes | Yes, Svix signature | The API Sendpool copies |
| Amazon SES | API v2 `SendEmail`, SigV4 | Bounce, complaint, delivery via SNS | Access key, secret, region. Confirms an SNS subscription when the URL is on `amazonaws.com` |
| Postmark | Yes | Bounce, delivery, complaint, open, click, subscription change | Server token. Stream defaults to `outbound` |
| Mailgun | Yes | Failed, delivered, open, click, complaint, unsubscribe | Domain required. `region=eu` uses the EU host. Signing key checked |
| SendGrid | Mail Send v3 | Bounce, dropped, deferred, delivered, open, click, spam, unsubscribe | Signed-event ECDSA is not checked. Use the shared webhook secret |
| Brevo | Transactional API | Hard/soft bounce, delivered, open, click, complaint, unsubscribe | `api-key` header |
| MailerSend | Yes, reads `x-message-id` | `activity.*` events | |
| SMTP2GO | `/v3/email/send` | Best-effort event names | See unverified notes below |
| Mailjet | Send API v3.1 | Bounce, blocked, spam, unsub, open, click | API key and secret key |
| Mailtrap | Transactional `https://send.api.mailtrap.io/api/send` | Best-effort | Set base URL to `https://bulk.api.mailtrap.io` for the bulk stream. Auth is `Authorization: Bearer`, matching Mailtrap's curl example |
| Elastic Email | `POST /v4/emails/transactional` | Best-effort status names | `x-elasticemail-apikey` |
| Plunk | `https://next-api.useplunk.com/v1/send` | Best-effort | Refuses cc/bcc rather than hiding them in `to` |
| Mandrill | `POST /api/1.4/messages/send` | Delivered, deferral, bounce, reject, spam, unsubscribe, open, click | Mailchimp Transactional. One id per recipient. Signature checked when the webhook URL is filled in |
| SparkPost | Transmissions API | Delivery, delay, bounce, spam, unsubscribe, open, click | US or EU region. Webhooks are unsigned, so use basic auth |
| Zoho ZeptoMail | `https://cpaas.zoho.com/v1.1/email` | Bounce, delivered, complaint, open, click | Signature checked. Accounts outside the US data centre can use SMTP |
| SMTP | Any relay with a login, over STARTTLS or TLS | None: SMTP has no events | 100 services by name, or your own host. See [Any SMTP service](#any-smtp-service) |
| Mock | Local, no network | Synthetic events from the recipient | `failMode`: `never`, `always-429`, `always-500`, `timeout` |

Loops is not supported. Its API and its SMTP relay only send templates stored at Loops, not a message you write.

### Any SMTP service

Choose the SMTP provider, then pick your service by name or enter a host. Over the API, `service` is the id from `GET /v1/meta` (the `services` list of the `smtp` entry). `host`, `port` and `security` are optional with a service, and win over its values.

```bash
curl -sS http://localhost:8787/v1/providers \
  -H "Authorization: Bearer $SENDPOOL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kind":"smtp","name":"Fastmail","secrets":{"apiKey":"you@example.com","apiSecret":"an app password"},"config":{"service":"fastmail"}}'
```

For any other server use `"config":{"host":"smtp.example.com","port":"587","security":"starttls"}`. `apiKey` is the username and `apiSecret` the password.

Each host, port and TLS mode below was read on the provider's own page on 23 December 2026, and every entry links that page. Services in the table above are left out, because their own adapter also reports deliveries and bounces.

| Kind | Services |
|---|---|
| Sending | AhaSend, AutoSend, Bird, Emailit, EmailLabs, HubSpot transactional email, Inboxroad, Infobip, JetEmail, Lettermint, Lettr, Maileroo, MailPace, Netcore Email API, SendLayer, SendPost, SendPulse, Sidemail, SMTP.com, SocketLabs, Telnyx Email, Tipimail, turboSMTP, Zoho ZeptoMail |
| Cloud | Alibaba Cloud DirectMail, Azure Communication Services (being retired), Cloudflare Email Service, NHN Cloud Email, Oracle Cloud Email Delivery, Scaleway Transactional Email, Tencent Cloud SES, Yandex Cloud Postbox |
| Regional | Acumbamail, blastengine, DashaMail, EngageLab, EnvíaloSimple Transaccional, Mailercloud, Mailketing, SendCloud (sendcloud.net), SMTPeter |
| Mailbox | Comcast Xfinity, Daum Mail, Disroot, DreamHost, Fastmail, Forward Email, Gandi Mail, Gmail, GMX, Google Workspace, Hetzner webhosting mail, Hostinger Email, Hover, iCloud Mail, ImprovMX, Infomaniak Mail, IONOS Mail, Kolab Now, Loopia, mail.com, Mail.ru, mailbox.org, Mailfence, Mailo, Microsoft 365, Migadu, Namecheap Private Email, OVHcloud MX Plan, Posteo, Proton Mail, Purelymail, QQ Mail, Rackspace Email, Rediffmail Pro, Runbox, Seznam Email, Soverin, STRATO, Tencent Exmail, WEB.DE, Yahoo Mail, Yandex Mail, Zoho Mail, Zone.eu |
| Self-hosted (you enter the host) | Axigen, cPanel hosted mail, docker-mailserver, Haraka, iRedMail, Maddy, Mail-in-a-Box, mailcow, Mailu, Microsoft Exchange Server, Mox, Postal, Poste.io, Stalwart, Zimbra |

Mailbox providers are for one person's mail. Many cap daily sending, and Fastmail, Zoho, iCloud and Microsoft 365 say no to bulk mail. The `note` on an entry has what the provider's page states. Outlook.com is missing because it only accepts OAuth. Microsoft 365 starts turning password logins off by default at the end of January 2027.

What to expect:

- The connection is always encrypted and the certificate always checked. A server without TLS gets no login. For a private CA on Node, set `NODE_EXTRA_CA_CERTS`.
- A 4xx reply, a refused login, or a server that does not answer (10 seconds to connect, 30 seconds of silence after that) moves on to the next provider. A 5xx about the sender, recipient or content stops, except for the account's own sending limit.
- When a server takes some recipients and refuses others, the send counts as sent and does not fail over, so nobody gets it twice. Each refused address becomes a `bounced` event and is not retried. It is suppressed only when the server said the mailbox does not exist.
- If the connection drops after the message went out, the server may have accepted it. Sendpool fails over, as it does after an HTTP timeout, and that can deliver the message twice.
- Later bounces go to the From mailbox, not to Sendpool. Tags are not sent.
- Workers need the `nodejs_compat` flag, which `wrangler.toml` sets. They cannot connect to port 25, and they report a rejected certificate only as an internal error.

### Free-plan ceilings, as of 22 December 2026

These numbers were read from official pages on that date. They go stale. They are **not** applied for you. The dashboard can show them next to a form so you can paste a ceiling if that account really is on the free plan. A paid account needs the ceiling from your invoice, not from this table.

Do not add the column up. Sending one domain across many shared IPs to stretch a free plan can look like snowshoeing, and several of these companies forbid extra accounts opened to raise a cap.

| Provider | Daily | Monthly | Source |
|---|---|---|---|
| Resend | 100 | 3,000 transactional, shared with inbound | [Quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits) |
| Brevo | 300 | No separate monthly cap stated | [Pricing](https://www.brevo.com/pricing/) |
| Mailgun | 100 | 3,000 | [Pricing](https://www.mailgun.com/pricing/) |
| SendGrid | 100, 60-day trial only | Trial only | [Pricing](https://www.twilio.com/en-us/products/email-api/pricing), [retirement note](https://www.twilio.com/en-us/changelog/sendgrid-free-plan) |
| Postmark | Unlimited | 100 | [Pricing](https://postmarkapp.com/pricing) |
| Amazon SES | Sandbox: 200 / rolling 24 hours | No reliable SES-specific monthly free quota | [Production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) |
| MailerSend | 100 | 500 per 30 days | [Limits](https://www.mailersend.com/help/plans-features-and-limits) |
| Mailjet | 200 | 6,000 | [Pricing](https://www.mailjet.com/pricing/) |
| SMTP2GO | 200 | 1,000 | [Rate limiting](https://developers.smtp2go.com/docs/rate-limiting) |
| Elastic Email | 100 | 3,000 | [Pricing](https://elasticemail.com/email-api-pricing) |
| Plunk hosted | No daily cap found | 1,000, shared with inbound | [Billing](https://docs.useplunk.com/billing) |
| Mailtrap Email Sending | 150 | 4,000, shared with inbound | [Plans](https://docs.mailtrap.io/account-and-organization/billing/plans) |

## Routing

Set a default on the Routes page, or set one send with `sendpool.strategy` or `X-Sendpool-Strategy`.

| Strategy | What it does |
|---|---|
| `failover` | Tries providers in priority order. Lower numbers go first. |
| `quota` | Prefers whoever has the most room under the ceiling you set. |
| `cost` | Prefers the lowest cost per thousand you entered. Sendpool does not look up prices. A provider left at `0` is the cheapest. |
| `round-robin` | Rotates which healthy provider starts. The others remain fallbacks. |

`sendpool.provider` plus `sendpool.fallback` tries that list and no one else. Quota, disable, and cooldown still apply, so an exhausted preferred provider falls through.

A provider is skipped when it is disabled, cooling down after a 429, 5xx, timeout, or auth failure, or when this message would cross the daily or monthly ceiling. Counters are UTC and survive restarts. SQLite is the default. `DATABASE_URL=postgres://…` uses Postgres. Cloudflare uses D1.

Permanent errors, such as a rejected sender, stop the chain. The payload is wrong. The next provider would likely reject it too. Authentication errors do fail over, so one bad key does not take the route down, and that provider cools down for five minutes.

## Self-hosting

### Docker

`docker compose up --build` is the whole install. Data is the `sendpool-data` volume. Environment variables are in [`.env.example`](.env.example). Node prints an experimental warning for its built-in SQLite module. That file is the database.

Postgres, if you want it instead of the SQLite file:

```bash
docker compose --profile postgres up -d postgres
DATABASE_URL=postgres://sendpool:sendpool@localhost:5432/sendpool \
  SENDPOOL_API_KEY=replace-me \
  SENDPOOL_SECRET=replace-me-with-a-long-random-string \
  pnpm start
```

Inside Compose, the host name is `postgres` rather than `localhost`. Leave `DATABASE_URL` unset to keep using SQLite. The automated tests run on SQLite.

### Cloudflare Workers

Open Dev Society deploys on Cloudflare. The Hono app in `packages/server` is the Worker entry (`src/worker.ts`). Quota lives in D1.

```bash
pnpm --filter @opendevsociety/sendpool-dashboard build
cd packages/server
npx wrangler d1 create sendpool
```

Put the real `database_id` into `wrangler.toml` (the committed value is a placeholder). Then:

```bash
npx wrangler secret put SENDPOOL_API_KEY
npx wrangler secret put SENDPOOL_SECRET
printf 'SENDPOOL_SEED_MOCK=true\n' >> .dev.vars   # local only
npx wrangler deploy
```

`wrangler.toml` serves the built dashboard as Worker assets and runs the Worker first so `/emails` and `/v1` stay on the API. Copy `packages/server/.dev.vars.example` to `.dev.vars` for `wrangler dev`. Secrets do not belong in `wrangler.toml`.

Nothing in this repository deploys or publishes on its own.

## Deliverability

Each provider has its own IPs and reputation. Splitting one domain across several of them means several DKIM selectors, a careful SPF record (the 10-lookup limit is real), and a warmup on every new path. A password-reset stream and a newsletter stream should not share a route. You can express that with a route tag, for example `receipts` versus `login`.

Spreading volume only to hide it can look like snowshoeing to mailbox providers. Sendpool will not pick a provider for you in order to disguise traffic.

Free-plan newsletter rules differ. Some plans allow campaigns, some want a separate stream, and almost all require consent and a working unsubscribe. Check the provider before you route marketing through a transactional key.

## Provider terms

Connect accounts you already have. Sendpool does not create provider accounts, and it will not tell you to open a second free account to raise a cap.

These restrictions were on the providers' own pages on 22 December 2026:

- **[Resend](https://resend.com/legal/acceptable-use)** forbids creating or using multiple accounts to circumvent quotas.
- **[Mailgun](https://www.mailgun.com/legal/aup/)** and **[Mailjet](https://www.mailjet.com/legal/sending-policy/)** (Sinch) allow one free account per company, per email platform, without written consent.
- **[MailerSend](https://www.mailersend.com/legal/terms-of-use)** forbids creating multiple accounts unless it allows it.
- **[Elastic Email](https://elasticemail.com/resources/usage-policies/acceptable-use-policy)** allows only one account to receive free credits.
- **[SMTP2GO](https://www.smtp2go.com/terms/)** says a business must not create more than 10 free-plan accounts.
- **[Twilio](https://www.twilio.com/en-us/legal/aup)** forbids bypassing service limits. **SendGrid** no longer has a permanent free plan. The current offer is a 60-day trial.

Official API use with the customer's own key is how these APIs are meant to be used. Re-read the current terms before you rely on this paragraph.

## What was checked

Adapter tests mock HTTP. They lock the URL, the auth header, and a sample webhook payload. The AWS SigV4 signing key matches the published example (`20120215`, `us-east-1`, service `iam`). No adapter was called against a live provider account from this repository.

The SMTP adapter runs against a pretend relay in `packages/providers/src/fake-smtp.ts`, on Node in the tests and by hand in `wrangler dev`. No SMTP service in the list was contacted. To repeat the Workers check, start the relay, then start `wrangler dev` with the certificate it prints and connect to `127.0.0.1`, port 2587 (STARTTLS) or 2465 (TLS), with the password `good`:

```bash
node packages/providers/src/fake-smtp.ts /tmp
cd packages/server && NODE_EXTRA_CA_CERTS=/tmp/ca.pem npx wrangler dev
```

To check your own accounts, connect them in the dashboard, then send one real message with an attachment through each. It uses your quota:

```bash
SENDPOOL_API_KEY=replace-me LIVE_FROM="You <you@your-domain.com>" LIVE_TO=you@example.com \
  node examples/live-check.ts
```

Treat these as unverified until you send a real message and compare it with the current docs:

- SES attachment `RawContent` is the base64 string documented for JSON blobs. Not confirmed with a live call.
- SendGrid event signatures (ECDSA) are not verified. A shared secret is.
- SMTP2GO, Mailtrap, Elastic Email, and Plunk webhook shapes are parsed from documented event names, not from a captured production payload. Look for `NOTE(unverified):` in `packages/providers`.
- Plunk attachment object keys follow the docs' description of base64 content. The exact key names were not copied from a full schema sample.
- Mandrill's `Reply-To` header, SparkPost's `CC` header and bounce classes, and the name of ZeptoMail's delivered event were not on the pages that were read.
- Mailtrap's docs also mention an `Api-Token` header. This adapter sends `Authorization: Bearer`, which is what Mailtrap's curl example uses.

Prices and caps move. The table above is a snapshot.

## Roadmap

Not in v1, and not implied by the mock:

- Hosted multi-tenant control plane. Self-hosting stays free. A hosted version would still use your keys.
- SMTP ingest.
- Inbound email.
- Go and Python SDKs.
- Domain helpers for SPF, DKIM, and DMARC across providers.
- A transport plugin for tools such as Novu or Listmonk.

## Project layout

| Package | What it is |
|---|---|
| `packages/core` | Route planning, failover, address parsing |
| `packages/providers` | One narrow `ProviderAdapter` per company, raw `fetch`, plus SMTP through nodemailer |
| `packages/server` | Hono API, SQLite, Postgres, D1, dashboard files |
| `packages/sdk` | `@opendevsociety/sendpool` client |
| `packages/dashboard` | React console |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The code of conduct is [Contributor Covenant 2.1](CODE_OF_CONDUCT.md). Security reports go through [SECURITY.md](SECURITY.md), not public issues.

Open Dev Society: [opendevsociety.org](https://opendevsociety.org) · [github.com/Open-Dev-Society](https://github.com/Open-Dev-Society)

## License

[Apache-2.0](LICENSE)
