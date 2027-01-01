/**
 * Predicted visual attention (bottom-up saliency).
 *
 * A lightweight Itti/Koch-style model: per-pixel CIELab colour, multi-scale
 * centre-surround contrast, plus a position prior that reflects how attention
 * decays below the fold and favours the left/centre reading area. This is a
 * *prediction* of where attention is likely to go, not eye-tracking data.
 */

export interface SaliencyResult {
  map: Float32Array;
  width: number;
  height: number;
  /** CSS pixels per map pixel */
  scale: number;
  clutter: number;
}

export interface SaliencyOptions {
  /** CSS pixels per map pixel */
  scale: number;
  /** Viewport height in CSS px — used for the fold prior and clutter window */
  viewportHeight: number;
  /** Disable the position prior (pure bottom-up saliency) */
  noPrior?: boolean;
}

export function mapScaleFor(cssWidth: number): number {
  const target = Math.min(360, Math.max(120, Math.round(cssWidth / 4)));
  return cssWidth / target;
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

const LIN = new Float32Array(256).map((_, i) => srgbToLinear(i));
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

/** RGB (3 channels, interleaved) → L, a, b planes. */
export function rgbToLab(rgb: Uint8Array, w: number, h: number, channels = 3) {
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = LIN[rgb[i * channels]];
    const g = LIN[rgb[i * channels + 1]];
    const b = LIN[rgb[i * channels + 2]];
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const fx = f(x), fy = f(y), fz = f(z);
    L[i] = 116 * fy - 16;
    A[i] = 500 * (fx - fy);
    B[i] = 200 * (fy - fz);
  }
  return { L, A, B };
}

/** One-dimensional running-sum box blur along rows then columns, edges clamped. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Gaussian approximated by three box blurs. */
export function gaussian(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma < 0.5) return src.slice();
  const r = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma) / 3 + 1) / 2));
  return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
}

function normalizeInPlace(m: Float32Array): Float32Array {
  let max = 0;
  for (let i = 0; i < m.length; i++) if (m[i] > max) max = m[i];
  if (max > 0) for (let i = 0; i < m.length; i++) m[i] /= max;
  return m;
}

/** Itti-style map promotion: maps with a few strong peaks count more than uniformly busy maps. */
function promote(m: Float32Array): Float32Array {
  normalizeInPlace(m);
  let sum = 0;
  for (let i = 0; i < m.length; i++) sum += m[i];
  const mean = sum / m.length;
  const weight = (1 - mean) * (1 - mean);
  for (let i = 0; i < m.length; i++) m[i] *= weight;
  return m;
}

export function computeSaliency(rgb: Uint8Array, w: number, h: number, opts: SaliencyOptions, channels = 3): SaliencyResult {
  const { L, A, B } = rgbToLab(rgb, w, h, channels);
  const px = (css: number) => css / opts.scale;
  const centre = [gaussian(L, w, h, px(4)), gaussian(A, w, h, px(4)), gaussian(B, w, h, px(4))];
  const sal = new Float32Array(w * h);

  for (const surroundCss of [28, 90, 260]) {
    const s = px(surroundCss);
    const sL = gaussian(L, w, h, s);
    const sA = gaussian(A, w, h, s);
    const sB = gaussian(B, w, h, s);
    const lum = new Float32Array(w * h);
    const col = new Float32Array(w * h);
    for (let i = 0; i < sal.length; i++) {
      lum[i] = Math.abs(centre[0][i] - sL[i]);
      const da = centre[1][i] - sA[i];
      const db = centre[2][i] - sB[i];
      col[i] = Math.sqrt(da * da + db * db) * 1.4;
    }
    promote(lum);
    promote(col);
    for (let i = 0; i < sal.length; i++) sal[i] += lum[i] + col[i];
  }

  let smooth = gaussian(sal, w, h, px(10));

  if (!opts.noPrior) {
    const vh = px(opts.viewportHeight);
    for (let y = 0; y < h; y++) {
      const fold = Math.max(0.12, Math.exp(-Math.max(0, y - vh * 0.35) / (1.6 * vh)));
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const horizontal = 1 - 0.3 * Math.abs(nx - 0.42);
        smooth[y * w + x] *= fold * horizontal;
      }
    }
  }
  smooth = normalizeInPlace(smooth);
  // Mild gamma so peaks stand out in the overlay.
  for (let i = 0; i < smooth.length; i++) smooth[i] = Math.pow(smooth[i], 1.3);

  return { map: smooth, width: w, height: h, scale: opts.scale, clutter: clutterScore(L, w, h, Math.min(h, Math.round(px(opts.viewportHeight)))) };
}

/** Fraction of first-viewport pixels sitting on a strong luminance edge — a proxy for visual clutter. */
export function clutterScore(L: Float32Array, w: number, h: number, rows: number): number {
  let edges = 0;
  let total = 0;
  for (let y = 1; y < Math.min(h - 1, rows); y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = L[i + 1] - L[i - 1];
      const gy = L[i + w] - L[i - w];
      if (Math.sqrt(gx * gx + gy * gy) > 18) edges++;
      total++;
    }
  }
  return total ? edges / total : 0;
}

/** Summed-area table for O(1) box sums over the saliency map. */
export function integral(map: Float32Array, w: number, h: number): Float64Array {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += map[y * w + x];
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row;
    }
  }
  return s;
}

export function boxSum(s: Float64Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): number {
  const cx0 = Math.max(0, Math.min(w, Math.floor(x0)));
  const cy0 = Math.max(0, Math.min(h, Math.floor(y0)));
  const cx1 = Math.max(0, Math.min(w, Math.ceil(x1)));
  const cy1 = Math.max(0, Math.min(h, Math.ceil(y1)));
  if (cx1 <= cx0 || cy1 <= cy0) return 0;
  const W = w + 1;
  return s[cy1 * W + cx1] - s[cy0 * W + cx1] - s[cy1 * W + cx0] + s[cy0 * W + cx0];
}

/** Heat colour ramp (blue → cyan → yellow → red) with alpha tied to intensity. */
export function heatmapRGBA(map: Float32Array): Uint8Array {
  const out = new Uint8Array(map.length * 4);
  const stops: [number, [number, number, number]][] = [
    [0, [40, 60, 255]],
    [0.35, [0, 210, 255]],
    [0.6, [255, 230, 0]],
    [1, [255, 40, 20]],
  ];
  for (let i = 0; i < map.length; i++) {
    const v = map[i];
    let k = 0;
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
    const [p0, c0] = stops[k];
    const [p1, c1] = stops[k + 1];
    const t = Math.min(1, Math.max(0, (v - p0) / (p1 - p0)));
    out[i * 4] = Math.round(c0[0] + (c1[0] - c0[0]) * t);
    out[i * 4 + 1] = Math.round(c0[1] + (c1[1] - c0[1]) * t);
    out[i * 4 + 2] = Math.round(c0[2] + (c1[2] - c0[2]) * t);
    out[i * 4 + 3] = Math.round(Math.pow(Math.min(1, Math.max(0, (v - 0.1) / 0.9)), 0.75) * 190);
  }
  return out;
}
