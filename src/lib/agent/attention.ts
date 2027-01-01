import sharp from "sharp";
import type { AttentionRegion, BBox } from "../types";
import type { DomSnapshot, SnapshotElement } from "./inpage";
import { boxSum, computeSaliency, heatmapRGBA, integral, mapScaleFor } from "./saliency";

export interface AttentionAnalysis {
  heatmapPng: Buffer;
  regions: AttentionRegion[];
  clutter: number;
  aboveFoldShare: number;
  /** Share of predicted attention per snapshot element index (first viewport candidates only) */
  scoreOf: (el: SnapshotElement) => number;
}

/** Elements that can plausibly attract a fixation on their own. */
export function isAttentionCandidate(el: SnapshotElement, viewportArea: number): boolean {
  const area = el.box.w * el.box.h;
  if (el.box.w < 14 || el.box.h < 10) return false;
  if (area > viewportArea * 0.45) return false;
  if (el.heading || el.img || el.interactive || el.bgImage) return true;
  return el.text.length >= 2 && el.fs >= 13;
}

function describe(el: SnapshotElement): string {
  const text = (el.name || el.text).slice(0, 48);
  if (el.heading) return `Heading h${el.heading}${text ? ` “${text}”` : ""}`;
  if (el.img) return `${el.tag === "svg" ? "Illustration" : "Image"}${el.name ? ` “${el.name.slice(0, 40)}”` : ` (${el.label}, no alt text)`}`;
  if (el.interactive) return `${el.tag === "button" ? "Button" : "Link"}${text ? ` “${text}”` : ""}`;
  if (el.bgImage) return `Decorative visual (${el.label})`;
  return text ? `Text “${text}”` : el.label;
}

const iou = (a: BBox, b: BBox) => {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
};
const contains = (outer: BBox, inner: BBox) =>
  inner.x >= outer.x - 2 && inner.y >= outer.y - 2 && inner.x + inner.w <= outer.x + outer.w + 2 && inner.y + inner.h <= outer.y + outer.h + 2;

export async function analyzeAttention(screenshot: Buffer, snapshot: DomSnapshot, cssWidth: number, cssHeight: number): Promise<AttentionAnalysis> {
  const scale = mapScaleFor(cssWidth);
  const w = Math.max(1, Math.round(cssWidth / scale));
  const h = Math.max(1, Math.round(cssHeight / scale));
  const { data } = await sharp(screenshot).resize(w, h, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  const vh = snapshot.viewport.height;
  const sal = computeSaliency(new Uint8Array(data.buffer, data.byteOffset, data.length), w, h, { scale, viewportHeight: vh });
  const sat = integral(sal.map, w, h);
  const total = boxSum(sat, w, h, 0, 0, w, h) || 1;
  const foldRows = Math.min(h, vh / scale);
  const aboveFoldShare = boxSum(sat, w, h, 0, 0, w, foldRows) / total;
  const foldTotal = boxSum(sat, w, h, 0, 0, w, foldRows) || 1;

  const scoreOf = (el: SnapshotElement) =>
    boxSum(sat, w, h, el.box.x / scale, el.box.y / scale, (el.box.x + el.box.w) / scale, (el.box.y + el.box.h) / scale) / foldTotal;

  const viewportArea = snapshot.viewport.width * vh;
  const scored = snapshot.elements
    .filter((el) => el.box.y < vh && isAttentionCandidate(el, viewportArea))
    .map((el) => {
      const share = scoreOf(el);
      // Rank by density with a sub-linear area term, so a small bright button can beat a big grey paragraph.
      const area = Math.max(1, el.box.w * el.box.h);
      return { el, share, rankScore: share / Math.pow(area, 0.35) };
    })
    .filter((c) => c.share > 0.004)
    .sort((a, b) => b.rankScore - a.rankScore);

  const accepted: typeof scored = [];
  for (const c of scored) {
    if (accepted.length >= 8) break;
    const clash = accepted.some((a) => iou(a.el.box, c.el.box) > 0.5 || contains(c.el.box, a.el.box) || contains(a.el.box, c.el.box));
    if (!clash) accepted.push(c);
  }

  const regions: AttentionRegion[] = accepted.map((c, idx) => ({
    rank: idx + 1,
    label: describe(c.el),
    selector: c.el.sel,
    box: c.el.box,
    share: Math.round(c.share * 1000) / 1000,
  }));

  const heatmapPng = await sharp(Buffer.from(heatmapRGBA(sal.map)), { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();

  return { heatmapPng, regions, clutter: Math.round(sal.clutter * 1000) / 1000, aboveFoldShare: Math.round(aboveFoldShare * 1000) / 1000, scoreOf };
}
