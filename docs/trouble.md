# When something goes wrong

Find the message you see. "…" stands for the part that changes, such as the name of a service.

## Starting and signing in

### Set SENDPOOL_API_KEY (at least 8 characters).

Sendpool stopped because the key is missing or too short. Set it in `.env` in the main folder of Sendpool and start again. The message about `SENDPOOL_SECRET` means the same for that setting, with at least 16 characters.

### That API key was rejected.

Sign in with the value of `SENDPOOL_API_KEY`, not with a key from an email service. After you change it in `.env`, restart Sendpool.

### Sendpool isn't answering

Check that Sendpool is still running and look at what it printed last. If the address itself changed, open the new one.

### Could not decrypt provider secrets.

`SENDPOOL_SECRET` isn't the one your services were saved with. Put the old value back. If it's gone, open each service, then **Settings**, and enter its key again.

## Connecting a service

### … says this API key is wrong.

- Copy the key again, without spaces. Many services show it in full only once, so you may have to make a new one.
- Check that it's a key for sending email, and from the right region. [Services](services.md) says where to find it.
- For SMTP, the message names the username and password. Mailbox services want an app password.

### … can only send. Use a full access key to do this here.

The key works for sending. Only verifying a domain or turning on tracking needs more. Make a key with full access at the service and enter it in **Settings**, or do that step on the service's own site.

### Only … itself can add DNS records there. Use a domain you own.

You can't verify an address such as `you@gmail.com` with DNS. Use your own domain, or [connect the mailbox over SMTP](connect.md#any-smtp-service).

### Not found yet. New records can take a few hours to show up.

Wait a little and press **Check records** again. If it takes longer than a day, see [How long it takes](verify.md#how-long-it-takes).

## Sending

### No provider can take this message.

Every service was off, resting or full, or none is connected. Open **Services** to see which. The answer to your request lists the reason for each one under `skipped`. Turn a service on, raise its limit, or connect another. [How Sendpool picks a service](routing.md) explains resting and limits.

### Refusing to send to suppressed recipients: …

The address bounced, unsubscribed or marked an email as spam before. If that's no longer true, open **Suppressions** and press **Unblock**.

### Last try failed

This is next to a service, and its page has the service's own words. The usual ones:

- The From address isn't verified there. See [Verify your address or domain](verify.md).
- The account is new and still waits for approval, or can only send to your own address.
- The plan's limit is reached.

### Resting until …

The service failed a moment ago, so Sendpool uses the others first. It comes back by itself. See [how long](routing.md#when-a-service-fails).

### … timed out after …

The service didn't answer in 10 seconds. The next one got the email. The first may have accepted it too, so the person [can get it twice](routing.md#an-email-can-arrive-twice).

### Connecting to the SMTP server timed out.

Check the host and port. Many hosting companies block port 25, and some block 465 and 587 until you ask. Try 587 or 2525 if the service offers them.

### A send with this idempotency key is already in progress.

Your app sent the same request twice at almost the same time. The first one goes on. Repeat it a moment later to get its result.

## Accepted but didn't arrive

1. Look in the spam folder.
2. Open the email in **Sends**. If it bounced, the reason is there.
3. If it says **No delivery report**, [turn on delivery tracking](delivery.md#turn-on-delivery-tracking), or look in the service's own log.
4. If it went through **Mock backup**, it was a test. [Connect a real service](connect.md).
5. If it keeps landing in spam, [verify your whole domain](verify.md#add-the-dns-records), not only one address.

## Delivery tracking

### Set SENDPOOL_PUBLIC_URL to Sendpool's own https address

Services can't reach `localhost` or an http address. Put Sendpool on a public https address, set [`SENDPOOL_PUBLIC_URL`](hosting.md#settings) and restart.

### … can't turn this on from here. Copy the webhook URL and add it there.

Sendpool can't do this step for that service. [Set it up by hand](delivery.md#set-it-up-by-hand).

### Webhook signature was rejected.

You see this in the service's webhook log. The secret there and in Sendpool are different. Copy it again into **Webhook secret**, under **Settings**, then **More settings**.

### Failing

This is on **Webhooks**, about your own app's address, with what went wrong under **Last answer**. Your server didn't answer with success within 5 seconds. Sendpool doesn't send that event again.

## Still stuck

Open an [issue on GitHub](https://github.com/Open-Dev-Society/sendpool/issues) with the message and what you did. Leave out your keys. For a security problem, follow the [security policy](../SECURITY.md) instead.
