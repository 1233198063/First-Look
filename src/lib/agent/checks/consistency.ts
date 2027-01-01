import type { Device, Issue } from "../../types";
import type { DomSnapshot, SnapshotElement } from "../inpage";
import { makeIssue, target } from "./util";

export function parseRgb(css: string): [number, number, number, number] | null {
  const m = css.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4]?.endsWith("%")) a /= 100;
  return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}

export const toHex = ([r, g, b]: number[]) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

function lab([r, g, b]: number[]): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const fy = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const fz = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: number[], b: number[]): number {
  const la = lab(a), lb = lab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

const primaryFamily = (ff: string) => ff.split(",")[0].trim().replace(/^["']|["']$/g, "");
const isText = (e: SnapshotElement) => e.text.length >= 2;

/** Button-like: native buttons, or links with a filled/bordered pill shape. */
const SVG_PARTS = new Set(["rect", "circle", "ellipse", "path", "polygon", "g", "text", "line", "use"]);

/**
 * Button-like: filled or padded buttons and pill links that read as calls to action. Skips
 * off-screen skip links, SVG hit areas and unpadded text/icon buttons.
 */
function isButtonLike(e: SnapshotElement): boolean {
  if (!e.interactive || e.inlineInText || SVG_PARTS.has(e.tag)) return false;
  if (e.box.x + e.box.w <= 0 || e.box.y + e.box.h <= 0 || e.box.w <= 2 || e.box.h <= 2) return false;
  const bg = parseRgb(e.bg);
  const hasFill = !!bg && bg[3] > 0.1;
  const padded = /^\s*([4-9]|\d{2,})(\.\d+)?px/.test(e.pad);
  if (e.tag === "button" || e.role === "button") return (hasFill || padded) && !!(e.name || e.text);
  return e.tag === "a" && hasFill && padded && e.box.h >= 28 && e.box.h <= 72;
}

function examples(list: SnapshotElement[], device: Device, n: number, css: (e: SnapshotElement) => Record<string, string>) {
  return list.slice(0, n).map((e) => target(e.sel, e.label, device, e.box, css(e)));
}

export function consistencyChecks(runId: string, pageKey: string, device: Device, snap: DomSnapshot): Issue[] {
  const out: Issue[] = [];
  const text = snap.elements.filter(isText);

  // Font families
  const families = new Map<string, SnapshotElement[]>();
  for (const e of text) {
    const fam = primaryFamily(e.ff);
    families.set(fam, [...(families.get(fam) ?? []), e]);
  }
  if (families.size > 3) {
    const sorted = [...families.entries()].sort((a, b) => b[1].length - a[1].length);
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/font-families", severity: families.size > 4 ? "medium" : "low", confidence: "verified",
        title: `The page uses ${families.size} different font families.`,
        description: "More than two or three typefaces weakens the visual identity and makes the hierarchy harder to read.",
        suggestion: "Pick one family for headings and one for body text (plus a monospace for code if needed) and define them as CSS variables.",
        evidence: sorted.map(([f, els]) => `${f}: ${els.length} elements`),
        devices: [device],
        targets: sorted.slice(2).flatMap(([, els]) => examples(els, device, 2, (e) => ({ "font-family": e.ff }))).slice(0, 6),
      }),
    );
  }

  // Type scale
  const sizes = new Map<number, SnapshotElement[]>();
  for (const e of text) {
    const s = Math.round(e.fs * 2) / 2;
    sizes.set(s, [...(sizes.get(s) ?? []), e]);
  }
  const sizeList = [...sizes.keys()].sort((a, b) => a - b);
  const nearSizes: [number, number][] = [];
  for (let i = 1; i < sizeList.length; i++) {
    if (sizeList[i] - sizeList[i - 1] <= 1 && sizeList[i] < 24) nearSizes.push([sizeList[i - 1], sizeList[i]]);
  }
  if (sizeList.length > 8 || nearSizes.length >= 2) {
    const rare = nearSizes.flatMap(([a, b]) => ((sizes.get(a)!.length < sizes.get(b)!.length ? sizes.get(a) : sizes.get(b)) ?? []));
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/type-scale", severity: sizeList.length > 10 ? "medium" : "low", confidence: "verified",
        title: `Text uses ${sizeList.length} font sizes${nearSizes.length ? `, including ${nearSizes.length} near-duplicate pairs` : ""}.`,
        description: "Sizes that differ by 1px look like mistakes rather than intentional hierarchy steps.",
        suggestion: "Adopt a modular type scale (e.g. 12 / 14 / 16 / 20 / 24 / 32 / 48) and map every text style to one step.",
        evidence: [`Sizes: ${sizeList.map((s) => `${s}px`).join(", ")}`, ...nearSizes.map(([a, b]) => `Near-duplicate: ${a}px vs ${b}px`)],
        devices: [device],
        targets: examples(rare, device, 6, (e) => ({ "font-size": `${e.fs}px` })),
      }),
    );
  }

  // Text colours
  const colors = new Map<string, { rgb: number[]; els: SnapshotElement[] }>();
  for (const e of text) {
    const c = parseRgb(e.color);
    if (!c || c[3] < 0.5) continue;
    const hex = toHex(c);
    const entry = colors.get(hex) ?? { rgb: c.slice(0, 3), els: [] };
    entry.els.push(e);
    colors.set(hex, entry);
  }
  const colorEntries = [...colors.entries()];
  const nearPairs: { a: string; b: string; d: number; rare: SnapshotElement[] }[] = [];
  for (let i = 0; i < colorEntries.length; i++) {
    for (let j = i + 1; j < colorEntries.length; j++) {
      const d = deltaE(colorEntries[i][1].rgb, colorEntries[j][1].rgb);
      if (d > 0 && d < 5) {
        const [ea, eb] = [colorEntries[i][1], colorEntries[j][1]];
        nearPairs.push({ a: colorEntries[i][0], b: colorEntries[j][0], d, rare: ea.els.length < eb.els.length ? ea.els : eb.els });
      }
    }
  }
  if (nearPairs.length) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/near-duplicate-colors", severity: nearPairs.length > 2 ? "medium" : "low", confidence: "verified",
        title: `${nearPairs.length} pair${nearPairs.length > 1 ? "s" : ""} of text colors are almost, but not exactly, the same.`,
        description: "Near-identical colours (ΔE < 5) are usually hard-coded one-offs that should come from a single design token.",
        suggestion: "Replace the one-off values with shared colour tokens (e.g. --text-primary, --text-muted).",
        evidence: nearPairs.slice(0, 6).map((p) => `${p.a} ≈ ${p.b} (ΔE ${p.d.toFixed(1)})`),
        devices: [device],
        targets: nearPairs.flatMap((p) => examples(p.rare, device, 2, (e) => ({ color: toHex(parseRgb(e.color)!) }))).slice(0, 6),
      }),
    );
  }
  if (colors.size > 8) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/color-count", severity: "low", confidence: "verified",
        title: `Text is set in ${colors.size} distinct colors.`,
        description: "A palette this wide makes it harder for users to learn what colour means (link, muted, accent).",
        suggestion: "Limit text to ~3–5 semantic colours: primary, secondary/muted, accent/link, and status colours.",
        evidence: colorEntries.sort((a, b) => b[1].els.length - a[1].els.length).slice(0, 10).map(([hex, v]) => `${hex}: ${v.els.length} elements`),
        devices: [device], targets: [],
      }),
    );
  }

  // Button styles
  const buttons = snap.elements.filter(isButtonLike);
  const variants = new Map<string, SnapshotElement[]>();
  for (const b of buttons) {
    const padV = b.pad.split(" ")[0];
    const key = `radius ${b.radius} · ${Math.round(b.fs)}px · padding ${padV}`;
    variants.set(key, [...(variants.get(key) ?? []), b]);
  }
  if (variants.size > 2) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/button-variants", severity: variants.size > 3 ? "medium" : "low", confidence: "verified",
        title: `Buttons use ${variants.size} different shape and size combinations.`,
        description: "Primary actions should share one shape, radius and size so users recognise them instantly.",
        suggestion: "Define one primary and one secondary button component and reuse them for every call to action.",
        evidence: [...variants.entries()].map(([k, v]) => `${k} — ${v.length}× (${v[0].label})`),
        devices: [device],
        targets: [...variants.values()].map((v) => v[0]).slice(0, 6).map((e) => target(e.sel, e.label, device, e.box, { "border-radius": e.radius, "font-size": `${e.fs}px`, padding: e.pad })),
      }),
    );
  }

  // Spacing grid
  const values = new Set<number>();
  for (const e of snap.elements) {
    for (const part of `${e.pad} ${e.mar}`.split(/\s+/)) {
      const v = parseFloat(part);
      if (v > 0 && v < 200) values.add(Math.round(v));
    }
  }
  const offGrid = [...values].filter((v) => v % 4 !== 0 && v > 2).sort((a, b) => a - b);
  if (values.size >= 6 && offGrid.length / values.size > 0.35) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "consistency", rule: "consistency/spacing-grid", severity: "low", confidence: "verified",
        title: `${offGrid.length} of ${values.size} spacing values fall off a 4px grid.`,
        description: "Ad-hoc spacing (13px, 22px, 37px…) makes rhythm between sections feel uneven.",
        suggestion: "Use a spacing scale (4, 8, 12, 16, 24, 32, 48, 64) exposed as tokens or Tailwind spacing utilities.",
        evidence: [`Off-grid values: ${offGrid.slice(0, 14).map((v) => `${v}px`).join(", ")}`],
        devices: [device], targets: [],
      }),
    );
  }

  return out;
}
