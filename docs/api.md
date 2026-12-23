# HTTP API

Base URL is the host you run, for example `http://localhost:8787`.

Authenticated routes take `Authorization: Bearer <SENDPOOL_API_KEY>`. `GET /health` and `POST /hooks/providers/:id` do not.

Send a request id with `X-Request-Id` if you have one. Otherwise Sendpool generates one and returns it on the response.

## Send

`POST /emails` accepts the Resend send shape.

```json
{
  "from": "Ada <ada@example.com>",
  "to": ["one@example.com"],
  "cc": ["two@example.com"],
  "bcc": [],
  "reply_to": "reply@example.com",
  "subject": "Hello",
  "html": "<p>Hello</p>",
  "text": "Hello",
  "headers": { "X-Entity": "42" },
  "tags": [{ "name": "stream", "value": "receipts" }],
  "attachments": [{ "filename": "note.txt", "content": "<base64>" }],
  "sendpool": {
    "strategy": "failover",
    "provider": "postmark-main",
    "fallback": ["ses-main"]
  }
}
```

`sendpool` is stripped before a provider sees the message. The same three fields can be sent as headers: `X-Sendpool-Strategy`, `X-Sendpool-Provider`, `X-Sendpool-Fallback` (comma-separated). A header fills a field the body left empty. The body wins when both set a strategy, a provider, or a fallback list.

`react` is rejected. Render React Email in your app and send `html`. `scheduled_at` is rejected. Sendpool sends immediately.

`Idempotency-Key` stores the outcome. A repeat of a successful key returns the original id and does not call a provider again. That holds even if a recipient has been suppressed since. A key that is still in flight returns 409. A failed key can be retried.

A success looks like:

```json
{
  "id": "em_…",
  "provider": "mock-backup",
  "provider_message_id": "mock_…",
  "attempts": [
    { "provider": "mock-primary", "status": "failed", "retryable": true, "error": "mock provider is rate limited" },
    { "provider": "mock-backup", "status": "sent", "retryable": false, "error": null }
  ]
}
```

`GET /emails/:id` adds `events` and `cost`. `cost` is what this email cost in US dollars, fixed when a provider accepted it: `0` is free, `null` is unknown or not sent. See [Cost](#cost). `GET /emails?limit=25` lists recent sends. Both add `last_event`, the most telling thing that has happened to the email since: `complained`, `bounced`, `unsubscribed`, `clicked`, `opened`, `delivered`, `deferred`, or `null` when nothing has been reported. `status` stays `sent` for an email that bounced later. Bodies are not stored.

## Batch

`POST /emails/batch` takes a JSON array, at most 100 messages, each with the same shape as `POST /emails`. Each message is routed on its own, so one provider failure does not fail the rest.

When every message is accepted the status is 200 and the body is `{ "data": [ { "id": "…" } ] }`. When at least one message fails the status is **207** and failed items are `{ "error": { "statusCode", "name", "message" } }`. That differs from Resend, which does not return a mixed batch. An `Idempotency-Key` on the batch becomes one key per index: `<key>:0`, `<key>:1`.

## Routing

| Strategy | Order |
|---|---|
| `failover` | Ascending `priority`. Lower numbers first. |
| `quota` | Most remaining room under your ceiling. A null ceiling counts as unlimited. |
| `cost` | Lowest price for this message first. Unknown prices go last. See [Cost](#cost). |
| `round-robin` | Rotates the start through the failover order. The rest of the list is the fallback. |

Providers that are disabled, cooling down, or short of daily or monthly ceiling for this recipient count are skipped. An explicit `provider` plus `fallback` tries only that list.

Failover continues after HTTP 429, 408, 402, 5xx, a timeout, a quota error, or an authentication error (so one bad key does not block the route). It stops on a permanent 4xx such as a rejected sender. A timeout may already have been accepted by that provider. See `SECURITY.md`.

Quota windows are UTC calendar days and UTC calendar months. Each recipient in To, Cc, and Bcc counts as one. Quota is held before the provider is called and given back if the attempt fails, so simultaneous sends cannot pass a ceiling together.

### Cost

You enter two numbers per provider. Sendpool does not fetch prices.

- `includedMonthly`: emails per UTC month your plan or free tier already covers. A whole number, or `null` for none.
- `costPerThousand`: US dollars per 1,000 emails after that. `0` means free. `null`, the default for a new provider, means unknown.

A message costs nothing while this month's count plus its recipients fit inside `includedMonthly`. After that each email costs `costPerThousand / 1000`. A message that crosses the edge pays only for the part that is over. If that part has no `costPerThousand`, the price is unknown.

`cost` tries the lowest price first. Between providers that are free for this message, the one that has used the smallest share of its `dailyLimit` goes first, because that allowance resets tonight. A provider without a `dailyLimit` goes after those. Remaining ties use priority. `dailyLimit` and `monthlyLimit` stay hard ceilings: `includedMonthly` never stops a send.

Providers saved before `includedMonthly` existed keep their `costPerThousand`, including a `0` that was only the old default. Send `null` if you do not know the price.

The price of a send is stored when the provider accepts it, so editing a price later does not change past sends. `GET /v1/savings?days=30` adds them up, for up to 200 days with today included:

```json
{
  "currency": "USD",
  "emails": 1200,
  "freeEmails": 1000,
  "unpricedEmails": 50,
  "spent": 0.015,
  "baseline": 0.15,
  "baselineProvider": "postmark-main",
  "saved": 0.135
}
```

- `emails` counts recipients of accepted sends. `freeEmails` cost nothing. `unpricedEmails` had no known price, or were sent before prices were recorded. They are left out of the money.
- `baseline` is what the priced emails would have cost at today's price through the provider with the lowest `priority` number, with its `includedMonthly` used once per month. It is `null` when that provider has no `costPerThousand`, and so is `saved`.
- `saved` is `baseline` minus `spent`. It is negative when routing cost more.

## Checking a key

`POST /v1/providers/check` takes the same body as `POST /v1/providers` (`name` can be left out) and saves nothing. It makes one read-only call to the service, or for SMTP logs in and quits. No email is sent. A body of just `{ "id": "resend" }` checks a saved provider with its stored key.

```json
{ "status": "ok", "domains": ["example.com"], "plan": { "free": true, "daily": 100 } }
```

- `ok`: the service accepted the key. `domains` holds the domains or sender addresses it says are verified, and is empty when it doesn't say.
- `plan`: what the service itself says about the account, left out when it says nothing. `free` is true or false, and `monthly` and `daily` are the account's sending limits. Each one is only there if the service states it.
- `unknown`: Sendpool couldn't tell. The service has no read-only call, the key may send but not read (normal for sending-only keys), or the service didn't answer. ZeptoMail is always `unknown`. Mailgun and SparkPost answer `ok` or `unknown` but never 422, because they give a wrong key and a limited key the same answer.
- HTTP 422 with a message such as `Resend says this API key is wrong.`: the service refused the key. Invalid settings also answer 422, as they do on save.

## Setting up a service

Sendpool can do the two steps that otherwise need the service's own site: verifying where you send from, and registering the webhook. These calls act on your account there, so they only run when you call them. They never delete or edit anything. Whatever a service can't do through its API answers 200 with `{ "supported": false }`.

| Method | Path | Body | Answer |
| --- | --- | --- | --- |
| GET | `/v1/providers/:id/domains` | | `{ "supported": true, "senders": false, "addresses": [], "data": [domain] }` |
| POST | `/v1/providers/:id/domains` | `{ "name": "example.com" }` | `{ "supported": true, "domain": domain }` |
| POST | `/v1/providers/:id/domains/:name/verify` | | `{ "supported": true, "domain": domain }` |
| POST | `/v1/providers/:id/senders` | `{ "email": "you@example.com" }` | `{ "supported": true, "sender": sender }` |
| POST | `/v1/providers/:id/senders/:email/confirm` | `{ "code": "123456" }` | `{ "supported": true, "sender": sender }` |
| POST | `/v1/providers/:id/webhook` | | `{ "supported": true, "url": "https://…", "existing": false }` |

A domain:

```json
{
  "name": "example.com",
  "verified": false,
  "records": [
    { "type": "MX", "name": "send.example.com", "value": "feedback-smtp.us-east-1.amazonses.com", "priority": 10, "ok": false },
    { "type": "TXT", "name": "resend._domainkey.example.com", "value": "p=MIGf…", "ok": true }
  ]
}
```

- Record names are always the full name, domain included, without a dot at the end. If your DNS editor adds the domain by itself, paste only the part before it.
- `ok` is whether the service has found that record. It is left out when the service doesn't say.
- The list can leave out the records of domains that are verified. Adding a domain that is there already changes nothing and returns it with its records.
- A domain can only have one TXT record that starts with `v=spf1`. If there is one at that name already, add the `include:` part to it instead of making a second.
- An MX record at the domain itself is left out, because it only receives mail and would cut off the mailboxes already there.
- `note`, when present, says what else the service is waiting for.
- Some services check DNS in the background, so read the domains again a little later if the first answer isn't verified yet.

`addresses` holds single addresses the service has confirmed already, or `null` when it wouldn't say. `senders` in the list says whether the service can verify one address by email instead, with no DNS. A sender is `{ "email", "verified", "confirm" }`. `confirm` is `code` when the service emails a code to send to `/confirm`, or `link` when the person has to open a link in that email. For a link, post the address again to read `verified`.

The webhook needs `SENDPOOL_PUBLIC_URL` to be an https address, or it answers 422. It is registered for the events Sendpool understands, and its secret is saved with the service and never returned. If the URL is registered there already, `existing` is true and nothing is created. `problem`, when present, says what is left to do by hand.

What each service allows:

| Service | Domains | One address by email | Webhook | What the key needs |
| --- | --- | --- | --- | --- |
| Resend | Yes | No | Yes | Full access |
| Brevo | Yes | Code | Yes | Any API key |
| SendGrid | Yes | Link | Yes | Full access |
| Mailgun | Yes | No | Yes, for the domain this service sends from | An account API key, not a sending key |
| Postmark | No, needs the account token | No, needs the account token | Yes | Server token |
| MailerSend | Yes | No | Yes, when the account has one domain | Full access |
| Mailtrap | Yes, but it checks DNS by itself | No | Yes | Admin access |
| SMTP2GO | Yes | No | Yes | Sender domain and webhook endpoints allowed |
| Mailjet | Yes | Link | Yes, for events that don't go elsewhere already | API key and secret key |
| Elastic Email | Yes | No | Yes | Full access |
| Mandrill | Yes | No | Yes, without "delivered" events | Calls to senders and webhooks allowed |
| SparkPost | Yes | Link, for the whole domain | Yes | Sending domains and webhooks allowed |
| Amazon SES | Yes, but it checks DNS by itself | Link | No, needs Amazon SNS | `ses:ListEmailIdentities`, `ses:GetEmailIdentity`, `ses:CreateEmailIdentity` |
| Plunk, ZeptoMail, SMTP | No | No | No | |

Errors have a sentence you can show as it is. `name` is `wrong_key`, `no_permission` (such as a sending-only key), `refused`, or `validation_error` with HTTP 422, `not_found` with 404, and `unavailable` with 503.

## Webhooks in

`POST /v1/providers/:id/webhook` registers this for you where the [service allows it](#setting-up-a-service). To do it by hand, point the service at `POST /hooks/providers/<provider id>`.

Set the provider webhook secret to what the service signs with: Resend's `whsec_…` secret, SendGrid's verification key, Mailgun's HTTP webhook signing key, the signing secret of MailerSend, Mailtrap or a signed Elastic Email webhook, Mandrill's webhook key, ZeptoMail's authentication key. Everyone else: a shared secret, sent as `X-Sendpool-Webhook-Secret`, `Authorization: Bearer <secret>`, or HTTP basic auth (the password is the secret). Postmark can use the basic-auth fields in its webhook settings.

Events are normalised to `email.delivered`, `email.bounced`, `email.complained`, `email.opened`, `email.clicked`, `email.deferred`, `email.unsubscribed`. Hard bounces, complaints, and unsubscribes join the suppression list. Soft bounces and deferrals do not. Sendpool also emits `email.accepted` when a provider accepts a send. That is not a delivery.

## Webhooks out

`POST /v1/webhooks` with `{ "url": "https://example.com/hooks/sendpool" }` returns the signing secret once.

Each event is a JSON POST:

```json
{
  "id": "evt_…",
  "type": "email.bounced",
  "created_at": "2026-11-16T12:00:00.000Z",
  "data": {
    "email_id": "em_…",
    "provider": "postmark-main",
    "provider_message_id": "…",
    "to": "person@example.com",
    "reason": "unknown user"
  }
}
```

Header `X-Sendpool-Signature` is `t=<unix>,v1=<hex>`. The hex is HMAC-SHA256 of `${t}.${rawBody}` using the endpoint secret.

## Everything else

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | `{ "ok": true, "version": "0.1.0" }` |
| GET | `/v1/meta` | Strategies and the provider catalog, including form fields |
| GET | `/v1/overview` | Providers with quota, recent sends, routes, webhook endpoints |
| GET | `/v1/stats?days=30` | `data`: sent, failed, delivered, and bounced per provider per UTC day, where every try counts. `days`: whole emails per day, each counted once, with the ones another provider `rescued`. Up to 200 days. Empty days are left out |
| GET | `/v1/savings?days=30` | What sends cost against using only your first provider. See [Cost](#cost) |
| GET, POST | `/v1/providers` | List or connect. Secrets are write-only. Takes `includedMonthly` and `costPerThousand`. |
| POST | `/v1/providers/check` | Test a key before saving it. See [Checking a key](#checking-a-key). |
| GET, POST | `/v1/providers/:id/domains` and more | See [Setting up a service](#setting-up-a-service). |
| PATCH, DELETE | `/v1/providers/:id` | Update or remove. An empty secret field keeps the saved value. |
| GET, POST | `/v1/routes` | List or create |
| PATCH, DELETE | `/v1/routes/:id` | Update or delete |
| GET, POST | `/v1/suppressions` | List or add `{ "email", "reason" }` |
| DELETE | `/v1/suppressions/:email` | Remove |
| GET, POST | `/v1/webhooks` | List (secret masked) or create |
| DELETE | `/v1/webhooks/:id` | Remove |

Errors use `{ "statusCode", "name", "message" }`, the same shape Resend uses, plus `attempts` or `skipped` when routing ran.
