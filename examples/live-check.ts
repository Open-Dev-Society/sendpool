/**
 * Send one real email through every connected provider and report what happened.
 *
 * Connect the providers in the dashboard first, then:
 *   SENDPOOL_API_KEY=... LIVE_FROM="You <you@your-domain.com>" LIVE_TO=you@example.com \
 *     node examples/live-check.ts [provider-id ...]
 *
 * LIVE_FROM must be verified at each provider. Each message uses real quota.
 */
import { Sendpool } from "../packages/sdk/src/index.ts";

const apiKey = process.env.SENDPOOL_API_KEY;
const from = process.env.LIVE_FROM;
const to = process.env.LIVE_TO;
const baseUrl = process.env.SENDPOOL_BASE_URL ?? "http://localhost:8787";
if (!apiKey || !from || !to) {
  console.error("Set SENDPOOL_API_KEY, LIVE_FROM, and LIVE_TO.");
  process.exit(1);
}

const response = await fetch(`${baseUrl}/v1/providers`, {
  headers: { authorization: `Bearer ${apiKey}` },
});
if (!response.ok) {
  console.error(`Could not list providers: HTTP ${response.status}`);
  process.exit(1);
}
const { data } = (await response.json()) as {
  data: { id: string; kind: string; enabled: boolean }[];
};
const wanted = process.argv.slice(2);
const unknown = wanted.filter((id) => !data.some((item) => item.id === id));
const targets = data.filter((item) =>
  wanted.length > 0
    ? wanted.includes(item.id)
    : item.enabled && item.kind !== "mock",
);
if (unknown.length > 0 || targets.length === 0) {
  console.error(
    unknown.length > 0
      ? `Not connected: ${unknown.join(", ")}`
      : "No real provider is connected.",
  );
  process.exit(1);
}

const client = new Sendpool(apiKey, { baseUrl });
let failed = 0;
for (const { id, kind } of targets) {
  try {
    const sent = await client.emails.send({
      from,
      to,
      subject: `Sendpool live check: ${id} \u2713`,
      text: `Sent through ${id} (${kind}). A note.txt attachment should open and read "caf\u00e9".`,
      html: `<p>Sent through <b>${id}</b> (${kind}). A note.txt attachment should open and read "caf\u00e9".</p>`,
      attachments: [
        {
          filename: "note.txt",
          content: Buffer.from("caf\u00e9\n").toString("base64"),
          content_type: "text/plain",
        },
      ],
      sendpool: { provider: id },
    });
    console.log(`ok    ${id}  ${sent.id}  ${sent.provider_message_id}`);
  } catch (error) {
    failed += 1;
    console.log(
      `FAIL  ${id}  ${error instanceof Error ? error.message : error}`,
    );
  }
}
console.log(
  `${targets.length - failed}/${targets.length} accepted. Accepted is not delivered: check the inbox, the attachment, and each send's events in the dashboard.`,
);
process.exitCode = failed > 0 ? 1 : 0;
