# Start here

Sendpool is one address your app sends email to. You connect the email services you already have an account with, and Sendpool picks one for each email.

You need [Docker](https://docs.docker.com/get-started/get-docker/), or [Node.js](https://nodejs.org) 22.18 or newer with [pnpm](https://pnpm.io/installation) 10.

## Run it

1. Get the code and make a settings file:

   ```bash
   git clone https://github.com/Open-Dev-Society/sendpool.git
   cd sendpool
   cp .env.example .env
   ```

2. Change these two lines in `.env`:

   ```bash
   SENDPOOL_API_KEY=choose-a-long-password
   SENDPOOL_SECRET=choose-a-longer-one
   ```

   You sign in with `SENDPOOL_API_KEY`. `SENDPOOL_SECRET` encrypts the keys of your services: keep a copy, because they can't be read without it. `openssl rand -hex 32` makes a good one.

3. Start it with Docker:

   ```bash
   docker compose up --build
   ```

   Or with Node.js:

   ```bash
   pnpm install
   pnpm start
   ```

4. Open <http://localhost:8787> and sign in with your `SENDPOOL_API_KEY`.

## Your sign-in key

It is the `SENDPOOL_API_KEY` that whoever set up Sendpool chose, in the `.env` file next to the code. Your programs send with the same key.

## Connect two services

With two, one can take over when the other fails.

1. Open **Services** and press **Connect service**.
2. Paste an API key in the search box, or pick the service by name.
3. Press **Connect service**. Sendpool asks the service whether the key works.
4. If the service hasn't confirmed your address yet, Sendpool shows [how to do that](verify.md).
5. Send the test email.
6. Do the same for the second service.

More about this in [Connect a service](connect.md).

## Send the first email

Use an address in `from` that your services have confirmed:

```bash
curl http://localhost:8787/emails \
  -H "Authorization: Bearer YOUR_SENDPOOL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "from": "Ada <hello@example.com>",
    "to": "you@example.com",
    "subject": "Hello",
    "text": "Sent through Sendpool."
  }'
```

The answer names the service that took the email. **Sends** shows the same.

Next, choose [how Sendpool picks a service](routing.md) and [send from your code](send.md).

## Try it without an account

A new Sendpool has two test services. **Mock primary** always fails and **Mock backup** always accepts, so you can send the email above and watch one take over from the other in **Sends**.

Test services never deliver anything. They take no more email once a real service is connected and on. To remove one, open it, then its menu, and press **Remove service**.
