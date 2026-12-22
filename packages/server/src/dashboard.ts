import { readFile, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".map": "application/json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

export function dashboardHandler(
  distDir: string,
): (urlPath: string) => Promise<Response | null> {
  const root = resolve(distDir);
  const rootPrefix = root.endsWith(sep) ? root : root + sep;
  return async (urlPath) => {
    const requested =
      urlPath === "/"
        ? "index.html"
        : decodeURIComponent(urlPath.split("?")[0] ?? "").replace(/^\/+/, "");
    const file = resolve(root, requested);
    if (file !== root && !file.startsWith(rootPrefix)) return null;
    const asset = await readFileIfExists(file);
    if (asset)
      return fileResponse(file, asset, requested.startsWith("assets/"));
    const index = await readFileIfExists(resolve(root, "index.html"));
    if (!index) return null;
    return new Response(index, {
      headers: {
        "content-type": TYPES[".html"] ?? "text/html",
        "cache-control": "no-cache",
      },
    });
  };
}

function fileResponse(
  file: string,
  body: Uint8Array,
  immutable: boolean,
): Response {
  const extension = file.slice(file.lastIndexOf("."));
  return new Response(body, {
    headers: {
      "content-type": TYPES[extension] ?? "application/octet-stream",
      "cache-control": immutable
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    },
  });
}

async function readFileIfExists(file: string): Promise<Uint8Array | undefined> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return undefined;
    return await readFile(file);
  } catch {
    return undefined;
  }
}
