/**
 * Export helpers: target-KB JPEG compression (for SSC, UPSC, PAN, Passport portals)
 * and direct clipboard image copy.
 */

export interface CompressedJpegResult {
  blob: Blob;
  bytes: number;
  quality: number;
  width: number;
  height: number;
  hitTarget: boolean;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode image"));
      },
      mime,
      quality,
    );
  });
}

function flattenOnWhite(source: HTMLCanvasElement, scale = 1): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = Math.max(16, Math.round(source.width * scale));
  out.height = Math.max(16, Math.round(source.height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

/**
 * Compresses a canvas into a JPEG blob under `targetKb` kilobytes.
 * First binary-searches JPEG quality (0.95 -> 0.18). If still too large,
 * progressively downscales resolution while keeping the highest quality that fits.
 */
export async function canvasToJpegTargetSize(
  source: HTMLCanvasElement,
  targetKb: number,
): Promise<CompressedJpegResult> {
  const maxBytes = Math.max(4, Math.round(targetKb * 1024));
  const scales = [1, 0.85, 0.7, 0.55, 0.42, 0.3];

  let smallestFallback: CompressedJpegResult | null = null;

  for (const scale of scales) {
    const work = flattenOnWhite(source, scale);
    // Quick check at high quality first
    const highBlob = await canvasToBlob(work, "image/jpeg", 0.94);
    if (highBlob.size <= maxBytes) {
      return {
        blob: highBlob,
        bytes: highBlob.size,
        quality: 0.94,
        width: work.width,
        height: work.height,
        hitTarget: true,
      };
    }

    // Binary search quality between 0.18 and 0.92
    let lo = 0.18;
    let hi = 0.92;
    let bestBlob: Blob | null = null;
    let bestQ = lo;

    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      const b = await canvasToBlob(work, "image/jpeg", mid);
      if (b.size <= maxBytes) {
        bestBlob = b;
        bestQ = mid;
        lo = mid;
      } else {
        hi = mid;
      }
      if (!smallestFallback || b.size < smallestFallback.bytes) {
        smallestFallback = {
          blob: b,
          bytes: b.size,
          quality: mid,
          width: work.width,
          height: work.height,
          hitTarget: b.size <= maxBytes,
        };
      }
    }

    if (bestBlob) {
      return {
        blob: bestBlob,
        bytes: bestBlob.size,
        quality: bestQ,
        width: work.width,
        height: work.height,
        hitTarget: true,
      };
    }
  }

  return smallestFallback!;
}

/** Encode a canvas to a standard white-backed JPEG blob at a fixed quality (0..1). */
export async function canvasToJpegBlob(source: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  const work = flattenOnWhite(source, 1);
  return canvasToBlob(work, "image/jpeg", Math.max(0.1, Math.min(1, quality)));
}

/** Copy a canvas image as PNG to the system clipboard (for pasting into WhatsApp Web / portals). */
export async function copyCanvasToClipboard(source: HTMLCanvasElement): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    return false;
  }
  const blob = await canvasToBlob(source, "image/png");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
