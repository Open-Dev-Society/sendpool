# Security policy

Sendpool stores other companies' API keys. Treat a bug here the way you would treat a bug in a password manager.

## Reporting

Please do not open a public issue for a vulnerability.

Use [GitHub private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) on this repository. If you need another channel, the Open Dev Society GitHub organisation publishes `opendevsociety@gmail.com`.

Include what you ran, the version, and whether the bug leaks a provider key, double-sends, or skips a suppression.

## What v1 does

- Provider keys are encrypted at rest with AES-256-GCM. The key is SHA-256 of `SENDPOOL_SECRET`. That secret is the whole secret; use at least 32 random bytes.
- The API and the dashboard require `Authorization: Bearer <SENDPOOL_API_KEY>`.
- Message bodies are not written to the database. Sends store addresses, the subject, the provider, and the attempt log.
- Outbound webhooks are signed `t=<unix>,v1=<hex hmac-sha256 of "${t}.${body}">` with the endpoint secret.
- Inbound Resend webhooks can be checked with Svix. Inbound Mailgun webhooks can be checked with the signing key. Other providers use a shared secret you set on the provider (`X-Sendpool-Webhook-Secret`, `Authorization: Bearer`, or HTTP basic auth). If you leave the webhook secret empty, Sendpool accepts the POST. Set a secret.

## What v1 does not do

There is no rate limit on the Sendpool API itself. The bearer token is the gate. Do not expose the port with the development key from Docker Compose.

A provider timeout can still have been accepted upstream. Sendpool fails over anyway, because a dead provider should not block mail, and records the attempts. The idempotency key stops a client retry from sending again. It cannot unwind a timeout that already left the process.
