import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detectBasePath, inspectLocalPath, LocalPathError, openLocalSite, rebase } from "@/lib/local-site";

let tmp: string;
const write = (rel: string, body: string) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "firstlook-local-"));
  write("plain/index.html", "<!doctype html><title>Home</title><link rel=stylesheet href=/css/site.css>");
  write("plain/about.html", "<!doctype html><title>About</title>");
  write("plain/css/site.css", "body{color:red}");
  write("vite/package.json", "{}");
  write("vite/index.html", '<script type="module" src="/src/main.tsx"></script>');
  write("vite/dist/index.html", '<!doctype html><title>Built</title><script type="module" src="/assets/app.js"></script>');
  write("unbuilt/package.json", "{}");
  write("unbuilt/index.html", '<script type="module" src="/src/main.jsx"></script>');
  write("src-only/package.json", "{}");
  write("secret.txt", "do not serve");
  write("wrapper/my-site/package.json", "{}");
  write("wrapper/my-site/public/index.html", '<link rel="icon" href="%PUBLIC_URL%/favicon.ico"><div id="root"></div>');
  write("wrapper/my-site/build/index.html", '<!doctype html><title>Pages</title><script defer src="/my-site/static/js/main.js"></script>');
  write("wrapper/my-site/build/static/js/main.js", "console.log(1)");
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("inspectLocalPath", () => {
  it("accepts a folder with index.html, quoted or as a file:// URL", () => {
    const dir = path.join(tmp, "plain");
    expect(inspectLocalPath(`"${dir}"`)).toMatchObject({ root: dir, entry: "index.html" });
    expect(inspectLocalPath(pathToFileURL(dir).href).root).toBe(dir);
  });

  it("accepts a single html file", () => {
    expect(inspectLocalPath(path.join(tmp, "plain", "about.html"))).toMatchObject({ root: path.join(tmp, "plain"), entry: "about.html" });
  });

  it("switches to the build folder of an un-built project", () => {
    const r = inspectLocalPath(path.join(tmp, "vite"));
    expect(r.root).toBe(path.join(tmp, "vite", "dist"));
    expect(r.note).toContain("dist");
  });

  it("explains what to do for un-built source, missing paths and source-only folders", () => {
    expect(() => inspectLocalPath(path.join(tmp, "unbuilt"))).toThrow(/npm run build/);
    expect(() => inspectLocalPath(path.join(tmp, "missing"))).toThrow(LocalPathError);
    expect(() => inspectLocalPath(path.join(tmp, "src-only"))).toThrow(/dev server/);
    expect(() => inspectLocalPath(path.join(tmp, "secret.txt"))).toThrow(/\.html/);
  });
});

describe("sub-path builds", () => {
  it("finds a single project inside a wrapper folder and its GitHub Pages base path", () => {
    const r = inspectLocalPath(path.join(tmp, "wrapper"));
    expect(r.root).toBe(path.join(tmp, "wrapper", "my-site", "build"));
    expect(r.basePath).toBe("/my-site");
    expect(detectBasePath(path.join(tmp, "plain"), "<link href=/css/site.css>")).toBe("");
  });

  it("serves the build under its base path", async () => {
    const { url } = await openLocalSite(path.join(tmp, "wrapper"));
    expect(url).toMatch(/\/my-site\/$/);
    expect(await (await fetch(new URL("/my-site/static/js/main.js", url))).text()).toBe("console.log(1)");
  });
});

describe("local static server", () => {
  it("serves root-relative assets, 404s missing files and blocks traversal", async () => {
    const { url } = await openLocalSite(path.join(tmp, "plain"));
    const origin = new URL(url).origin;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(await (await fetch(`${origin}/css/site.css`)).text()).toBe("body{color:red}");
    expect((await fetch(`${origin}/about`)).status).toBe(200); // extensionless → about.html
    expect((await fetch(`${origin}/nope.html`)).status).toBe(404);
    expect((await fetch(`${origin}/..%2Fsecret.txt`)).status).not.toBe(200);
  });

  it("falls back to index.html for client-side routes in single-page apps", async () => {
    const { url } = await openLocalSite(path.join(tmp, "vite"));
    const res = await fetch(new URL("/projects/ai", url), { headers: { accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>Built</title>");
    expect((await fetch(new URL("/missing.js", url))).status).toBe(404);
  });

  it("reuses one server per folder and rebases old URLs onto it", async () => {
    const a = await openLocalSite(path.join(tmp, "plain"));
    const b = await openLocalSite(path.join(tmp, "plain", "index.html"));
    expect(new URL(a.url).origin).toBe(new URL(b.url).origin);
    expect(rebase("http://127.0.0.1:1111/about?x=1", "http://127.0.0.1:2222")).toBe("http://127.0.0.1:2222/about?x=1");
  });
});
