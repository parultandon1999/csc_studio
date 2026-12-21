/**
 * Pure TypeScript 4-corner perspective deskew (projective homography + bilinear sampling).
 * Used to flatten tilted phone captures of Aadhaar, PAN, marksheets, and receipts.
 */

import type { Point } from "./types";

/** Solve an 8x8 linear system A * x = b via Gaussian elimination with partial pivoting. */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const v = Math.abs(M[row][col]);
      if (v > maxVal) {
        maxVal = v;
        pivot = row;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }

    const diag = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= diag;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Compute 3x3 homography mapping destination quad (dst) -> source quad (src).
 * Corners order: [topLeft, topRight, bottomRight, bottomLeft].
 */
function computeHomography(dst: Point[], src: Point[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinear8(A, b);
  if (!h) return null;
  return [...h, 1];
}

function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Recommend natural output rectangle dimensions from the 4 selected corners. */
export function computeDeskewSize(corners: [Point, Point, Point, Point], maxDim = 2048): { width: number; height: number } {
  const [tl, tr, br, bl] = corners;
  const widthTop = dist(tl, tr);
  const widthBottom = dist(bl, br);
  const heightLeft = dist(tl, bl);
  const heightRight = dist(tr, br);

  let w = Math.max(64, Math.round((widthTop + widthBottom) / 2));
  let h = Math.max(64, Math.round((heightLeft + heightRight) / 2));

  const scale = Math.min(1, maxDim / Math.max(w, h));
  w = Math.max(64, Math.round(w * scale));
  h = Math.max(64, Math.round(h * scale));
  return { width: w, height: h };
}

/**
 * Warp the selected quadrilateral [tl, tr, br, bl] (in image pixel coordinates)
 * into a flat rectangular HTMLCanvasElement using bilinear interpolation.
 */
export function warpPerspective(
  img: HTMLImageElement | HTMLCanvasElement,
  corners: [Point, Point, Point, Point],
): HTMLCanvasElement {
  const srcW = img.width;
  const srcH = img.height;
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!sctx) throw new Error("Failed to read source pixels");
  sctx.drawImage(img, 0, 0);
  const srcData = sctx.getImageData(0, 0, srcW, srcH).data;

  const { width: outW, height: outH } = computeDeskewSize(corners);
  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = outW;
  dstCanvas.height = outH;
  const dctx = dstCanvas.getContext("2d");
  if (!dctx) throw new Error("Failed to create output canvas");

  const dstCorners: Point[] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const H = computeHomography(dstCorners, corners);
  if (!H) throw new Error("Corners are too close or collinear to straighten");

  const outImg = dctx.createImageData(outW, outH);
  const out = outImg.data;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + h8;
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;

      const di = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= srcW - 1 || sy >= srcH - 1) {
        out[di] = 255;
        out[di + 1] = 255;
        out[di + 2] = 255;
        out[di + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      out[di] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      out[di + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
      out[di + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
      out[di + 3] = srcData[i00 + 3] * w00 + srcData[i10 + 3] * w10 + srcData[i01 + 3] * w01 + srcData[i11 + 3] * w11;
    }
  }

  dctx.putImageData(outImg, 0, 0);
  return dstCanvas;
}
