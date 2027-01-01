import { describe, expect, it } from "vitest";
import { boxSum, computeSaliency, integral } from "@/lib/agent/saliency";

function canvas(w: number, h: number, bg: [number, number, number]) {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) rgb.set(bg, i * 3);
  return rgb;
}
function rect(rgb: Uint8Array, w: number, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.set(c, (y * w + x) * 3);
}

describe("saliency", () => {
  it("ranks a saturated patch above flat background", () => {
    const w = 120, h = 80;
    const rgb = canvas(w, h, [245, 245, 245]);
    rect(rgb, w, 80, 30, 100, 50, [255, 40, 100]);
    const { map } = computeSaliency(rgb, w, h, { scale: 4, viewportHeight: 1000, noPrior: true });
    const s = integral(map, w, h);
    const patch = boxSum(s, w, h, 80, 30, 100, 50) / 400;
    const corner = boxSum(s, w, h, 0, 0, 20, 20) / 400;
    expect(patch).toBeGreaterThan(corner * 5);
  });

  it("applies a fold prior that favours the first screen", () => {
    const w = 60, h = 400;
    const rgb = canvas(w, h, [250, 250, 250]);
    rect(rgb, w, 20, 20, 40, 40, [0, 0, 0]);
    rect(rgb, w, 20, 340, 40, 360, [0, 0, 0]);
    const { map } = computeSaliency(rgb, w, h, { scale: 4, viewportHeight: 400 });
    const s = integral(map, w, h);
    expect(boxSum(s, w, h, 20, 20, 40, 40)).toBeGreaterThan(boxSum(s, w, h, 20, 340, 40, 360) * 1.5);
  });

  it("integral box sums match brute force", () => {
    const w = 7, h = 5;
    const m = Float32Array.from({ length: w * h }, (_, i) => (i % 3) + 0.5);
    const s = integral(m, w, h);
    let brute = 0;
    for (let y = 1; y < 4; y++) for (let x = 2; x < 6; x++) brute += m[y * w + x];
    expect(boxSum(s, w, h, 2, 1, 6, 4)).toBeCloseTo(brute, 5);
  });
});
