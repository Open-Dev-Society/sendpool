# Verify your address or domain

Email services only send from addresses they know are yours. You prove that once for each service.

## Who needs this

| You | What to do |
|---|---|
| Already send through this service | Nothing. Sendpool finds your verified domain. |
| Have a domain, such as `example.com` | [Add DNS records](#add-the-dns-records). |
| Want to send from one address only | [Confirm it by email](#confirm-one-address), where the service allows it. |
| Send from a mailbox over SMTP, such as Gmail | Nothing. Send from that mailbox's own address. |

You can't verify `gmail.com`, `outlook.com` or another mailbox service as a domain, because only they can change its DNS.

Sendpool shows these steps by itself after you connect a service that has nothing verified. To come back to them, open the service and press **Send test**. [Services](services.md) says which ones can be set up from Sendpool. For the others, do this on the service's own site.

## Confirm one address

1. Enter the address and press **Email me a confirmation**.
2. Open the email from the service.
3. Enter its code, or open its link, whichever it has.
4. Press **Confirm address**.

This is quick, but a verified domain is better for real email. Without one, more of it lands in spam.

## Add the DNS records

1. Enter the address you want to send from and press **Show DNS records** or **Verify the whole domain**.
2. In another tab, open the site where you manage your domain's DNS. That is usually where you bought the domain, or Cloudflare if you moved it there.
3. For every record, add a new one of the same type and copy the name, the value and, if there is one, the priority.
4. Go back to Sendpool and press **Check records**. Records that were found get a check mark.

Sendpool shows the full name of each record, such as `send.example.com`. Many DNS sites add the domain by themselves. There, enter only the part before it: `send`. For the domain itself, enter `@`.

On Cloudflare, switch the proxy off for CNAME records, so they say "DNS only".

## How long it takes

Usually a few minutes, sometimes a few hours. You can close the window and check again later with **Send test**.

If a record still isn't found:

- Look for a doubled name, such as `send.example.com.example.com`.
- Look for a missing part at the end of a long value.
- Make sure the domain's DNS really is where you added the record.

## The same domain at several services

Each service has its own records, and they work side by side. SPF is the exception: a name can have only one TXT record that starts with `v=spf1`. If two services want one for the same name, join them:

```text
v=spf1 include:first.example include:second.example ~all
```

SPF allows ten DNS lookups in total, so leave out services you no longer use.
