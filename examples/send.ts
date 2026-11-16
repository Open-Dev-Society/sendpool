import { Sendpool } from "../packages/sdk/src/index.ts";

const apiKey = process.env.SENDPOOL_API_KEY ?? "sp_dev_change_me";
const baseUrl = process.env.SENDPOOL_BASE_URL ?? "http://localhost:8787";

const client = new Sendpool(apiKey, { baseUrl });
const sent = await client.emails.send(
  {
    from: "Sendpool Demo <demo@example.com>",
    to: ["you@example.com"],
    subject: "Hello from Sendpool",
    text: "Routed through whichever provider could take it.",
  },
  { idempotencyKey: `example-${Date.now()}` },
);

console.log(JSON.stringify(sent, null, 2));
