/** Turns docs/*.md into pages for the dashboard while it is being built. */
import { basename } from "node:path";
import MarkdownIt from "markdown-it";
import type { Plugin } from "vite";
import { type DocSource, slug } from "./src/docs-pages.ts";

const REPO = "https://github.com/Open-Dev-Society/sendpool/blob/main";

/** Where a link in docs/<page>.md leads inside the dashboard. */
export function hrefOf(link: string, page: string): string {
  const [, file = page, section] =
    /^(?:([\w-]+)\.md)?(?:#(.+))?$/.exec(link) ?? [];
  if (file !== page || section)
    return `#/docs/${file}${section ? `/${section}` : ""}`;
  // The rest of the repo is only on GitHub.
  return link.startsWith("../") ? `${REPO}${link.slice(2)}` : link;
}

export function convert(markdown: string, page: string): DocSource {
  // Raw HTML is off, so it comes out as text.
  const md = new MarkdownIt({ html: false });
  // Notes to whoever edits the file are not for readers.
  const tokens = md.parse(markdown.replace(/^<!--.*?-->\s*/s, ""), {});
  const doc: DocSource = {
    title: page,
    text: "",
    sections: [],
    html: "",
  };

  for (const [index, token] of tokens.entries()) {
    if (token.type === "heading_open") {
      const title = (tokens[index + 1]?.children ?? [])
        .filter(({ type }) => type === "text" || type === "code_inline")
        .map(({ content }) => content)
        .join("");
      const level = Number(token.tag.slice(1));
      if (level === 1) doc.title = title;
      else {
        const id = slug(title);
        token.attrSet("id", id);
        doc.sections.push({ id, title, level, text: "" });
      }
    } else if (token.type === "fence" || token.type === "inline") {
      if (tokens[index - 1]?.type === "heading_open") continue;
      const words = token.children
        ? token.children.map(({ content }) => content || " ").join("")
        : token.content;
      (doc.sections.at(-1) ?? doc).text += `${words}\n`;
    }
    for (const child of token.children ?? []) {
      if (child.type !== "link_open") continue;
      const href = hrefOf(String(child.attrGet("href")), page);
      child.attrSet("href", href);
      if (href.startsWith("#")) continue;
      child.attrSet("target", "_blank");
      child.attrSet("rel", "noreferrer");
    }
  }

  md.renderer.rules.fence = (all, index) =>
    `<div class="code"><pre tabindex="0"><code>${md.utils.escapeHtml(
      all[index]?.content.trimEnd() ?? "",
    )}</code></pre><button type="button">Copy</button></div>`;
  // Wide tables scroll by themselves, not the page.
  md.renderer.rules.table_open = () => '<div class="wide"><table>';
  md.renderer.rules.table_close = () => "</table></div>";
  doc.html = md.renderer.render(tokens, md.options, {});
  return doc;
}

export const docs = (): Plugin => ({
  name: "sendpool-docs",
  enforce: "pre",
  transform: (code, id) =>
    id.endsWith(".md")
      ? {
          code: `export default ${JSON.stringify(convert(code, basename(id, ".md")))}`,
          map: null,
        }
      : undefined,
});
