import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { DEVICE_PRESETS } from "../devices";
import type { Device } from "../types";
import { SNAPSHOT_SCRIPT, type DomSnapshot } from "./inpage";

export const MAX_CAPTURE_HEIGHT = 12000;

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({ headless: true });
}

export async function newDeviceContext(browser: Browser, device: Device): Promise<BrowserContext> {
  const preset = DEVICE_PRESETS[device];
  return browser.newContext({
    viewport: preset.viewport,
    deviceScaleFactor: 1,
    isMobile: preset.isMobile,
    hasTouch: preset.hasTouch,
    userAgent: preset.userAgent,
    ignoreHTTPSErrors: true,
  });
}

/** Navigates and settles the page: waits for network idle (best effort) and scrolls through to trigger lazy content. */
export async function openAndSettle(page: Page, url: string): Promise<{ status: number | null }> {
  const res = await page.goto(url, { waitUntil: "load", timeout: 45_000 });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await settle(page);
  return { status: res?.status() ?? null };
}

export async function settle(page: Page) {
  // Scroll like a reader: half a screen at a time, waiting for rendered frames, so lazy images and
  // IntersectionObserver-driven reveal animations fire before the full-page capture.
  await page.evaluate(`(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100))));
    const step = Math.max(200, Math.floor(window.innerHeight * 0.5));
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, ${MAX_CAPTURE_HEIGHT}); y += step) {
      // "instant" overrides a page's scroll-behavior: smooth, which would otherwise lag behind.
      window.scrollTo({ top: y, behavior: "instant" });
      await frame();
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await frame();
  })()`);
  await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => {});
  // Let entrance transitions (commonly 0.4–0.8s) finish.
  await page.waitForTimeout(900);
}

export async function snapshotDom(page: Page): Promise<DomSnapshot> {
  return (await page.evaluate(SNAPSHOT_SCRIPT)) as DomSnapshot;
}

/** Full-page screenshot capped to MAX_CAPTURE_HEIGHT, as JPEG. */
export async function fullPageScreenshot(page: Page, snapshot: DomSnapshot): Promise<{ buffer: Buffer; width: number; height: number }> {
  const width = Math.max(snapshot.viewport.width, snapshot.scrollWidth);
  const height = Math.min(snapshot.scrollHeight, MAX_CAPTURE_HEIGHT);
  const shoot = () =>
    page.screenshot({ type: "jpeg", quality: 82, fullPage: true, animations: "disabled", clip: { x: 0, y: 0, width, height } });
  // Chrome occasionally fails a capture while the page is still painting; one retry covers it.
  const buffer = await shoot().catch(async () => {
    await page.waitForTimeout(500);
    return shoot();
  });
  return { buffer, width, height };
}

/** Same-origin page links discovered from a snapshot (hash and query stripped). */
export function discoverPages(snapshot: DomSnapshot, startUrl: string, max: number): string[] {
  const start = new URL(startUrl);
  const seen = new Set<string>([normalize(start)]);
  const found: { url: string; depth: number; order: number }[] = [];
  for (const el of snapshot.elements) {
    if (el.tag !== "a" || !el.href) continue;
    let u: URL;
    try {
      u = new URL(el.href, snapshot.url);
    } catch {
      continue;
    }
    if (u.origin !== start.origin || !/^https?:$/.test(u.protocol)) continue;
    if (/\.(pdf|png|jpe?g|gif|svg|zip|docx?)$/i.test(u.pathname)) continue;
    const key = normalize(u);
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ url: key, depth: u.pathname.split("/").filter(Boolean).length + hashRoute(u).split("/").filter(Boolean).length, order: found.length });
  }
  // Prefer top-level sections (/projects, /about) over deep detail pages.
  return found.sort((a, b) => a.depth - b.depth || a.order - b.order).slice(0, max).map((f) => f.url);
}

/** "#/work/ai-crm" or "#!/work" — a client-side route, unlike a plain in-page anchor such as "#about". */
function hashRoute(u: URL): string {
  return /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, "") : "";
}

function normalize(u: URL): string {
  const route = hashRoute(u);
  return `${u.origin}${u.pathname.replace(/\/index\.html?$/, "/")}${route ? `#${route}` : ""}`;
}

/** Stable key for a page relative to the run's start URL, so v1/v2 of a site line up in comparisons. */
export function pageKey(url: string, startUrl: string): string {
  if (normalize(new URL(url)) === normalize(new URL(startUrl))) return "home";
  const base = new URL(startUrl);
  const baseDir = /\.[a-z0-9]+$/i.test(base.pathname)
    ? base.pathname.replace(/[^/]*$/, "")
    : base.pathname.endsWith("/")
      ? base.pathname
      : base.pathname + "/";
  const u = new URL(url);
  const p = u.pathname;
  const rel = (p.startsWith(baseDir) ? p.slice(baseDir.length) : p.replace(/^\//, "")).replace(/\/+$/, "").replace(/\.html?$/, "");
  const route = hashRoute(u).replace(/^\/+|\/+$/g, "");
  return [rel, route].filter(Boolean).join("/") || "home";
}
