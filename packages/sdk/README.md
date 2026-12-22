# @opendevsociety/sendpool

TypeScript client for a self-hosted [Sendpool](https://github.com/Open-Dev-Society/sendpool) router. You run the router; this package calls its HTTP API. ESM only.

## Install

```sh
npm install @opendevsociety/sendpool
```

## Send

```ts
import { Sendpool } from "@opendevsociety/sendpool";

const sendpool = new Sendpool(process.env.SENDPOOL_API_KEY!, {
  baseUrl: "http://localhost:8787", // the default
});

const email = await sendpool.emails.send({
  from: "Ada <ada@example.com>",
  to: "one@example.com",
  subject: "Your receipt",
  html: "<p>Thanks for the order.</p>",
});

console.log(email.id, email.provider);
```

The fields follow Resend's `POST /emails`, plus an optional `sendpool: { strategy, provider, fallback }` for routing. `react` and `scheduled_at` are rejected. See the [HTTP API](https://github.com/Open-Dev-Society/sendpool/blob/main/docs/api.md).

`emails.get(id)` returns one send with its events. `emails.list(limit)` returns recent sends (default 25).

## Batch

Up to 100 messages, each routed on its own. **`sendBatch` resolves even when some messages fail**, so check every item:

```ts
const { data } = await sendpool.emails.sendBatch([first, second]);

data.forEach((item, index) => {
  if ("error" in item && item.error) console.error(index, item.error.message);
});
```

The call itself throws when the request is rejected as a whole, for example when one message is invalid.

## Idempotency

```ts
await sendpool.emails.send(message, { idempotencyKey: "receipt-1001" });
```

- Repeating a key that already succeeded returns the original send and calls no provider.
- A key that is still in flight fails with status 409.
- A failed key can be retried.
- On `sendBatch`, the key becomes `<key>:0`, `<key>:1` and so on by position, so retry with the same messages in the same order.

The client does not retry on its own.

## Errors

A non-2xx response throws `SendpoolError`:

```ts
import { SendpoolError } from "@opendevsociety/sendpool";

try {
  await sendpool.emails.send(message);
} catch (error) {
  if (!(error instanceof SendpoolError)) throw error;
  error.statusCode; // 422
  error.errorName; // "suppressed_recipient"
  error.message;
  error.body.attempts; // per-provider attempts, when routing ran
}
```

Network failures, and responses that are not JSON (such as a proxy's HTML error page), throw the underlying error instead of `SendpoolError`. A provider that timed out may still have accepted the message.

## License

Apache-2.0
