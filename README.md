# Sendpool

Connect the email services you already use and send through all of them with one API. When one is down or full, the next one takes the email.

Sendpool is an open-source, self-hostable email router from [Open Dev Society](https://opendevsociety.org). You bring the API keys you already have for Resend, Amazon SES, Postmark, Mailgun, SendGrid, Brevo, MailerSend, SMTP2GO, Mailjet, Mailtrap, Elastic Email, Plunk, Mandrill, SparkPost, or ZeptoMail, or the SMTP login of any other service. Sendpool gives you one send API, uses up free emails first, moves on when a service is down or full, and turns bounces into one stream.

It is a router, not a pile of free accounts. One account per service, with your own keys. See [Service terms](#service-terms).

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

You need Docker. No email account is needed to try it: a new Sendpool has two test services, one that always fails and one that accepts.

```bash
docker compose up --build
```

Open <http://localhost:8787> and sign in with `sp_dev_change_me`. Then send an email and watch the second service take over:

```bash
curl http://localhost:8787/emails \
  -H "Authorization: Bearer sp_dev_change_me" \
  -H "Content-Type: application/json" \
  -d '{"from":"Ada <hello@example.com>","to":"you@example.com","subject":"Hello","text":"Sent through Sendpool."}'
```

The key is public, so set your own before anyone else can reach the port. [Start here](docs/start.md) does that, connects real services, and also covers running it without Docker.

## Docs

The same pages are in the dashboard under **Docs**, also offline and before you sign in.

| Page | What it answers |
|---|---|
| [Start here](docs/start.md) | How do I run it and send the first email? |
| [Connect a service](docs/connect.md) | How do I add a service with a key or an SMTP login? |
| [Verify your address or domain](docs/verify.md) | Do I need DNS records, and where do they go? |
| [How Sendpool picks a service](docs/routing.md) | Who gets the next email, and what happens when one fails? |
| [Delivery and suppressions](docs/delivery.md) | Did it arrive, and who is blocked? |
| [Send from your code](docs/send.md) | How do I use curl, TypeScript or Resend's package? |
| [Self-hosting](docs/hosting.md) | How do I run it on Docker, Node.js or Cloudflare, back it up and update it? |
| [When something goes wrong](docs/trouble.md) | What does this message mean? |
| [Services](docs/services.md) | Where is the key, and what is free? |
| [HTTP API](docs/api.md) | What are all the calls and fields? |

## Supported services

These report deliveries and bounces back to Sendpool. [Services](docs/services.md) says how to get each key, and lists about 100 more that work over SMTP, from Fastmail to your own mail server.

| Service | Sends with | Events understood | Notes |
|---|---|---|---|
| Resend | Email API | Bounce, delivered, complaint, open, click, deferred. Svix signature | The API Sendpool copies |
| Amazon SES | API v2 `SendEmail`, SigV4 | Bounce, complaint, delivery, delivery delay, reject, open, click via SNS | Access key, secret, region. Confirms an SNS subscription when the URL is on `sns.<region>.amazonaws.com` |
| Postmark | Yes | Bounce, delivery, complaint, open, click, subscription change | Server token. Stream defaults to `outbound` |
| Mailgun | Yes | Failed, delivered, open, click, complaint, unsubscribe | Domain required. `region=eu` uses the EU host. Signing key checked |
| SendGrid | Mail Send v3 | Bounce, dropped, deferred, delivered, open, click, spam, unsubscribe | Signature checked with the verification key |
| Brevo | Transactional API | Hard/soft bounce, delivered, open, click, complaint, unsubscribe | `api-key` header |
| MailerSend | Yes, reads `x-message-id` | Bounce, deferred, suppressed, delivered, open, click, complaint, unsubscribe | Signature checked |
| SMTP2GO | `/v3/email/send` | Bounce, reject, delivered, open, click, spam, unsubscribe | Webhooks are unsigned, so use basic auth |
| Mailjet | Send API v3.1 | Bounce, blocked, spam, unsubscribe, delivered, open, click | API key and secret key |
| Mailtrap | Transactional `https://send.api.mailtrap.io/api/send` | Bounce, soft bounce, reject, suspension, delivered, open, click, spam, unsubscribe | Signature checked. Set base URL to `https://bulk.api.mailtrap.io` for the bulk stream. |
| Elastic Email | `POST /v4/emails/transactional` | Error, sent, open, click, abuse report, unsubscribe | Signature or URL token checked |
| Plunk | `https://next-api.useplunk.com/v1/send` | Bounce, delivered, open, click, complaint, unsubscribe | Refuses cc and bcc. Webhooks are workflow steps: leave the body empty and add an `Authorization: Bearer` header |
| Mandrill | `POST /api/1.4/messages/send` | Delivered, deferral, bounce, reject, spam, unsubscribe, open, click | Mailchimp Transactional. One id per recipient. Signature checked when the webhook URL is filled in |
| SparkPost | Transmissions API | Delivery, delay, bounce, spam, unsubscribe, open, click | US or EU region. Webhooks are unsigned, so use basic auth |
| Zoho ZeptoMail | `https://cpaas.zoho.com/v1.1/email` | Bounce, delivered, complaint, open, click | Signature checked. Accounts outside the US data centre can use SMTP |
| SMTP | Any relay with a login, over STARTTLS or TLS | None: SMTP has no events | About 100 services by name, or your own host |
| Mock | Local, no network | Synthetic events from the recipient | `failMode`: `never`, `always-429`, `always-500`, `timeout` |

## Service terms

Connect accounts you already have. Sendpool doesn't open accounts, and several services forbid opening a second one to get more free emails. [Services](docs/services.md) has the rule of each one that states it, with the date it was read. Read the current terms before you rely on it.

Splitting one domain over many services only to hide volume can look like spam to mailbox providers. Sendpool doesn't do that for you.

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
- Webhook parsers follow each service's current docs and are tested with the payloads printed there, not with captured production ones. SMTP2GO, Mandrill and ZeptoMail print none. Look for `NOTE(unverified):` in `packages/providers`.
- Plunk attachment object keys follow the docs' description of base64 content. The exact key names were not copied from a full schema sample.
- Mandrill's `Reply-To` header, SparkPost's `CC` header, and the name of ZeptoMail's delivered event were not on the pages that were read.
- Mailtrap's docs also mention an `Api-Token` header. This adapter sends `Authorization: Bearer`, which is what Mailtrap's curl example uses.

## Roadmap

Not in v1, and not implied by the mock:

- Hosted multi-tenant control plane. Self-hosting stays free. A hosted version would still use your keys.
- SMTP ingest.
- Inbound email.
- Go and Python SDKs.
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

The dashboard's icons are from [Solar](https://www.figma.com/community/file/1166831539721848736) by 480 Design, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The stroke of the line icons was changed. Its fonts are Inter, Hedvig Letters Serif and JetBrains Mono, under the [SIL Open Font License](packages/dashboard/src/fonts).
