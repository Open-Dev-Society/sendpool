# Connect a service

You need an account at the service. Sendpool sends with your key, on your plan.

## With an API key

1. Open **Services** and press **Connect service**.
2. Paste your key in the search box. If Sendpool knows the key's format, it opens the right service with the key filled in. Otherwise, pick the service by name.
3. If you don't have a key yet, follow **Get your key**. [Services](services.md) says where each service keeps it.
4. Choose **Free plan** or **Paid plan** if Sendpool asks. Some services report the plan themselves.
5. Press **Connect service**.

Sendpool checks the key before it saves it. A wrong key is refused. If the service can't be asked, the key is saved and the test email shows whether it works.

A key that can only send is enough to send. To verify a domain or turn on delivery tracking from Sendpool, the key needs access to those too. See [what each key needs](api.md#setting-up-a-service).

## Any SMTP service

Any service with an SMTP login works, also your own mail server.

1. Press **Connect service** and search for the service. If it isn't listed, pick **Any SMTP server** and enter its host.
2. Fill in the username and password. Services often use a fixed word or a key here, and the form says so.
3. Press **Connect service**. Sendpool logs in once to check, without sending anything.

Things to know about SMTP:

- Mailbox services such as Gmail and Fastmail want an app password, not your own. They are meant for one person's mail and limit how much you can send.
- The connection is always encrypted. A server without TLS doesn't work.
- SMTP can't report later bounces. They arrive in the inbox of your From address. See [Delivery tracking](delivery.md#services-over-smtp).
- Tags stay in Sendpool. They are not passed on.
- For a server with a private certificate, start Sendpool with `NODE_EXTRA_CA_CERTS` set to your CA file.
- On [Cloudflare Workers](hosting.md#cloudflare-workers), port 25 is blocked.

Two services don't work. Loops only sends templates stored at Loops, not an email you write. Outlook.com only accepts a login method that Sendpool doesn't have.

## Free or paid

On **Free plan**, emails count as free and stop at the plan's limits. On **Paid plan**, enter your **Price per 1,000 emails**, so Sendpool can [compare it](routing.md#prices).

You can change these later: open the service, then **Settings**. **Daily limit** and **Monthly limit** are there too.

## One account per service

Connect one account at each service. Many services forbid opening more accounts to get more free emails, and can close all of them. [Services](services.md) has the rule of each one, where it states one.

## Turn off or remove

Open the service:

- The switch at the top turns it off. Sendpool keeps the key and stops sending through it.
- **Remove service** in its menu deletes the key. Past sends stay.
