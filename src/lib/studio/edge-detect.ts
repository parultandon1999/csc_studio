/**
 * Fast client-side document corner auto-detection (Sobel edge + quadrant extremes).
 * Returns normalized corners [TL, TR, BR, BL] in [0..1] image space.
 */

import type { Point } from "./types";

export function detectDocumentCorners(
  img: HTMLImageElement | HTMLCanvasElement,
): [Point, Point, Point, Point] {
  const fallback: [Point, Point, Point, Point] = [
    { x: 0.06, y: 0.06 },
    { x: 0.94, y: 0.06 },
    { x: 0.94, y: 0.94 },
    { x: 0.06, y: 0.94 },
  ];

  const maxSide = 192;
  const sw = img.width || 1;
  const sh = img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(24, Math.round(sw * scale));
  const h = Math.max(24, Math.round(sh * scale));

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return fallback;
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  // Grayscale buffer
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
  }

  // Edge magnitude (Sobel-like 3x3)
  const edges = new Float32Array(w * h);
  let maxEdge = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1] +
        gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1];
      const gy =
        -gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1] +
        gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1];
      const mag = Math.hypot(gx, gy);
      edges[i] = mag;
      if (mag > maxEdge) maxEdge = mag;
    }
  }

  if (maxEdge < 25) return fallback;
  const thresh = maxEdge * 0.3;

  // Find extremal strong edge points (sum = x+y for TL/BR, diff = x-y for TR/BL)
  let tl: Point = { x: 0, y: 0 };
  let tr: Point = { x: w - 1, y: 0 };
  let br: Point = { x: w - 1, y: h - 1 };
  let bl: Point = { x: 0, y: h - 1 };
  let minSum = Infinity;
  let maxSum = -Infinity;
  let maxDiff = -Infinity;
  let minDiff = Infinity;
  let hits = 0;

  const padX = Math.max(2, Math.floor(w * 0.02));
  const padY = Math.max(2, Math.floor(h * 0.02));

  for (let y = padY; y < h - padY; y++) {
    for (let x = padX; x < w - padX; x++) {
      if (edges[y * w + x] < thresh) continue;
      hits++;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = { x, y };
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = { x, y };
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = { x, y };
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = { x, y };
      }
    }
  }

  if (hits < 20) return fallback;

  const norm = (p: Point): Point => ({
    x: Math.max(0.01, Math.min(0.99, p.x / w)),
    y: Math.max(0.01, Math.min(0.99, p.y / h)),
  });

  const nTL = norm(tl);
  const nTR = norm(tr);
  const nBR = norm(br);
  const nBL = norm(bl);

  // Sanity check: quad must span a reasonable chunk of the image
  const quadW = Math.min(nTR.x, nBR.x) - Math.max(nTL.x, nBL.x);
  const quadH = Math.min(nBL.y, nBR.y) - Math.max(nTL.y, nTR.y);
  if (quadW < 0.25 || quadH < 0.25) return fallback;

  return [nTL, nTR, nBR, nBL];
}
