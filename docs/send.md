# Send from your code

Any language that can make an HTTP request can send through Sendpool. The fields are the same as in Resend's API.

## With curl

```bash
curl http://localhost:8787/emails \
  -H "Authorization: Bearer YOUR_SENDPOOL_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: receipt-1001" \
  -d '{
    "from": "Ada <hello@example.com>",
    "to": "you@example.com",
    "subject": "Your receipt",
    "html": "<p>Thanks for your order.</p>"
  }'
```

`text`, `cc`, `bcc`, `reply_to`, `headers`, `tags` and `attachments` work too. All fields are in the [HTTP API](api.md#send).

Call it from your server only. In a web page or an app, anyone can read your key.

## With TypeScript

The package isn't on npm yet. Build it from your copy of Sendpool and install that file. This assumes your app is in the folder next to it:

```bash
cd sendpool/packages/sdk
pnpm install
pnpm pack
cd ../../../your-app
npm install ../sendpool/packages/sdk/opendevsociety-sendpool-0.1.0.tgz
```

Then:

```ts
import { Sendpool, SendpoolError } from "@opendevsociety/sendpool";

const sendpool = new Sendpool(process.env.SENDPOOL_API_KEY!, {
  baseUrl: "http://localhost:8787",
});

try {
  const email = await sendpool.emails.send(
    {
      from: "Ada <hello@example.com>",
      to: "you@example.com",
      subject: "Your receipt",
      html: "<p>Thanks for your order.</p>",
    },
    { idempotencyKey: "receipt-1001" },
  );
  console.log(email.id, email.provider);
} catch (error) {
  if (!(error instanceof SendpoolError)) throw error;
  console.error(error.statusCode, error.message);
}
```

## If you use Resend's package

Keep your code. Set these where your app runs, and put your Sendpool key where the Resend key was:

```bash
RESEND_BASE_URL=http://localhost:8787
RESEND_API_KEY=YOUR_SENDPOOL_API_KEY
```

Sending works. Scheduled email, `react` and Resend's other features don't: render React Email to HTML first.

## Don't send twice

Give each email its own `Idempotency-Key`, such as the order number. If your app repeats the request, Sendpool answers with the first result and sends nothing. If the first try failed, the same key tries again.

This covers your own retries. It doesn't cover [a service that answers too late](routing.md#an-email-can-arrive-twice).

## Choose the service yourself

Add `sendpool` to one email to override your settings:

```json
{
  "from": "Ada <hello@example.com>",
  "to": "you@example.com",
  "subject": "Your receipt",
  "text": "Thanks for your order.",
  "sendpool": { "provider": "resend", "fallback": ["brevo"] }
}
```

Sendpool tries these services and no others. Without `fallback`, it tries only the first. A service's page shows its **Service ID** under **Details**.

To change only how it picks, use `"sendpool": { "strategy": "cost" }`. The names are `cost`, `failover` (**In order**), `quota` (**Most room left**) and `round-robin` (**Take turns**).

## Many at once

`POST /emails/batch` takes up to 100 different emails. Some can fail while others are sent, so check every item in the answer. See [Batch](api.md#batch).

## Apps that only send over SMTP

Sendpool doesn't accept email over SMTP. It can send through SMTP services, but an app that only has SMTP settings, such as WordPress without a plugin, has to connect to a service directly.
