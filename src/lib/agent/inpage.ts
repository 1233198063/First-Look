/**
 * Scripts evaluated inside the reviewed page. They are kept as plain JS source strings
 * (not TS functions) so bundler/transpiler helpers never leak into the browser context.
 */

export interface SnapshotElement {
  i: number;
  tag: string;
  sel: string;
  label: string;
  box: { x: number; y: number; w: number; h: number };
  text: string;
  name: string;
  fs: number;
  ff: string;
  fw: number;
  color: string;
  bg: string;
  bgImage: boolean;
  radius: string;
  pad: string;
  mar: string;
  lh: string;
  role: string;
  interactive: boolean;
  href?: string;
  heading: number;
  img: boolean;
  inlineInText: boolean;
  parent: number;
}

export interface OverflowElement {
  sel: string;
  label: string;
  box: { x: number; y: number; w: number; h: number };
  right: number;
  css: Record<string, string>;
}

export interface DomSnapshot {
  url: string;
  title: string;
  lang: string;
  hasViewportMeta: boolean;
  viewport: { width: number; height: number };
  scrollWidth: number;
  scrollHeight: number;
  elements: SnapshotElement[];
  overflow: OverflowElement[];
}

const HELPERS = String.raw`
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&"));
  const goodClass = (c) => /^[a-zA-Z_-][\w-]*$/.test(c) && !/^(js-|is-|has-)/.test(c);
  const shortLabel = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + el.id;
    const cls = [...el.classList].filter(goodClass).slice(0, 2);
    return cls.length ? tag + "." + cls.join(".") : tag;
  };
  const uniqueSelector = (el) => {
    if (el.id && document.querySelectorAll("#" + esc(el.id)).length === 1) return "#" + esc(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur.id && document.querySelectorAll("#" + esc(cur.id)).length === 1) { parts.unshift("#" + esc(cur.id)); break; }
      let part = cur.tagName.toLowerCase();
      const cls = [...cur.classList].filter(goodClass).slice(0, 2);
      if (cls.length) part += "." + cls.map(esc).join(".");
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(cur) + 1) + ")";
      }
      parts.unshift(part);
      const sel = parts.join(" > ");
      try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) {}
      cur = parent;
    }
    return parts.join(" > ");
  };
  const isVisible = (el, cs) => {
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
    if (parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const ownText = (el) => {
    let t = "";
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.textContent;
    return t.replace(/\s+/g, " ").trim();
  };
  const accName = (el) =>
    (el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || el.innerText || el.value || "")
      .replace(/\s+/g, " ").trim().slice(0, 120);
  const INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [onclick]';
`;

/** Full DOM snapshot: visible elements with page-coordinate boxes, styles and root-cause overflow elements. */
export const SNAPSHOT_SCRIPT = String.raw`(() => {
  ${HELPERS}
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const sx = window.scrollX, sy = window.scrollY;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "BR", "PATH", "G", "DEFS", "USE", "LINEARGRADIENT", "STOP", "CLIPPATH", "MASK", "SYMBOL"]);
  const all = [...document.body.querySelectorAll("*")];
  const index = new Map();
  const elements = [];
  for (const el of all) {
    if (elements.length >= 3000) break;
    if (SKIP.has(el.tagName.toUpperCase())) continue;
    const cs = getComputedStyle(el);
    if (!isVisible(el, cs)) continue;
    const r = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const heading = /^h[1-6]$/.test(tag) ? Number(tag[1]) : (el.getAttribute("role") === "heading" ? Number(el.getAttribute("aria-level") || 2) : 0);
    const interactive = el.matches(INTERACTIVE);
    let p = el.parentElement, parentIdx = -1;
    while (p && parentIdx < 0) { if (index.has(p)) parentIdx = index.get(p); p = p.parentElement; }
    const parentTag = el.parentElement ? el.parentElement.tagName : "";
    const i = elements.length;
    index.set(el, i);
    elements.push({
      i, tag,
      sel: uniqueSelector(el),
      label: shortLabel(el),
      box: { x: Math.round(r.left + sx), y: Math.round(r.top + sy), w: Math.round(r.width), h: Math.round(r.height) },
      text: ownText(el).slice(0, 160),
      name: interactive || tag === "img" ? accName(el) : "",
      fs: parseFloat(cs.fontSize) || 0,
      ff: cs.fontFamily,
      fw: Number(cs.fontWeight) || 400,
      color: cs.color,
      bg: cs.backgroundColor,
      bgImage: cs.backgroundImage !== "none" && /(url|gradient)\(/.test(cs.backgroundImage),
      radius: cs.borderRadius,
      pad: cs.padding,
      mar: cs.margin,
      lh: cs.lineHeight,
      role: el.getAttribute("role") || "",
      interactive,
      href: el.getAttribute("href") || undefined,
      heading,
      img: tag === "img" || tag === "picture" || tag === "video" || tag === "canvas" || (tag === "svg" && r.width * r.height > 2500),
      inlineInText: tag === "a" && /^(P|LI|SPAN|TD|DD|LABEL|SMALL|EM|STRONG)$/.test(parentTag) && cs.display === "inline",
      parent: parentIdx,
    });
  }

  // Root-cause horizontal overflow: element pokes past the viewport, is not clipped by a
  // scrolling/hidden ancestor, and its parent does not itself overflow.
  const overflow = [];
  const limit = vw + 1;
  const clippedByAncestor = (el) => {
    let a = el.parentElement;
    while (a && a !== document.body && a !== document.documentElement) {
      const cs = getComputedStyle(a);
      if (/(hidden|clip|auto|scroll)/.test(cs.overflowX) && a.getBoundingClientRect().right <= limit) return true;
      if (cs.position === "fixed" && a.getBoundingClientRect().left >= vw) return true;
      a = a.parentElement;
    }
    return false;
  };
  for (const el of all) {
    if (SKIP.has(el.tagName.toUpperCase())) continue;
    const r = el.getBoundingClientRect();
    if (r.right + sx <= limit || r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (!isVisible(el, cs) || cs.position === "fixed" || r.left + sx >= vw) continue;
    const parent = el.parentElement;
    if (parent && parent !== document.body && parent.getBoundingClientRect().right + sx > limit) continue;
    if (clippedByAncestor(el)) continue;
    overflow.push({
      sel: uniqueSelector(el),
      label: shortLabel(el),
      box: { x: Math.round(r.left + sx), y: Math.round(r.top + sy), w: Math.round(r.width), h: Math.round(r.height) },
      right: Math.round(r.right + sx),
      css: {
        display: cs.display, width: cs.width, "min-width": cs.minWidth, "max-width": cs.maxWidth,
        padding: cs.padding, margin: cs.margin, "box-sizing": cs.boxSizing, "flex-shrink": cs.flexShrink,
        "white-space": cs.whiteSpace, position: cs.position,
      },
    });
    if (overflow.length >= 20) break;
  }

  return {
    url: location.href,
    title: document.title,
    lang: document.documentElement.lang || "",
    hasViewportMeta: !!document.querySelector('meta[name="viewport"]'),
    viewport: { width: vw, height: vh },
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    elements,
    overflow,
  };
})()`;

export interface InteractiveElement {
  id: number;
  tag: string;
  role: string;
  name: string;
  href?: string;
  inViewport: boolean;
  box: { x: number; y: number; w: number; h: number };
}

/** Tags interactive elements with data-fl-id so the task agent can address them. Boxes are viewport-relative. */
export const MARK_INTERACTIVE_SCRIPT = String.raw`(() => {
  ${HELPERS}
  document.querySelectorAll("[data-fl-id]").forEach((el) => el.removeAttribute("data-fl-id"));
  const vh = window.innerHeight, vw = window.innerWidth;
  const out = [];
  let id = 1;
  for (const el of document.querySelectorAll(INTERACTIVE)) {
    const cs = getComputedStyle(el);
    if (!isVisible(el, cs)) continue;
    const r = el.getBoundingClientRect();
    el.setAttribute("data-fl-id", String(id));
    out.push({
      id, tag: el.tagName.toLowerCase(), role: el.getAttribute("role") || "",
      name: accName(el) || (el.querySelector("svg title") ? el.querySelector("svg title").textContent.trim() : ""),
      href: el.getAttribute("href") || undefined,
      inViewport: r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw,
      box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    });
    id++;
    if (out.length >= 150) break;
  }
  return out;
})()`;

/** Resolves selectors (from axe results) to page-coordinate boxes and a short label. */
export const RESOLVE_SELECTORS_SCRIPT = (selectors: string[]) => String.raw`(() => {
  ${HELPERS}
  const sels = ${JSON.stringify(selectors)};
  return sels.map((s) => {
    let el = null;
    try { el = document.querySelector(s); } catch (e) {}
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { sel: s, label: shortLabel(el), box: { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) } };
  });
})()`;
