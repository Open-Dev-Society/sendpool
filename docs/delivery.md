# Delivery and suppressions

When a service accepts an email, it hasn't arrived yet. Delivery tracking lets the service tell Sendpool what happened next.

## Turn on delivery tracking

The service has to reach your Sendpool, so it needs a public https address. Set it as [`SENDPOOL_PUBLIC_URL`](hosting.md#settings) and restart.

1. Open the service.
2. Under **Details**, press **Turn on delivery tracking**.

You can also do it right after a test email. The key needs access to the service's webhooks. [Services](services.md) says where this works, and for the others you can [set it up by hand](#set-it-up-by-hand).

## Set it up by hand

1. Open the service in Sendpool and copy its **Webhook URL** under **Details**.
2. Add that URL as a webhook on the service's own site, for delivered, bounced and spam events.
3. If the service shows a signing key for the webhook, copy it. If it lets you add a header or a password, make up a long one.
4. In Sendpool, open **Settings**, then **More settings**, and paste it in **Webhook secret**.

A secret you made up can be sent as the header `X-Sendpool-Webhook-Secret`, as `Authorization: Bearer`, or as the password in the URL's login. Without a secret, anyone who knows the URL can report false bounces, so always set one. The HTTP API page lists [which secret each service uses](api.md#webhooks-in).

For Amazon SES, send the events to an SNS topic and subscribe the URL to it. Sendpool confirms the subscription.

## Services over SMTP

SMTP only says whether the server took the email. If it refuses an address at that moment, Sendpool shows it as bounced. Later bounces go to the inbox of your From address, so read it. Sendpool shows these emails as **No delivery report**.

## What each status means

| Status | Meaning |
|---|---|
| **Accepted** | The service took the email. |
| **No delivery report** | Accepted, and nothing heard since. |
| **Delivered** | The recipient's mail server took it. It can still be in spam. |
| **Delayed** | The service is still trying. |
| **Bounced** | It couldn't be delivered. |
| **Marked as spam** | The recipient reported it. |
| **Unsubscribed** | The recipient used the service's unsubscribe link. |
| **Opened**, **Clicked** | Only if you turned this on at the service. |
| **Not sent** | No service took it. |

On **Sends**, **Problems** shows the emails that were delayed, bounced, marked as spam or not sent. **Rescued** shows the ones another service took after the first one failed.

## Suppressions

Sendpool stops sending to an address when it bounces for good, when the person marks an email as spam, or when they unsubscribe. This counts for all your services at once, so a second service doesn't repeat the mistake.

If one recipient of an email is blocked, the whole email is refused and nobody gets it. Send it again without that address.

On **Suppressions** you can press **Block address** to add one, or **Unblock** to allow it again. Unblock only when you know the reason is gone. The service may keep its own list too, and there you have to remove the address as well.

Temporary bounces and delays don't block anyone.

## Send events to your app

Add your app's URL on **Webhooks**. Sendpool sends every event there, in one format for all services. Copy the signing secret when it's shown, because you can't see it again.

This Node.js server checks the signature:

```js
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const secret = process.env.SENDPOOL_WEBHOOK_SECRET;

createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const [, time, signature] =
    /^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.headers["x-sendpool-signature"]) ?? [];
  const expected = createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
  if (!signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    res.writeHead(401).end();
    return;
  }
  const event = JSON.parse(body);
  console.log(event.type, event.data.to, event.data.reason);
  res.writeHead(204).end();
}).listen(3000);
```

Each event is sent once, and your server has 5 seconds to answer. A missed event isn't sent again, but you can read it with [`GET /emails/:id`](api.md#send). The format is in the [HTTP API](api.md#webhooks-out).
