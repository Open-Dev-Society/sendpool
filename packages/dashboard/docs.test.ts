import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "../providers/src/catalog.ts";
import { getSetup } from "../providers/src/setup/index.ts";
import type { SmtpService } from "../providers/src/smtp-services.ts";
import { convert, hrefOf } from "./docs.ts";
import { PAGES, slug } from "./src/docs-pages.ts";

const root = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const doc = (page: string) => convert(read(`docs/${page}.md`), page);

/** Everything the program can show or print. */
const source = ["dashboard", "server", "core", "providers"]
  .flatMap((name) => {
    const dir = resolve(root, "packages", name, "src");
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$/.test(file))
      .map((file) => readFileSync(resolve(dir, file), "utf8"));
  })
  .join("\n")
  // JSX and long strings run over several lines.
  .replace(/\s+/g, " ");

describe("docs", () => {
  it("lists every page once", () => {
    const files = readdirSync(resolve(root, "docs"))
      .filter((file) => file.endsWith(".md"))
      .map((file) => file.slice(0, -3));
    expect([...PAGES].sort()).toEqual(files.sort());
  });

  it.each(PAGES)("%s: headings have one id each", (page) => {
    const { title, sections } = doc(page);
    expect(title).not.toBe(page);
    const ids = sections.map(({ id }) => id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it.each([...PAGES.map((page) => `docs/${page}.md`), "README.md"])(
    "%s: links inside the repo lead somewhere",
    (path) => {
      const page = path.replace(/^docs\/|\.md$/g, "");
      const text = read(path).replace(/^```.*?^```/gms, "");
      const dead = [...text.matchAll(/\]\(([^)\s]+)\)/g)]
        .map(([, link = ""]) => link)
        .filter((link) => !/^(https?|mailto):/.test(link))
        .filter((link) => {
          const [file, section] = link.split("#");
          const target = file
            ? resolve(root, path, "..", file)
            : resolve(root, path);
          if (!existsSync(target)) return true;
          return (
            section &&
            !convert(readFileSync(target, "utf8"), page).sections.some(
              ({ id }) => id === section,
            )
          );
        });
      expect(dead).toEqual([]);
    },
  );

  it("keeps the words of each section for the search", () => {
    const { text, sections } = convert(
      "# A\n\nFirst.\n\n## B\n\nOne `two`.\n\n```\nport 25\n```\n",
      "a",
    );
    expect(text).toBe("First.\n");
    expect(sections).toMatchObject([
      { id: "b", text: "One two.\nport 25\n\n" },
    ]);
  });

  it("links from the program to a section that exists", () => {
    const links = [
      ...source.matchAll(/<DocLink page="([\w-]+)"(?: section="([^"]+)")?/g),
    ];
    expect(links.length).toBeGreaterThan(0);
    for (const [, page = "", section] of links)
      if (section)
        expect(doc(page).sections.map(({ id }) => id)).toContain(slug(section));
    for (const [, page = "", section] of source.matchAll(
      /sendpool\/blob\/main\/docs\/([\w-]+)\.md#([\w-]+)/g,
    ))
      expect(doc(page).sections.map(({ id }) => id)).toContain(section);
  });

  // Bold means "you see this on the screen", so a renamed button shows up here.
  it.each(PAGES.filter((page) => !["services", "api"].includes(page)))(
    "%s: bold words are on the screen",
    (page) => {
      const text = read(`docs/${page}.md`).replace(/^```.*?^```/gms, "");
      const bold = [...text.matchAll(/\*\*(.+?)\*\*/g)].map(
        ([, it = ""]) => it,
      );
      expect(bold.filter((label) => !source.includes(label))).toEqual([]);
    },
  );

  it("trouble: headings are messages the program has", () => {
    const messages = doc("trouble").sections.filter(({ level }) => level === 3);
    const gone = messages.filter(({ title }) =>
      title.split("…").some((part) => !source.includes(part.trim())),
    );
    expect(gone.map(({ title }) => title)).toEqual([]);
  });

  it("hosting: every setting is there", () => {
    const names = new Set(
      [
        ...source.matchAll(/process\.env\.([A-Z_]+)/g),
        ...source.matchAll(/\benv\.(SENDPOOL_[A-Z_]+)/g),
      ].map(([, name]) => name),
    );
    expect(names.size).toBeGreaterThan(5);
    const page = read("docs/hosting.md");
    for (const name of names) expect(page).toContain(`| \`${name}\` |`);
  });

  it("services.md matches the catalog. To write it again: pnpm test -u", async () => {
    await expect(services()).toMatchFileSnapshot(
      resolve(root, "docs/services.md"),
    );
  });
});

describe("convert", () => {
  it("never lets HTML or script links through", () => {
    const { html } = convert(
      "# A\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1))",
      "a",
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("href");
  });
  it("sends links to the same place as GitHub does", () => {
    expect(hrefOf("connect.md#any-smtp-service", "start")).toBe(
      "#/docs/connect/any-smtp-service",
    );
    expect(hrefOf("#run-it", "start")).toBe("#/docs/start/run-it");
    expect(hrefOf("../SECURITY.md", "start")).toBe(
      "https://github.com/Open-Dev-Society/sendpool/blob/main/SECURITY.md",
    );
    expect(hrefOf("https://example.com/a.md", "start")).toBe(
      "https://example.com/a.md",
    );
    expect(slug("Mailchimp Transactional (Mandrill)")).toBe(
      "mailchimp-transactional-mandrill",
    );
  });
});

/** docs/services.md, from the same catalog the connect form uses. */
function services(): string {
  const direct = catalog.filter(({ id }) => !["smtp", "mock"].includes(id));
  const smtp = catalog.find(({ id }) => id === "smtp")?.services ?? [];
  const names = new Set(direct.map(({ name }) => name));

  const groups = new Map<string, SmtpService[]>();
  for (const item of smtp) {
    const name = item.name.replace(/ \([^)]+\)$/, "");
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  const lines = [
    "<!-- Written by packages/dashboard/docs.test.ts from the catalog. Don't edit it: change packages/providers/src and run pnpm test -u. -->",
    "# Services",
    "What each service needs, with links to its own pages. Free plans and rules change, so each one has the date it was read.",
    "Connect one account at each service. [Why](connect.md#one-account-per-service)",
    "## Services with a key",
    "After you [turn on delivery tracking](delivery.md), Sendpool knows what happened to each email.",
    ...direct.flatMap((entry) => {
      const { addDomain, addSender, addWebhook } = getSetup(entry.id);
      const can = [
        addDomain && "verify a domain",
        addSender && "confirm one address",
        addWebhook && "turn on delivery tracking",
      ].filter(Boolean);
      const elsewhere = [
        !addDomain && "verify your domain",
        !addWebhook && "add the webhook",
      ].filter(Boolean);
      const more = [...entry.secretFields.slice(1), ...entry.configFields]
        .filter(({ required }) => required)
        .map(({ label }) => label);
      return [
        `### ${entry.name}`,
        list([
          entry.keyUrl && getIt(entry, "key"),
          entry.keyPrefix && `The key starts with \`${entry.keyPrefix}\`.`,
          more.length > 0 && `Also needed: ${more.join(", ")}.`,
          free(entry.preset),
          entry.tosNote && `Rule: ${entry.tosNote}`,
          can.length > 0 && `In Sendpool you can ${and(can as string[])}.`,
          elsewhere.length > 0 &&
            `On the service's own site: ${and(elsewhere as string[])}.`,
        ]),
      ];
    }),
    ...SMTP.flatMap(([title, intro, ...categories]) => [
      `## ${title}`,
      intro,
      ...[...groups]
        .filter(([, [item]]) => item && categories.includes(item.category))
        .flatMap(([base, items]) => {
          const [item] = items;
          if (!item) return [];
          const name = items.length > 1 ? base : item.name;
          const logins = [...new Set(items.map(({ username }) => username))];
          return [
            `### ${name}${names.has(name) ? " over SMTP" : ""}`,
            list([
              `Login: ${logins.join(" Or: ")}`,
              item.keyUrl && getIt(item, "login"),
              servers(items),
              free(item.preset),
              item.note &&
                (item.noteUrl
                  ? `${item.note} ([source](${item.noteUrl}))`
                  : item.note),
              `[Its own SMTP page](${item.docsUrl})`,
            ]),
          ];
        }),
    ]),
  ];
  return `${lines.join("\n\n")}\n`;
}

const list = (items: (string | false | undefined)[]) =>
  items
    .filter(Boolean)
    .map((item) => `- ${item}`)
    .join("\n");
const and = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
    : (items[0] ?? "");
const hostOf = (url: string) => new URL(url).host;
const getIt = (
  { keyUrl = "", keyPath }: { keyUrl?: string; keyPath?: string },
  what: string,
) =>
  `Get the ${what}: [${hostOf(keyUrl)}](${keyUrl}).${keyPath ? ` ${keyPath}` : ""}`;

/** Every region of a service uses the same port, so it's said once. */
function servers(items: SmtpService[]): string {
  const hosts = items.map(({ name, host }) =>
    [
      items.length > 1 && (/\(([^)]+)\)$/.exec(name)?.[1] ?? "everywhere else"),
      host ? `\`${host}\`` : "your own host name",
    ]
      .filter(Boolean)
      .join(" "),
  );
  const ways = new Set(
    items.map(
      ({ port, security }) =>
        `port ${port}, ${security === "tls" ? "TLS" : "STARTTLS"}`,
    ),
  );
  expect(ways.size).toBe(1);
  return `Server: ${hosts.join("; ")}. ${[...ways][0]?.replace("p", "P")}.`;
}

const SMTP: [title: string, intro: string, ...SmtpService["category"][]][] = [
  [
    "Sending services over SMTP",
    "Connect these with a username and a password. They can't report later bounces. [What that means](delivery.md#services-over-smtp)",
    "sending",
    "cloud",
    "regional",
  ],
  [
    "Mailboxes",
    "These are for one person's mail. They limit how much you can send, and many forbid bulk email.",
    "mailbox",
  ],
  [
    "Your own mail server",
    "Enter the host name of your server.",
    "self-hosted",
  ],
];
const day = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function free(preset: (typeof catalog)[number]["preset"]) {
  if (!preset) return undefined;
  const { monthly, daily, trial, note, source, asOf } = preset;
  const count = (value: number) => value.toLocaleString("en");
  const limits = [
    monthly && `${count(monthly)} emails a month`,
    daily && `${count(daily)} ${monthly ? "" : "emails "}a day`,
  ].filter(Boolean);
  const more = note.replace(/^Free plan\. ?/, "");
  return `${trial ? "Before you pay or get approved" : "Free"}: ${limits.join(", ")}. ${more ? `${more} ` : ""}([source](${source}), ${day(asOf)})`;
}
