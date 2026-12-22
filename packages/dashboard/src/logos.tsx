import manifest from "./logos/manifest.json";
import { Icon } from "./ui.tsx";

/**
 * Each service's own logo, shown only to name the service it connects to. They
 * belong to their owners; manifest.json has the page each one came from.
 * A "mark" sits inside the tile, a "fill" is the whole tile.
 */
type LogoFile = { file: string; kind: "mark" | "fill"; ids?: string[] };
const FILES = import.meta.glob<string>("./logos/*.{svg,webp}", {
  eager: true,
  query: "?url",
  import: "default",
});
const LOGOS = new Map<string, { src: string; kind: LogoFile["kind"] }>();
for (const [key, logo] of Object.entries(
  manifest as Record<string, LogoFile>,
)) {
  const src = FILES[`./logos/${logo.file}`];
  if (src)
    for (const id of [key, ...(logo.ids ?? [])])
      LOGOS.set(id, { src, kind: logo.kind });
}

/** The service's logo, otherwise its initial. `seed` is seedOf(provider). */
export function Avatar({ name, seed }: { name: string; seed: string }) {
  const logo = LOGOS.get(seed);
  return (
    <span className="tile" aria-hidden="true">
      {logo ? (
        <img
          className={logo.kind}
          src={logo.src}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : seed === "mock" ? (
        <Icon name="flask" />
      ) : seed === "smtp" || seed === "maddy" ? (
        // Maddy, a mail server, has no logo of its own.
        <Icon name="mail" />
      ) : (
        (name.trim()[0] ?? "?").toUpperCase()
      )}
    </span>
  );
}
