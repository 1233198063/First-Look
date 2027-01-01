import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reviews of a site on disk: the folder is served over a loopback-only static HTTP server
 * (not file://) so root-relative assets, link checks and page discovery behave like production.
 */

export class LocalPathError extends Error {}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".wasm": "application/wasm",
};

/** Folders that usually hold a project's built static output. */
const BUILD_DIRS = ["dist", "build", "out", "_site", "public", "docs"];

/** `<script type="module" src="/src/main.tsx">` — a Vite-style source entry the browser cannot run without a bundler. */
const UNBUILT_MODULE = /<script[^>]*type=["']module["'][^>]*src=["'][^"']+\.(tsx|ts|jsx)["']/i;
/** Also catches Create React App's public/index.html template (%PUBLIC_URL% placeholders). */
const isUnbuilt = (html: string) => UNBUILT_MODULE.test(html) || html.includes("%PUBLIC_URL%");

export interface LocalEntry {
  /** Normalised path the user gave (used as the history key) */
  input: string;
  /** Folder being served */
  root: string;
  /** HTML file to open, relative to root (forward slashes) */
  entry: string;
  /** Set when FirstLook picked a build folder inside the given path */
  note?: string;
  /**
   * URL prefix the build expects to live under, e.g. "/my-portfolio" for a GitHub Pages
   * project site (CRA `homepage`, Vite `base`). Empty when the site is built for the root.
   */
  basePath: string;
}

function cleanPath(raw: string): string {
  let p = raw.trim().replace(/^["']+|["']+$/g, "");
  if (/^file:\/\//i.test(p)) p = fileURLToPath(p);
  if (p.startsWith("~")) p = path.join(process.env.USERPROFILE ?? process.env.HOME ?? "", p.slice(1));
  return path.resolve(p);
}

const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

export function inspectLocalPath(raw: string): LocalEntry {
  if (!raw.trim()) throw new LocalPathError("Enter the path of a folder or an .html file.");
  const input = cleanPath(raw);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(input);
  } catch {
    throw new LocalPathError(`Nothing found at ${input}`);
  }

  if (stat.isFile()) {
    if (!/\.html?$/i.test(input)) throw new LocalPathError("Choose a folder or an .html file (for example index.html).");
    const html = fs.readFileSync(input, "utf8");
    if (isUnbuilt(html)) throw new LocalPathError(unbuiltMessage(path.dirname(input)));
    return { input, root: path.dirname(input), entry: path.basename(input), basePath: detectBasePath(path.dirname(input), html) };
  }

  // A wrapper folder holding a single project (e.g. portfolio/my-portfolio) is searched one level down.
  const projectDirs = (dir: string) => {
    const subdirs = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules")
      .map((d) => path.join(dir, d.name));
    return [dir, ...BUILD_DIRS.map((d) => path.join(dir, d)), ...(subdirs.length === 1 && !isFile(path.join(dir, "package.json")) ? [subdirs[0], ...BUILD_DIRS.map((d) => path.join(subdirs[0], d))] : [])];
  };

  let sawUnbuilt = false;
  for (const dir of projectDirs(input)) {
    const index = path.join(dir, "index.html");
    if (!isFile(index)) continue;
    const html = fs.readFileSync(index, "utf8");
    if (isUnbuilt(html)) {
      sawUnbuilt = true;
      continue;
    }
    const basePath = detectBasePath(dir, html);
    const notes = [
      dir === input ? "" : `Reviewing the built site in ${path.relative(input, dir)}${path.sep}`,
      basePath ? `served under ${basePath}/ as the build expects` : "",
    ].filter(Boolean);
    return { input, root: dir, entry: "index.html", basePath, note: notes.join(", ") || undefined };
  }
  if (sawUnbuilt) throw new LocalPathError(unbuiltMessage(input));
  if (isFile(path.join(input, "package.json"))) {
    throw new LocalPathError(
      "This looks like a project source folder without a built site. Run its build (e.g. npm run build; for Next.js use static export) and choose the output folder, or start its dev server and paste the http://localhost URL instead.",
    );
  }
  throw new LocalPathError(`No index.html found in ${input}. Choose the folder that contains index.html, or the .html file itself.`);
}

function unbuiltMessage(dir: string): string {
  return `${dir} contains un-built source (its index.html loads .ts/.tsx/.jsx modules). Run npm run build and choose the dist/ folder, or start its dev server (npm run dev) and paste the http://localhost URL instead.`;
}

/**
 * Builds for a sub-path (GitHub Pages project sites) reference assets as "/<base>/static/…".
 * If root-relative asset URLs don't exist on disk but do once their first segment is dropped,
 * that segment is the base path the site must be served under.
 */
export function detectBasePath(root: string, html: string): string {
  const votes = new Map<string, number>();
  for (const m of html.matchAll(/(?:src|href)=["']?(\/[^"'\s>]+)/gi)) {
    const ref = m[1].split(/[?#]/)[0];
    if (ref.startsWith("//")) continue;
    if (isFile(path.join(root, decodeURIComponent(ref)))) return "";
    const [, first, ...rest] = ref.split("/");
    if (first && rest.length && isFile(path.join(root, decodeURIComponent(rest.join("/"))))) {
      votes.set(first, (votes.get(first) ?? 0) + 1);
    }
  }
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? `/${best[0]}` : "";
}

/** No other HTML pages besides index.html → likely a single-page app that routes on the client. */
function looksLikeSpa(root: string): boolean {
  const html = (dir: string) => {
    try {
      return fs.readdirSync(dir).filter((f) => /\.html?$/i.test(f));
    } catch {
      return [];
    }
  };
  if (html(root).length > 1) return false;
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (d.isDirectory() && !d.name.startsWith(".") && html(path.join(root, d.name)).length) return false;
  }
  return true;
}

const NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>404 — Not found</title></head><body><h1>404</h1><p>File not found.</p></body></html>`;

function createServer(root: string, basePath: string): http.Server {
  const spa = looksLikeSpa(root);
  return http.createServer((req, res) => {
    let rel: string;
    try {
      rel = decodeURIComponent(new URL(req.url ?? "/", "http://local").pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (basePath && (rel === basePath || rel.startsWith(basePath + "/"))) rel = rel.slice(basePath.length) || "/";
    let file = path.resolve(root, "." + rel);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    } catch {
      /* handled below */
    }
    if (!isFile(file) && !path.extname(file) && isFile(file + ".html")) file += ".html";
    if (!isFile(file) && spa && !path.extname(rel) && /text\/html/.test(req.headers.accept ?? "")) file = path.join(root, "index.html");
    if (!isFile(file)) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" }).end(NOT_FOUND);
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    if (req.method === "HEAD") res.end();
    else fs.createReadStream(file).pipe(res);
  });
}

const globalSites = globalThis as unknown as { __firstlookSites?: Map<string, Promise<string>> };

/** Starts (or reuses) a loopback static server for `root` and returns its origin. */
function serve(root: string, basePath: string): Promise<string> {
  globalSites.__firstlookSites ??= new Map();
  const key = `${process.platform === "win32" ? root.toLowerCase() : root}|${basePath}`;
  let origin = globalSites.__firstlookSites.get(key);
  if (!origin) {
    origin = new Promise<string>((resolve, reject) => {
      const server = createServer(root, basePath);
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
    });
    origin.catch(() => globalSites.__firstlookSites?.delete(key));
    globalSites.__firstlookSites.set(key, origin);
  }
  return origin;
}

/** Validates a local path and returns the http URL FirstLook should review. */
export async function openLocalSite(raw: string): Promise<LocalEntry & { url: string }> {
  const entry = inspectLocalPath(raw);
  const origin = await serve(entry.root, entry.basePath);
  const prefix = `${origin}${entry.basePath}/`;
  const url = entry.entry === "index.html" ? prefix : `${prefix}${entry.entry.split(path.sep).map(encodeURIComponent).join("/")}`;
  return { ...entry, url };
}

/** Moves a URL recorded in an earlier run onto the current server origin (ports change between restarts). */
export function rebase(url: string, origin: string): string {
  const u = new URL(url);
  return `${origin}${u.pathname}${u.search}`;
}
