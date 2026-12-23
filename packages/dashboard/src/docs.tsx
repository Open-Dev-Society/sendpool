import {
  type MouseEvent,
  type ReactNode,
  memo,
  useEffect,
  useRef,
  useState,
} from "react";
import { type DocPage, type DocSource, PAGES, slug } from "./docs-pages.ts";
import { Icon, Logo } from "./ui.tsx";
import "./docs.css";

type Doc = DocSource & { page: DocPage };

// Each page is its own file, so none of this text is in the app's first download.
const FILES = import.meta.glob<DocSource>("../../../docs/*.md", {
  import: "default",
});
const load = () =>
  Promise.all(
    PAGES.map(async (page): Promise<Doc> => {
      const file = FILES[`../../../docs/${page}.md`];
      if (!file) throw new Error(`docs/${page}.md is missing.`);
      return { page, ...(await file()) };
    }),
  );

/** "docs/services/env%C3%ADalosimple" in parts. A broken address is just no page. */
function partsOf(path: string): string[] {
  try {
    return decodeURIComponent(path).split("/").filter(Boolean);
  } catch {
    return ["docs", path];
  }
}

const hrefOf = (page: DocPage, section?: string) =>
  `#/docs/${page}${section ? `/${slug(section)}` : ""}`;

/** Opens the docs in a new tab. `section` is a heading on that page. */
export function DocLink({
  page,
  section,
  className,
  children,
}: {
  page: DocPage;
  section?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={hrefOf(page, section)}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}

/** `path` is the address after "#/", such as "docs/connect/any-smtp-service". */
export function Docs({ path }: { path: string }) {
  const [, page = "start", section = ""] = partsOf(path);
  const [docs, setDocs] = useState<Doc[]>();
  const [failed, setFailed] = useState(false);
  const side = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    load().then(setDocs, () => setFailed(true));
  }, []);
  const index = docs?.findIndex((doc) => doc.page === page) ?? -1;
  const doc = docs?.[index];
  useEffect(() => {
    if (!doc) return;
    const before = document.title;
    document.title = `${doc.title} - Sendpool`;
    return () => {
      document.title = before;
    };
  }, [doc]);
  useEffect(() => {
    if (doc && section) document.getElementById(section)?.scrollIntoView();
  }, [doc, section]);
  useEffect(() => {
    const wide = matchMedia("(min-width: 1024px)");
    const close = () => {
      if (side.current?.matches(":popover-open")) side.current.hidePopover();
    };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  const words = query.trim().toLowerCase();
  const found = words ? search(docs ?? [], words) : null;
  const [previous, next] = [docs?.[index - 1], docs?.[index + 1]];
  return (
    <div className="app docs">
      <div className="topbar">
        <div className="glass">
          <Brand />
          <button
            type="button"
            className="bare"
            aria-label="Open menu"
            popoverTarget="menu"
          >
            <Icon name="menu" />
          </button>
        </div>
      </div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: only follows the links inside, which take keys */}
      <aside
        ref={side}
        id="menu"
        className="side"
        popover="auto"
        onBeforeToggle={(event) => {
          for (const part of document.querySelectorAll<HTMLElement>(
            "main, .topbar",
          ))
            part.inert = event.newState === "open";
        }}
        onToggle={(event) => {
          if (
            event.newState === "closed" &&
            document.activeElement === document.body
          )
            document
              .querySelector<HTMLElement>(".topbar button")
              ?.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (!(event.target as Element).closest("a")) return;
          setQuery("");
          if (side.current?.matches(":popover-open"))
            side.current.hidePopover();
        }}
      >
        <div className="glass lists">
          <header>
            <Brand />
            <button
              type="button"
              className="bare"
              aria-label="Close menu"
              popoverTarget="menu"
              popoverTargetAction="hide"
            >
              <Icon name="x" />
            </button>
          </header>
          <div className="well">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                side.current?.querySelector<HTMLElement>("nav a")?.click();
              }}
            >
              <input
                type="search"
                aria-label="Search the docs"
                placeholder="Search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </form>
            <nav aria-label="Docs">
              {found
                ? found.map(({ page, title, section, parent }) => (
                    <a
                      key={`${page} ${section}`}
                      href={hrefOf(page, section)}
                      className="hit"
                      onClick={() => section && again(section)}
                    >
                      <span className="cut">{title}</span>
                      {parent ? <small className="cut">{parent}</small> : null}
                    </a>
                  ))
                : docs?.map((item) => (
                    <div key={item.page}>
                      <a
                        href={hrefOf(item.page)}
                        aria-current={item === doc ? "page" : undefined}
                      >
                        <span className="cut">{item.title}</span>
                      </a>
                      {item === doc
                        ? item.sections
                            .filter(({ level }) => level === 2)
                            .map(({ id, title }) => (
                              <a
                                key={id}
                                className="part"
                                href={hrefOf(item.page, id)}
                                onClick={() => again(id)}
                              >
                                <span className="cut">{title}</span>
                              </a>
                            ))
                        : null}
                    </div>
                  ))}
              {found?.length === 0 ? <p>Nothing found.</p> : null}
            </nav>
          </div>
        </div>
      </aside>
      <div className="scrim" />
      <main tabIndex={-1}>
        {doc ? (
          <div className="reading-page">
            <Article key={doc.page} doc={doc} />
            <nav className="turn" aria-label="Previous and next page">
              {previous ? (
                <a href={hrefOf(previous.page)}>
                  <small>Previous</small>
                  {previous.title}
                </a>
              ) : null}
              {next ? (
                <a href={hrefOf(next.page)} className="next-page">
                  <small>Next</small>
                  {next.title}
                </a>
              ) : null}
            </nav>
          </div>
        ) : docs || failed ? (
          <div className="empty">
            <p>
              {docs
                ? "There is no such page."
                : "The docs didn't load. Reload this page."}
            </p>
            {docs ? (
              <a className="button primary" href={hrefOf("start")}>
                {docs[0]?.title}
              </a>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <a href="#/" className="brand">
      <Logo />
      Sendpool
    </a>
  );
}

/** Following a link to the section already in the address changes nothing, so scroll here. */
const again = (id: string) => {
  if (partsOf(location.hash)[3] === id)
    document.getElementById(id)?.scrollIntoView();
};

/** Memoised: typing in the search must not redraw the page being read. */
const Article = memo(({ doc }: { doc: Doc }) => {
  const onClick = async ({ target }: MouseEvent) => {
    const link = (target as Element).closest("a");
    if (link) again(partsOf(link.hash)[3] ?? "");
    const button = (target as Element).closest("button");
    const code = button?.previousElementSibling;
    if (!button || !code) return;
    try {
      await navigator.clipboard.writeText(code.textContent ?? "");
      button.textContent = "Copied";
      setTimeout(() => {
        button.textContent = "Copy";
      }, 1600);
    } catch {
      // Browsers only copy on https and localhost. Selected, it takes one key press.
      getSelection()?.selectAllChildren(code);
    }
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: only its links and buttons, which take keys
    <article
      onClick={onClick}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: made by docs.ts from this repo's own files, with raw HTML off
      dangerouslySetInnerHTML={{ __html: doc.html }}
    />
  );
});

type Hit = { page: DocPage; title: string; section?: string; parent?: string };

/** Titles first, then headings, then the text under them. */
function search(docs: Doc[], words: string): Hit[] {
  const has = (value: string) => value.toLowerCase().includes(words);
  const all = docs.flatMap(({ page, title, text, sections }) => [
    { hit: { page, title } as Hit, text },
    ...sections.map((section) => ({
      hit: { page, title: section.title, section: section.id, parent: title },
      text: section.text,
    })),
  ]);
  const rank = ({ hit, text }: (typeof all)[number]) =>
    hit.title.toLowerCase().startsWith(words)
      ? 0
      : has(hit.title)
        ? 1
        : has(text)
          ? 2
          : 3;
  return [0, 1, 2]
    .flatMap((wanted) => all.filter((item) => rank(item) === wanted))
    .slice(0, 12)
    .map(({ hit }) => hit);
}
