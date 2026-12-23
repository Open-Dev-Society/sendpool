/** Every page in docs/, in reading order. A test compares it with the folder. */
export const PAGES = [
  "start",
  "connect",
  "verify",
  "routing",
  "delivery",
  "send",
  "hosting",
  "trouble",
  "services",
  "api",
] as const;

export type DocPage = (typeof PAGES)[number];

/** One Markdown file, as docs.ts converts it during the build. */
export type DocSource = {
  title: string;
  /** The words before the first section, for the search. */
  text: string;
  sections: { id: string; title: string; level: number; text: string }[];
  html: string;
};

/** The id GitHub gives a heading, so one link works in both places. */
export const slug = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
