import { toast } from "sonner";
import { persistRecentColors, persistShop, persistTheme, useStudio } from "./store";
import {
  resolvePaper,
  PRESETS,
  cmLabel,
  formatSize,
  mmToPx,
  pxToMm,
  pxToCm,
} from "./presets";
import { GUIDE_PRESETS } from "./guide-presets";
import { detectFace, initializeFaceDetector } from "./face-detection";
import { clearWorkspaceSnapshot, loadWorkspaceSnapshot, saveWorkspaceSnapshot } from "./persistence";
import { canvasToPdfBlob, downloadBlob, shareOrDownloadBlob } from "./pdf-export";
import { canvasToJpegBlob, canvasToJpegTargetSize, copyCanvasToClipboard, formatBytes } from "./export-utils";
import { createZipBlob } from "./zip";
import { renderSuitOverlayImage, type SuitOverlaySpec } from "./suit-overlays";
import { pipeline, RawImage } from "@huggingface/transformers";
import type {
  Adjustments,
  BrushMode,
  CaptionState,
  FrameId,
  GuidePresetId,
  HandleHit,
  Layer,
  LayerMeta,
  PageId,
  PaperId,
  Point,
  PresetId,
  PrintPackMode,
  PrintTile,
  Rect,
  Snapshot,
  TileSource,
  ToolId,
} from "./types";
import { DEFAULT_ADJUSTMENTS } from "./types";

const MAX_HISTORY = 50;
const COALESCE_WINDOW_MS = 750;

interface HistoryEntry {
  label: string;
  timestamp: number;
  coalesceKey?: string;
  snap: Snapshot;
  images: Map<string, { current: HTMLImageElement; original: HTMLImageElement }>;
}
const MIN_SIZE = 24;
const SNAP = 10;

const MAX_EXPORT_DIM = 8192;
const MAX_EXPORT_PIXELS = 32_000_000;

interface SegmentationMask {
  data: Uint8Array | Float32Array | ArrayLike<number>;
  width: number;
  height: number;
}

type BackgroundRemovalResult = Array<{ mask?: SegmentationMask }>;
type BackgroundRemovalPipeline = (input: RawImage) => Promise<BackgroundRemovalResult>;

// Cache the background removal pipeline to avoid reloading the model
let bgRemovalPipeline: BackgroundRemovalPipeline | null = null;

async function getBackgroundRemovalPipeline(): Promise<BackgroundRemovalPipeline> {
  if (!bgRemovalPipeline) {
    const loaded = await pipeline(
      "image-segmentation",
      "Xenova/modnet",
      { dtype: "fp32" }
    );
    bgRemovalPipeline = loaded as unknown as BackgroundRemovalPipeline;
  }
  return bgRemovalPipeline;
}

function clampExportScale(baseW: number, baseH: number, desiredScale: number): { scale: number; clamped: boolean } {
  const safeBaseW = Math.max(1, baseW);
  const safeBaseH = Math.max(1, baseH);
  let scale = Math.max(0.1, desiredScale);
  let clamped = false;

  if (safeBaseW * scale > MAX_EXPORT_DIM) {
    scale = MAX_EXPORT_DIM / safeBaseW;
    clamped = true;
  }
  if (safeBaseH * scale > MAX_EXPORT_DIM) {
    scale = Math.min(scale, MAX_EXPORT_DIM / safeBaseH);
    clamped = true;
  }
  const pixels = safeBaseW * scale * safeBaseH * scale;
  if (pixels > MAX_EXPORT_PIXELS) {
    scale *= Math.sqrt(MAX_EXPORT_PIXELS / pixels);
    clamped = true;
  }
  return { scale, clamped };
}

// Generate a simple hash/key from an image element to detect if it changed
function getImageCacheKey(img: HTMLImageElement): string {
  return `${img.src.substring(0, 100)}_${img.width}x${img.height}`;
}

// Clear background removal cache for a layer (call when image is modified)
function clearBgRemovalCache(layer: Layer) {
  layer.bgRemovedCache = undefined;
  layer.bgRemovedCacheKey = undefined;
  layer.bgRawMask = undefined;
  layer.bgRawMaskKey = undefined;
}

/** Fast separable box blur on RGBA ImageData (radius in px). */
function boxBlurImageData(src: Uint8ClampedArray, w: number, h: number, radius: number): Uint8ClampedArray {
  const r = Math.max(1, Math.min(8, Math.round(radius)));
  const tmp = new Uint8ClampedArray(src.length);
  const dst = new Uint8ClampedArray(src.length);
  const diam = r * 2 + 1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) {
        const sx = Math.max(0, Math.min(w - 1, i));
        sum += src[(rowOff + sx) * 4 + c];
      }
      for (let x = 0; x < w; x++) {
        tmp[(rowOff + x) * 4 + c] = sum / diam;
        const removeX = Math.max(0, x - r);
        const addX = Math.min(w - 1, x + r + 1);
        sum += src[(rowOff + addX) * 4 + c] - src[(rowOff + removeX) * 4 + c];
      }
    }
  }

  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) {
        const sy = Math.max(0, Math.min(h - 1, i));
        sum += tmp[(sy * w + x) * 4 + c];
      }
      for (let y = 0; y < h; y++) {
        dst[(y * w + x) * 4 + c] = sum / diam;
        const removeY = Math.max(0, y - r);
        const addY = Math.min(h - 1, y + r + 1);
        sum += tmp[(addY * w + x) * 4 + c] - tmp[(removeY * w + x) * 4 + c];
      }
    }
  }

  return dst;
}

/**
 * Refine raw MODNet alpha mask using bgTolerance (5..80).
 * Lower tolerance keeps soft edges/hair; higher tolerance trims background halo.
 */
function refineMaskAlpha(rawAlpha: number, tolerance: number): number {
  const t = Math.max(0, Math.min(1, (tolerance - 5) / 75)); // 0 = strict, 1 = aggressive
  const low = t * 115;
  const high = 255 - t * 55;
  if (rawAlpha <= low) return 0;
  if (rawAlpha >= high) return 255;
  return Math.round(((rawAlpha - low) / Math.max(1, high - low)) * 255);
}

/**
 * Offline fallback: corner-seeded flood fill background removal using bgTolerance.
 */
function offlineFloodFillRemoveBg(img: HTMLImageElement, tolerance: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const w = img.width;
    const h = img.height;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      reject(new Error("Failed to get canvas context"));
      return;
    }
    ctx.drawImage(img, 0, 0);
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    const thresh = Math.max(12, Math.min(160, tolerance * 2.1));
    const feather = thresh * 0.35;

    const corners: Array<[number, number]> = [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
    ];
    let sr = 0, sg = 0, sb = 0;
    for (const [cx, cy] of corners) {
      const i = (cy * w + cx) * 4;
      sr += d[i];
      sg += d[i + 1];
      sb += d[i + 2];
    }
    sr /= 4;
    sg /= 4;
    sb /= 4;

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const push = (px: number, py: number) => {
      if (px < 0 || py < 0 || px >= w || py >= h) return;
      const idx = py * w + px;
      if (visited[idx]) return;
      visited[idx] = 1;
      queue[tail++] = idx;
    };

    for (let x = 0; x < w; x++) {
      push(x, 0);
      push(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      push(0, y);
      push(w - 1, y);
    }

    while (head < tail) {
      const idx = queue[head++];
      const pi = idx * 4;
      const dr = d[pi] - sr;
      const dg = d[pi + 1] - sg;
      const db = d[pi + 2] - sb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= thresh) {
        d[pi + 3] = 0;
        const px = idx % w;
        const py = (idx - px) / w;
        push(px + 1, py);
        push(px - 1, py);
        push(px, py + 1);
        push(px, py - 1);
      } else if (dist <= thresh + feather) {
        const a = Math.round(((dist - thresh) / Math.max(1, feather)) * 255);
        d[pi + 3] = Math.min(d[pi + 3], a);
      }
    }

    ctx.putImageData(id, 0, 0);
    c.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to encode image"));
        return;
      }
      const url = URL.createObjectURL(blob);
      const out = new Image();
      out.onload = () => {
        URL.revokeObjectURL(url);
        resolve(out);
      };
      out.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Failed to load fallback result"));
      };
      out.src = url;
    }, "image/png");
  });
}

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cloneAdj(a = DEFAULT_ADJUSTMENTS) {
  return { ...a };
}

function handlesFor(rect: Rect, size = 12): Record<string, HandleHit> {
  const l = rect.x;
  const t = rect.y;
  const r = rect.x + rect.w;
  const b = rect.y + rect.h;
  const cx = l + rect.w / 2;
  const cy = t + rect.h / 2;
  const hs = size / 2;
  const pillW = Math.min(36, Math.max(16, rect.w * 0.32));
  const pillH = Math.min(36, Math.max(16, rect.h * 0.32));
  return {
    nw: { key: "nw", x: l - hs, y: t - hs, w: size, h: size, cursor: "nwse-resize", type: "corner" },
    n: { key: "n", x: cx - pillW / 2, y: t - hs, w: pillW, h: size, cursor: "ns-resize", type: "edge" },
    ne: { key: "ne", x: r - hs, y: t - hs, w: size, h: size, cursor: "nesw-resize", type: "corner" },
    e: { key: "e", x: r - hs, y: cy - pillH / 2, w: size, h: pillH, cursor: "ew-resize", type: "edge" },
    se: { key: "se", x: r - hs, y: b - hs, w: size, h: size, cursor: "nwse-resize", type: "corner" },
    s: { key: "s", x: cx - pillW / 2, y: b - hs, w: pillW, h: size, cursor: "ns-resize", type: "edge" },
    sw: { key: "sw", x: l - hs, y: b - hs, w: size, h: size, cursor: "nesw-resize", type: "corner" },
    w: { key: "w", x: l - hs, y: cy - pillH / 2, w: size, h: pillH, cursor: "ew-resize", type: "edge" },
  };
}

function hitHandle(handles: Record<string, HandleHit>, x: number, y: number): HandleHit | null {
  for (const h of Object.values(handles)) {
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

/**
 * Resize a rect from a specific handle. Opposite side/corner stays fixed.
 * When aspect is provided, the free dimension is adjusted while keeping the
 * opposite fixed (no centering on the opposite side).
 */
function applyHandle(start: Rect, handle: string, dx: number, dy: number, aspect?: number): Rect {
  let x = start.x;
  let y = start.y;
  let w = start.w;
  let h = start.h;

  if (handle.includes("e")) w += dx;
  if (handle.includes("s")) h += dy;
  if (handle.includes("w")) {
    w -= dx;
    x += dx;
  }
  if (handle.includes("n")) {
    h -= dy;
    y += dy;
  }

  if (aspect && aspect > 0) {
    // Only corner handles preserve aspect ratio; side handles (n/s/e/w) always resize strictly independently
    if (handle.length === 2) {
      const useWidth = Math.abs(dx) >= Math.abs(dy);
      if (useWidth) {
        w = Math.max(MIN_SIZE, w);
        h = w / aspect;
      } else {
        h = Math.max(MIN_SIZE, h);
        w = h * aspect;
      }
      if (handle.includes("w")) x = start.x + start.w - w;
      else x = start.x;
      if (handle.includes("n")) y = start.y + start.h - h;
      else y = start.y;
    }
  }

  if (w < MIN_SIZE) {
    if (handle.includes("w")) x -= MIN_SIZE - w;
    w = MIN_SIZE;
  }
  if (h < MIN_SIZE) {
    if (handle.includes("n")) y -= MIN_SIZE - h;
    h = MIN_SIZE;
  }
  return { x, y, w, h };
}

export function canvasToImage(canvas: HTMLCanvasElement): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = canvas.toDataURL("image/png");
  });
}

export function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export function makeThumb(img: CanvasImageSource, w = 56, h = 56): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d");
  if (!x) return "";
  x.fillStyle = "#ddd6cb";
  x.fillRect(0, 0, w, h);
  const iw = "width" in img ? Number((img as HTMLImageElement).width) : w;
  const ih = "height" in img ? Number((img as HTMLImageElement).height) : h;
  const scale = Math.max(w / Math.max(1, iw), h / Math.max(1, ih));
  const dw = iw * scale;
  const dh = ih * scale;
  x.drawImage(img as CanvasImageSource, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c.toDataURL("image/jpeg", 0.7);
}

type DragKind =
  | { kind: "none" }
  | { kind: "pan" }
  | { kind: "print-pan" }
  | { kind: "layer-move"; id: string; start: Rect; mouse: Point }
  | { kind: "layer-resize"; id: string; handle: string; start: Rect; mouse: Point }
  | { kind: "crop-move"; start: Rect; mouse: Point }
  | { kind: "crop-resize"; handle: string; start: Rect; mouse: Point }
  | {
      kind: "canvas-resize";
      handle: string;
      startW: number;
      startH: number;
      startPanX: number;
      startPanY: number;
      startLayers: Array<{ id: string; x: number; y: number }>;
      screen: Point;
    }
  | { kind: "marquee"; origin: Point }
  | { kind: "brush"; id: string }
  | { kind: "tile-move"; id: string; offset: Point; selectedAtStart: Array<{ id: string; x: number; y: number }> }
  | { kind: "tile-resize"; id: string; handle: string; start: Rect; mouse: Point }
  | { kind: "tile-box-select"; start: Point; addToSelection: boolean };

export class StudioEngine {
  layers: Layer[] = [];
  selectedId: string | null = null;
  canvasW = 413;
  canvasH = 531;
  presetId: PresetId = "passport_in";
  tool: ToolId = "select";
  page: PageId = "editor";
  zoom = 1.0;
  panX = 0;
  panY = 0;
  printZoom = 0.2;
  printPanX = 0;
  printPanY = 0;
  frame: FrameId = "none";
  cuttingBorder = 0;
  caption: CaptionState = { enabled: false, name: "", date: "", exam: "" };
  lockAspect = false;
  brushMode: BrushMode = "paint";
  brushSize = 18;
  brushOpacity = 100;
  brushHardness = 80;
  brushShape: "round" | "square" | "soft" = "soft";
  brushColor = "#ffffff";
  brushFlow = 100;
  pressureSensitivity = false;
  bgTolerance = 38;
  bgMaskBrushMode: "none" | "keep" | "erase" = "none";
  compareSplit = 0.5;
  showGuide = false;
  guideOpacity = 80;
  guidePreset: GuidePresetId = "icao";
  snapToGuide = true;
  faceDetectionEnabled = false;
  showGrid = false;
  gridOpacity = 18; // 0-100
  gridType: "basic" | "thirds" | "crosshair" = "basic";
  gridSpacing: "fine" | "medium" | "coarse" = "medium";
  paperId: PaperId = "4x6";
  customPaperWMm = 100;
  customPaperHMm = 150;

  currentPaper() {
    return resolvePaper(this.paperId, this.customPaperWMm, this.customPaperHMm);
  }

  setCustomPaper(wMm: number, hMm: number) {
    const nw = Math.max(25, Math.min(600, Math.round(wMm * 10) / 10));
    const nh = Math.max(25, Math.min(900, Math.round(hMm * 10) / 10));
    this.customPaperWMm = nw;
    this.customPaperHMm = nh;
    this.paperId = "custom";
    useStudio.getState().patch({
      paperId: "custom",
      customPaperWMm: nw,
      customPaperHMm: nh,
    });
    this.repackPrint();
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    requestAnimationFrame(() => this.fitPrintView());
    toast.success(`Custom paper set: ${nw} × ${nh} mm`);
  }
  packMode: PrintPackMode = "copies";
  copies = 4;
  gapMm = 4;
  marginMm = 3;
  cutGuides = true;
  cornerMarks = true;
  trimmerLines = true;
  tiles: PrintTile[] = [];
  tilesModified = false;
  compareOriginal = false;
  selectedTileId: string | null = null;
  selectedTileIds: string[] = []; // Multi-selection support
  dragSelectionBox: { x: number; y: number; w: number; h: number } | null = null;

  private main: HTMLCanvasElement | null = null;
  private overlay: HTMLCanvasElement | null = null;
  private print: HTMLCanvasElement | null = null;
  private printOverlay: HTMLCanvasElement | null = null;
  private container: HTMLElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private octx: CanvasRenderingContext2D | null = null;
  private pctx: CanvasRenderingContext2D | null = null;
  private poctx: CanvasRenderingContext2D | null = null;

  private cachedCanvas: HTMLCanvasElement | null = null;
  private cachedCtx: CanvasRenderingContext2D | null = null;
  private cacheValid = false;
  
  // Performance: Cache rendered print tiles to avoid re-filtering on every render
  private printTileCache = new Map<string, HTMLCanvasElement>();

  private undo: HistoryEntry[] = [];
  private redo: HistoryEntry[] = [];
  private isRestoringHistory = false;
  private drag: DragKind = { kind: "none" };
  private crop: Rect | null = null;
  private marquee: Rect | null = null;
  private marqueeType: "rect" | "ellipse" = "rect";
  private dash = 0;
  private ants: number | null = null;
  private space = false;
  private inSnapZone = false;
  private unbind: Array<() => void> = [];
  private attached = false;
  private printSnapX: number | null = null;
  private printSnapY: number | null = null;
  private panOrigin = { x: 0, y: 0 };
  private brushCursor: Point | null = null;
  private isMaskPainting = false;
  private thumbCache = new Map<string, string>();
  private viewportListeners = new Set<() => void>();
  private previewListeners = new Set<(kind: "editor" | "print") => void>();

  onViewportChange(cb: () => void): () => void {
    this.viewportListeners.add(cb);
    return () => {
      this.viewportListeners.delete(cb);
    };
  }

  private emitViewportChange() {
    this.viewportListeners.forEach((cb) => cb());
  }

  onPreviewRender(cb: (kind: "editor" | "print") => void): () => void {
    this.previewListeners.add(cb);
    return () => {
      this.previewListeners.delete(cb);
    };
  }

  private emitPreviewRender(kind: "editor" | "print") {
    this.previewListeners.forEach((cb) => cb(kind));
  }

  private activePointers = new Map<number, Point>();
  private pinchState: {
    mode: "editor" | "print";
    startDist: number;
    startZoom: number;
    startMid: Point;
    startPanX: number;
    startPanY: number;
  } | null = null;

  private startPinchIfTwoPointers(mode: "editor" | "print") {
    if (this.activePointers.size !== 2) return false;
    const pts = Array.from(this.activePointers.values());
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    if (dist < 4) return false;
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    // Cancel any accidental single-finger brush/drag started right before second finger landed
    if (this.drag.kind === "brush") {
      const l = this.layerById(this.drag.id);
      if (l && l.strokes.length) {
        l.strokes.pop();
        this.invalidateLayerFilterCache(l.id);
        this.invalidateCache();
        this.renderStudio();
      }
      if (this.undo.length) this.undo.pop();
    } else if (this.drag.kind === "layer-move" || this.drag.kind === "layer-resize" || this.drag.kind === "canvas-resize") {
      if (this.undo.length) this.undo.pop();
    }
    this.drag = { kind: "none" };
    this.pinchState = {
      mode,
      startDist: dist,
      startZoom: mode === "editor" ? this.zoom : this.printZoom,
      startMid: mid,
      startPanX: mode === "editor" ? this.panX : this.printPanX,
      startPanY: mode === "editor" ? this.panY : this.printPanY,
    };
    return true;
  }

  private saveTimer: number | null = null;
  private hasAttemptedRestore = false;

  private hydrateFromPrefs() {
    const s = useStudio.getState();
    this.page = s.page;
    this.tool = s.tool;
    this.presetId = s.presetId;
    this.canvasW = s.canvasW || this.canvasW;
    this.canvasH = s.canvasH || this.canvasH;
    this.brushSize = s.brushSize;
    this.brushOpacity = s.brushOpacity;
    this.brushHardness = s.brushHardness;
    this.brushShape = s.brushShape;
    this.brushColor = s.brushColor;
    this.brushFlow = s.brushFlow;
    this.pressureSensitivity = s.pressureSensitivity;
    this.bgTolerance = s.bgTolerance;
    this.lockAspect = s.lockAspect;
    this.showGuide = s.showGuide;
    this.guideOpacity = s.guideOpacity;
    this.guidePreset = s.guidePreset;
    this.snapToGuide = s.snapToGuide;
    this.faceDetectionEnabled = s.faceDetectionEnabled;
    this.showGrid = s.showGrid;
    this.gridOpacity = s.gridOpacity;
    this.gridType = s.gridType;
    this.gridSpacing = s.gridSpacing;
    this.paperId = s.paperId;
    this.customPaperWMm = s.customPaperWMm;
    this.customPaperHMm = s.customPaperHMm;
    this.gapMm = s.gapMm;
    this.marginMm = s.marginMm;
    this.cutGuides = s.cutGuides;
    this.cornerMarks = s.cornerMarks;
    this.trimmerLines = s.trimmerLines;
  }

  private flushPersistWorkspace() {
    if (typeof window === "undefined") return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    void saveWorkspaceSnapshot(this.snapshot());
  }

  private schedulePersistWorkspace() {
    if (typeof window === "undefined") return;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void saveWorkspaceSnapshot(this.snapshot());
    }, 350);
  }

  attach(els: {
    main: HTMLCanvasElement;
    overlay: HTMLCanvasElement;
    print: HTMLCanvasElement;
    printOverlay: HTMLCanvasElement;
    container: HTMLElement;
  }) {
    if (this.attached) this.detach();
    this.hydrateFromPrefs();
    this.main = els.main;
    this.overlay = els.overlay;
    this.print = els.print;
    this.printOverlay = els.printOverlay;
    this.container = els.container;
    this.ctx = els.main.getContext("2d", { willReadFrequently: true });
    this.octx = els.overlay.getContext("2d");
    this.pctx = els.print.getContext("2d");
    this.poctx = els.printOverlay.getContext("2d");

    this.cachedCanvas = document.createElement("canvas");
    this.cachedCtx = this.cachedCanvas.getContext("2d", { willReadFrequently: false });
    this.cacheValid = false;

    this.applyCanvasSize(this.canvasW, this.canvasH, false);
    this.bind();
    this.attached = true;
    if (typeof window !== "undefined") {
      (window as unknown as { __studio: StudioEngine }).__studio = this;
    }
    this.ants = window.setInterval(() => {
      if (!this.marquee) return;
      this.dash = (this.dash + 1) % 12;
      this.drawOverlay();
    }, 80);

    this.renderAll();
    this.sync();

    if (!this.hasAttemptedRestore && this.layers.length === 0) {
      this.hasAttemptedRestore = true;
      void loadWorkspaceSnapshot().then(async (snap) => {
        if (!snap || this.layers.length > 0) return;
        try {
          await this.restore(snap, undefined, true);
          if (snap.layers.length > 0) {
            toast.message("Session restored");
          }
        } catch {
          void clearWorkspaceSnapshot();
        }
      });
    }
  }

  detach() {
    this.unbind.forEach((fn) => fn());
    this.unbind = [];
    if (this.ants) window.clearInterval(this.ants);
    this.ants = null;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.attached = false;
  }

  private bind() {
    const overlay = this.overlay!;
    const printOverlay = this.printOverlay!;
    const onEditorDown = (e: PointerEvent) => this.onEditorDown(e);
    const onPrintDown = (e: PointerEvent) => this.onPrintDown(e);
    const onKeyDown = (e: KeyboardEvent) => this.onKey(e, "down");
    const onKeyUp = (e: KeyboardEvent) => this.onKey(e, "up");
    const onPaste = (e: ClipboardEvent) => this.onPaste(e);
    const onMove = (e: PointerEvent) => this.onPointerMove(e);
    const onUp = (e: PointerEvent) => this.onPointerUp(e);
    const onFlushSave = () => this.flushPersistWorkspace();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") this.flushPersistWorkspace();
    };

    overlay.addEventListener("pointerdown", onEditorDown);
    printOverlay.addEventListener("pointerdown", onPrintDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("paste", onPaste);
    window.addEventListener("beforeunload", onFlushSave);
    window.addEventListener("pagehide", onFlushSave);
    document.addEventListener("visibilitychange", onVisibility);

    this.unbind.push(
      () => overlay.removeEventListener("pointerdown", onEditorDown),
      () => printOverlay.removeEventListener("pointerdown", onPrintDown),
      () => window.removeEventListener("pointermove", onMove),
      () => window.removeEventListener("pointerup", onUp),
      () => window.removeEventListener("pointercancel", onUp),
      () => window.removeEventListener("keydown", onKeyDown),
      () => window.removeEventListener("keyup", onKeyUp),
      () => window.removeEventListener("paste", onPaste),
      () => window.removeEventListener("beforeunload", onFlushSave),
      () => window.removeEventListener("pagehide", onFlushSave),
      () => document.removeEventListener("visibilitychange", onVisibility),
    );
  }

  addLayer(
    filename: string,
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    history: boolean,
  ): string {
    return this.addLayerWithOriginal(filename, img, img, x, y, w, h, history);
  }

  addLayerWithOriginal(
    filename: string,
    original: HTMLImageElement,
    thumbnail: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    history: boolean,
  ): string {
    if (history) this.pushUndo();
    const layer: Layer = {
      id: uid("layer"),
      filename,
      original,
      current: thumbnail,
      x,
      y,
      w,
      h,
      aspect: w / Math.max(1, h),
      visible: true,
      locked: false,
      adjustments: cloneAdj(),
      bgReplaced: false,
      bgColor: "#c5daf0",
      bgTolerance: this.bgTolerance,
      strokes: [],
    };
    this.layers.push(layer);
    this.selectedId = layer.id;
    this.renderAll();
    this.sync();
    return layer.id;
  }

  async importFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    this.pushUndo();

    const maxSize = useStudio.getState().maxImportSize || 2048;
    const loaded: Array<{ file: File; original: HTMLImageElement; thumbnail: HTMLImageElement }> = [];

    await Promise.all(
      list.map(
        (file) =>
          new Promise<void>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const img = new Image();
              img.onload = async () => {
                const needsDownscale = img.width > maxSize || img.height > maxSize;

                if (needsDownscale) {
                  const scale = maxSize / Math.max(img.width, img.height);
                  const thumbW = Math.round(img.width * scale);
                  const thumbH = Math.round(img.height * scale);

                  const canvas = document.createElement("canvas");
                  canvas.width = thumbW;
                  canvas.height = thumbH;
                  const ctx = canvas.getContext("2d");

                  if (ctx) {
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = "high";
                    ctx.drawImage(img, 0, 0, thumbW, thumbH);

                    const thumbnail = new Image();
                    thumbnail.onload = () => {
                      loaded.push({ file, original: img, thumbnail });
                      resolve();
                    };
                    thumbnail.onerror = () => {
                      loaded.push({ file, original: img, thumbnail: img });
                      resolve();
                    };
                    thumbnail.src = canvas.toDataURL("image/jpeg", 0.92);
                  } else {
                    loaded.push({ file, original: img, thumbnail: img });
                    resolve();
                  }
                } else {
                  loaded.push({ file, original: img, thumbnail: img });
                  resolve();
                }
              };
              img.onerror = () => resolve();
              img.src = String(reader.result);
            };
            reader.onerror = () => resolve();
            reader.readAsDataURL(file);
          }),
      ),
    );

    let maxW = 0;
    let maxH = 0;
    loaded.forEach(({ thumbnail }) => {
      if (thumbnail.width > maxW) {
        maxW = thumbnail.width;
      }
      if (thumbnail.height > maxH) {
        maxH = thumbnail.height;
      }
    });

    // Don't automatically set canvas to image size - keep current preset
    // Canvas will only change to "custom" when manually resized

    loaded.forEach(({ file, original, thumbnail }, i) => {
      const stagger = i * 18;
      const id = this.addLayerWithOriginal(file.name, original, thumbnail, stagger, stagger, thumbnail.width, thumbnail.height, true);
      
      // Fit each imported image to the canvas preset
      const layer = this.layerById(id);
      if (layer) {
        this.fitLayer(layer, "contain");
      }
    });

    const last = this.layers[this.layers.length - 1];
    if (last) this.checkPhotoQuality(last);
    if (this.tiles.length === 0) this.repackPrint();
    this.renderAll();
    this.sync();
    toast.success(`Imported ${loaded.length} photo${loaded.length === 1 ? "" : "s"}`);
  }

  private onPaste(e: ClipboardEvent) {
    const pasted: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (const item of items) {
        if (!item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (file) pasted.push(file);
      }
    }
    if (!pasted.length && e.clipboardData?.files?.length) {
      for (const f of Array.from(e.clipboardData.files)) {
        if (f.type.startsWith("image/")) pasted.push(f);
      }
    }
    if (pasted.length) {
      e.preventDefault();
      void this.importFiles(pasted);
    }
  }

  setTool(tool: ToolId) {
    this.tool = tool;
    if (tool === "crop" && !this.crop) this.resetCrop();
    if (tool !== "marquee-rect" && tool !== "marquee-ellipse") this.marquee = null;
    this.drawOverlay();
    this.sync();
  }

  setPage(page: PageId) {
    this.page = page;
    if (page === "print") {
      // Preserve existing print sheet layout (rotations, resizes, mixed packing, ID pairs, custom positions).
      // Only auto-pack when the sheet is completely empty AND the user has photos imported.
      if (this.tiles.length === 0 && this.layers.length > 0) {
        this.repackPrint();
      } else {
        this.renderPrint();
        this.drawPrintOverlay();
      }
      
      // Fit and center the sheet once DOM layout has real dimensions
      requestAnimationFrame(() => {
        this.fitPrintView();
      });
    }
    this.sync();
  }

  private shouldWarnBeforeRepack(): boolean {
    return this.tilesModified && this.tiles.length > 0;
  }

  private confirmRepack(action: () => void) {
    if (this.shouldWarnBeforeRepack()) {
      useStudio.getState().patch({
        repackConfirmOpen: true,
        pendingRepackAction: action,
      });
    } else {
      action();
    }
  }

  setPreset(id: PresetId) {
    const preset = id === "custom" ? null : PRESETS[id];
    if (!preset) return;
    this.pushUndo();
    this.presetId = id;
    this.canvasW = preset.w;
    this.canvasH = preset.h;
    this.applyCanvasSize(preset.w, preset.h, false);
    const active = this.active();
    if (active) this.fitLayer(active, "contain");
    this.resetView();
    this.resetCrop();
    if (this.tiles.length > 0 && !this.tilesModified) {
      this.repackPrint();
    }
    this.renderAll();
    this.sync();
    toast.message(`Preset: ${preset.name}`);
  }

  setCanvasSize(w: number, h: number) {
    this.pushUndo();
    this.presetId = "custom";
    this.canvasW = Math.max(80, Math.round(w));
    this.canvasH = Math.max(80, Math.round(h));
    this.applyCanvasSize(this.canvasW, this.canvasH, false);

    useStudio.getState().patch({
      customPresetW: this.canvasW,
      customPresetH: this.canvasH,
    });

    this.resetCrop();
    this.renderAll();
    this.sync();
  }

  applyCanvasSize(w: number, h: number, live: boolean) {
    if (!this.main || !this.overlay) return;
    this.canvasW = w;
    this.canvasH = h;
    this.main.width = w;
    this.main.height = h;
    this.overlay.width = w;
    this.overlay.height = h;
    this.main.style.width = `${w}px`;
    this.main.style.height = `${h}px`;
    this.overlay.style.width = `${w}px`;
    this.overlay.style.height = `${h}px`;
    this.updateTransform();
    if (live) {
      useStudio.getState().patch({ canvasW: w, canvasH: h, presetId: this.presetId });
    }
  }

  setZoom(z: number) {
    this.zoom = Math.min(3.6, Math.max(0.1, z));
    this.updateTransform();
    // Performance: Only update zoom state, skip expensive layer metadata
    useStudio.getState().patch({ zoom: this.zoom });
  }

  nudgeZoom(delta: number) {
    this.setZoom(this.zoom + delta);
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.updateTransform();
    // Performance: Only update zoom state
    useStudio.getState().patch({ zoom: this.zoom });
  }

  private getFitMetrics(
    hostW: number,
    hostH: number,
    contentW: number,
    contentH: number,
    showRulers: boolean,
    minZoom: number,
  ) {
    const r = showRulers ? 22 : 0;
    const compact = hostW < 500 || hostH < 500;
    const sidePad = compact ? 10 : 32;
    const topPad = compact ? 10 : 28;
    const bottomPad = hostH >= 200 ? (compact ? 44 : 52) : 10;
    const leftInset = r + sidePad;
    const rightInset = sidePad;
    const topInset = r + topPad;
    const bottomInset = bottomPad;
    const availW = Math.max(40, hostW - leftInset - rightInset);
    const availH = Math.max(40, hostH - topInset - bottomInset);
    const sx = availW / Math.max(1, contentW);
    const sy = availH / Math.max(1, contentH);
    const zoom = Math.min(Math.max(minZoom, Math.min(sx, sy)), 2.4);
    const panX = (leftInset - rightInset) / 2;
    const panY = (topInset - bottomInset) / 2;
    return { zoom, panX, panY, availW, availH };
  }

  handleStageResize(
    target: "editor" | "print",
    prevW: number,
    prevH: number,
    nextW: number,
    nextH: number,
  ) {
    if (nextW < 10 || nextH < 10) return;
    if (target === "editor") {
      if (prevW < 10 || prevH < 10) {
        this.fitView();
        return;
      }
      const showRulers = useStudio.getState().showMeasurementRulers;
      const oldFit = this.getFitMetrics(prevW, prevH, this.canvasW, this.canvasH, showRulers, 0.1);
      const newFit = this.getFitMetrics(nextW, nextH, this.canvasW, this.canvasH, showRulers, 0.1);
      const wasAtFit =
        Math.abs(this.zoom - oldFit.zoom) <= Math.max(0.03, oldFit.zoom * 0.08) &&
        Math.hypot(this.panX - oldFit.panX, this.panY - oldFit.panY) <= 18;
      const shrank = nextW < prevW - 2 || nextH < prevH - 2;
      const nowOverflows =
        this.canvasW * this.zoom > newFit.availW + 4 ||
        this.canvasH * this.zoom > newFit.availH + 4;
      if (wasAtFit || (shrank && nowOverflows)) {
        this.fitView();
      } else {
        this.updateTransform();
      }
    } else {
      const paper = this.currentPaper();
      const paperW = mmToPx(paper.wMm);
      const paperH = mmToPx(paper.hMm);
      if (prevW < 10 || prevH < 10) {
        this.fitPrintView();
        return;
      }
      const showRulers = useStudio.getState().showPrintRulers;
      const oldFit = this.getFitMetrics(prevW, prevH, paperW, paperH, showRulers, 0.08);
      const newFit = this.getFitMetrics(nextW, nextH, paperW, paperH, showRulers, 0.08);
      const wasAtFit =
        Math.abs(this.printZoom - oldFit.zoom) <= Math.max(0.025, oldFit.zoom * 0.08) &&
        Math.hypot(this.printPanX - oldFit.panX, this.printPanY - oldFit.panY) <= 18;
      const shrank = nextW < prevW - 2 || nextH < prevH - 2;
      const nowOverflows =
        paperW * this.printZoom > newFit.availW + 4 ||
        paperH * this.printZoom > newFit.availH + 4;
      if (wasAtFit || (shrank && nowOverflows)) {
        this.fitPrintView();
      } else {
        this.updatePrintTransform();
      }
    }
  }

  fitView() {
    const host = this.container?.parentElement;
    if (!host) {
      this.resetView();
      return;
    }
    if (host.clientWidth < 10 || host.clientHeight < 10) return;
    const showRulers = useStudio.getState().showMeasurementRulers;
    const fit = this.getFitMetrics(
      host.clientWidth,
      host.clientHeight,
      this.canvasW,
      this.canvasH,
      showRulers,
      0.1,
    );
    this.zoom = fit.zoom;
    this.panX = fit.panX;
    this.panY = fit.panY;
    this.updateTransform();
    // Performance: Only update zoom state
    useStudio.getState().patch({ zoom: this.zoom });
  }

  private updateTransform() {
    if (!this.container) return;
    const clamped = this.constrainPan(this.panX, this.panY, this.zoom, this.canvasW, this.canvasH);
    this.panX = clamped.x;
    this.panY = clamped.y;
    this.container.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    const offCenter = Math.hypot(this.panX, this.panY) > 70;
    if (useStudio.getState().editorOffCenter !== offCenter) {
      useStudio.getState().patch({ editorOffCenter: offCenter });
    }
    this.emitViewportChange();
  }

  onWheel(e: WheelEvent) {
    e.preventDefault();
    if (!this.container) return;

    // Smooth proportional zoom (works evenly for mouse wheels & trackpads)
    const rawDelta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
    const factor = Math.exp(-Math.max(-160, Math.min(160, rawDelta)) * 0.0018);
    const newZoom = Math.min(4.0, Math.max(0.15, this.zoom * factor));

    if (Math.abs(newZoom - this.zoom) < 0.0005) return;

    const host = this.container.parentElement;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();

    const mouseX = e.clientX - hostRect.left - hostRect.width / 2;
    const mouseY = e.clientY - hostRect.top - hostRect.height / 2;

    const pointX = (mouseX - this.panX) / this.zoom;
    const pointY = (mouseY - this.panY) / this.zoom;

    this.zoom = newZoom;
    this.panX = mouseX - pointX * newZoom;
    this.panY = mouseY - pointY * newZoom;
    this.updateTransform();

    useStudio.getState().patch({ zoom: this.zoom });
  }

  onPrintWheel(e: WheelEvent) {
    e.preventDefault();

    const rawDelta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
    const factor = Math.exp(-Math.max(-160, Math.min(160, rawDelta)) * 0.0018);
    const newZoom = Math.min(3.6, Math.max(0.05, this.printZoom * factor));

    if (Math.abs(newZoom - this.printZoom) < 0.0005) return;

    const stage = document.getElementById("print-stage");
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();

    const mouseX = e.clientX - stageRect.left - stageRect.width / 2;
    const mouseY = e.clientY - stageRect.top - stageRect.height / 2;

    const pointX = (mouseX - this.printPanX) / this.printZoom;
    const pointY = (mouseY - this.printPanY) / this.printZoom;

    this.printZoom = newZoom;
    this.printPanX = mouseX - pointX * newZoom;
    this.printPanY = mouseY - pointY * newZoom;
    this.updatePrintTransform();

    useStudio.getState().patch({ printZoom: this.printZoom });
  }

  setPrintZoom(z: number) {
    this.printZoom = Math.min(3.6, Math.max(0.05, z));
    this.updatePrintTransform();
    // Performance: Only update zoom state, skip expensive layer metadata
    useStudio.getState().patch({ printZoom: this.printZoom });
  }

  nudgePrintZoom(delta: number) {
    this.setPrintZoom(this.printZoom + delta);
  }

  resetPrintView() {
    this.printZoom = 1;
    this.printPanX = 0;
    this.printPanY = 0;
    this.updatePrintTransform();
    // Performance: Only update zoom state
    useStudio.getState().patch({ printZoom: this.printZoom });
  }

  fitPrintView() {
    const host = document.getElementById("print-stage");
    if (!host) {
      this.resetPrintView();
      return;
    }
    if (host.clientWidth < 10 || host.clientHeight < 10) return;
    const paper = this.currentPaper();
    const paperW = mmToPx(paper.wMm);
    const paperH = mmToPx(paper.hMm);
    const showRulers = useStudio.getState().showPrintRulers;
    const fit = this.getFitMetrics(
      host.clientWidth,
      host.clientHeight,
      paperW,
      paperH,
      showRulers,
      0.08,
    );
    this.printZoom = fit.zoom;
    this.printPanX = fit.panX;
    this.printPanY = fit.panY;
    this.updatePrintTransform();
    // Performance: Only update zoom state
    useStudio.getState().patch({ printZoom: this.printZoom });
  }

  private updatePrintTransform() {
    const container = document.getElementById("print-paper-wrap");
    if (!container) return;
    const paper = this.currentPaper();
    const clamped = this.constrainPrintPan(
      this.printPanX,
      this.printPanY,
      mmToPx(paper.wMm),
      mmToPx(paper.hMm),
    );
    this.printPanX = clamped.x;
    this.printPanY = clamped.y;
    container.style.transform = `translate(${this.printPanX}px, ${this.printPanY}px) scale(${this.printZoom})`;
    const offCenter = Math.hypot(this.printPanX, this.printPanY) > 70;
    if (useStudio.getState().printOffCenter !== offCenter) {
      useStudio.getState().patch({ printOffCenter: offCenter });
    }
    this.emitViewportChange();
  }

  private constrainPan(
    panX: number,
    panY: number,
    zoom: number,
    contentW: number,
    contentH: number,
  ): { x: number; y: number } {
    const host = this.container?.parentElement;
    if (!host || host.clientWidth === 0 || host.clientHeight === 0) return { x: panX, y: panY };

    const viewportW = host.clientWidth;
    const viewportH = host.clientHeight;
    const scaledW = contentW * zoom;
    const scaledH = contentH * zoom;

    // Guarantee at least 30% (up to 120px) of the canvas always remains reachable inside the stage
    const minVisibleW = Math.min(120, Math.max(48, scaledW * 0.3));
    const minVisibleH = Math.min(120, Math.max(48, scaledH * 0.3));
    const maxPanX = Math.max(0, (viewportW + scaledW) / 2 - minVisibleW);
    const maxPanY = Math.max(0, (viewportH + scaledH) / 2 - minVisibleH);

    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, panX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, panY)),
    };
  }

  private constrainPrintPan(
    panX: number,
    panY: number,
    paperW: number,
    paperH: number,
  ): { x: number; y: number } {
    const host = document.getElementById("print-stage");
    if (!host || host.clientWidth === 0 || host.clientHeight === 0) return { x: panX, y: panY };

    const viewportW = host.clientWidth;
    const viewportH = host.clientHeight;
    const scaledW = paperW * this.printZoom;
    const scaledH = paperH * this.printZoom;

    const minVisibleW = Math.min(140, Math.max(64, scaledW * 0.3));
    const minVisibleH = Math.min(140, Math.max(64, scaledH * 0.3));
    const maxPanX = Math.max(0, (viewportW + scaledW) / 2 - minVisibleW);
    const maxPanY = Math.max(0, (viewportH + scaledH) / 2 - minVisibleH);

    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, panX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, panY)),
    };
  }

  selectLayer(id: string | null) {
    this.selectedId = id;
    this.drawOverlay();
    this.sync();
  }

  active(): Layer | null {
    return this.layers.find((l) => l.id === this.selectedId) ?? this.layers[0] ?? null;
  }

  layerAt(x: number, y: number): Layer | null {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i];
      if (!l.visible) continue;
      if (x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h) return l;
    }
    return null;
  }

  layerById(id: string) {
    return this.layers.find((l) => l.id === id) ?? null;
  }

  toggleVisibility(id: string) {
    const l = this.layerById(id);
    if (!l) return;
    this.pushUndo();
    l.visible = !l.visible;
    this.renderAll();
    this.sync();
  }

  toggleLock(id: string) {
    const l = this.layerById(id);
    if (!l) return;
    l.locked = !l.locked;
    this.sync();
  }

  reorder(dir: 1 | -1) {
    const idx = this.layers.findIndex((l) => l.id === this.selectedId);
    if (idx < 0) return;
    const next = idx + dir;
    if (next < 0 || next >= this.layers.length) return;
    this.pushUndo();
    const tmp = this.layers[idx];
    this.layers[idx] = this.layers[next];
    this.layers[next] = tmp;
    this.renderAll();
    this.sync();
  }

  deleteActive() {
    if (this.layers.length <= 1) {
      toast.message("Keep at least one photo on the stage.");
      return;
    }
    const id = this.selectedId;
    if (!id) return;
    this.pushUndo();
    this.layers = this.layers.filter((l) => l.id !== id);
    this.selectedId = this.layers[this.layers.length - 1]?.id ?? null;
    this.renderAll();
    this.sync();
    toast.message("Layer removed");
  }

  duplicateActive() {
    const src = this.active();
    if (!src) return;
    this.pushUndo();
    const copy: Layer = {
      ...src,
      id: uid("layer"),
      filename: src.filename.replace(/(\.[^.]+)?$/, "_copy$1"),
      x: src.x + 16,
      y: src.y + 16,
      adjustments: cloneAdj(src.adjustments),
      strokes: JSON.parse(JSON.stringify(src.strokes)),
      original: src.original,
      current: src.current,
    };
    this.layers.push(copy);
    this.selectedId = copy.id;
    this.renderAll();
    this.sync();
  }

  centerActive() {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    l.x = (this.canvasW - l.w) / 2;
    l.y = (this.canvasH - l.h) / 2;
    this.renderAll();
    this.sync();
  }

  autoPositionInGuide() {
    const l = this.active();
    if (!l) return;
    this.pushUndo();

    const w = this.canvasW;
    const h = this.canvasH;
    const preset = GUIDE_PRESETS[this.guidePreset];
    const aspectRatio = w / h;

    let faceXInset = preset.faceXInset;
    let faceTopInset = preset.faceTopInset;
    let faceBottomInset = preset.faceBottomInset;

    if (aspectRatio > 0.9) {
      const factor = 0.85;
      faceXInset *= factor;
      faceTopInset *= factor;
      faceBottomInset *= factor;
    }

    const faceX = w * faceXInset;
    const faceY = h * faceTopInset;
    const faceW = w * (1 - faceXInset * 2);
    const faceH = h * (1 - faceTopInset - faceBottomInset);

    const targetEyeLineY = faceY + faceH * preset.eyeLinePosition;
    const faceCenterX = faceX + faceW / 2;

    // Use real detected eye landmarks when available; fall back to heuristic otherwise
    let usedAI = false;
    if (l.faceDetected && l.faceLandmarks && l.current.width > 0 && l.current.height > 0) {
      const lm = l.faceLandmarks;
      const eyeImgX = (lm.leftEye.x + lm.rightEye.x) / 2;
      const eyeImgY = (lm.leftEye.y + lm.rightEye.y) / 2;
      const layerEyeX = l.x + (eyeImgX / l.current.width) * l.w;
      const layerEyeY = l.y + (eyeImgY / l.current.height) * l.h;
      l.x += faceCenterX - layerEyeX;
      l.y += targetEyeLineY - layerEyeY;
      usedAI = true;
    } else {
      const layerEyeY = l.y + l.h * 0.35;
      const layerCenterX = l.x + l.w / 2;
      l.x += faceCenterX - layerCenterX;
      l.y += targetEyeLineY - layerEyeY;
    }

    if (l.x < -l.w * 0.3) l.x = -l.w * 0.3;
    if (l.x + l.w > w + l.w * 0.3) l.x = w + l.w * 0.3 - l.w;
    if (l.y < -l.h * 0.2) l.y = -l.h * 0.2;
    if (l.y + l.h > h + l.h * 0.2) l.y = h + l.h * 0.2 - l.h;

    this.renderAll();
    this.sync();
    toast.success(usedAI ? "Aligned using detected eyes" : "Positioned in face guide");
  }

  fitActive(mode: "contain" | "cover") {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    this.fitLayer(l, mode);
    this.renderAll();
    this.sync();
  }

  private fitLayer(l: Layer, mode: "contain" | "cover") {
    const iw = l.original.width || l.w;
    const ih = l.original.height || l.h;
    const sx = this.canvasW / iw;
    const sy = this.canvasH / ih;
    const s = mode === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
    l.w = iw * s;
    l.h = ih * s;
    l.aspect = l.w / Math.max(1, l.h);
    l.x = (this.canvasW - l.w) / 2;
    l.y = (this.canvasH - l.h) / 2;
  }

  async flipActive(axis: "h" | "v") {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    const src = l.current;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const x = c.getContext("2d");
    if (!x) return;
    x.translate(axis === "h" ? c.width : 0, axis === "v" ? c.height : 0);
    x.scale(axis === "h" ? -1 : 1, axis === "v" ? -1 : 1);
    x.drawImage(src, 0, 0);
    l.current = await canvasToImage(c);
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();
    toast.message(axis === "h" ? "Flipped horizontal" : "Flipped vertical");
  }

  async detectFaceInLayer(layerId?: string): Promise<void> {
    const l = layerId ? this.layerById(layerId) : this.active();
    if (!l) {
      toast.error("No photo selected");
      return;
    }

    // Show loading toast
    toast.message("Detecting face... This may take a few seconds.");

    try {
      // Initialize face detector if not already done
      await initializeFaceDetector();
      
      // Run detection on the current image
      const result = await detectFace(l.current, l.current.width, l.current.height);
      
      if (result.detected && result.landmarks) {
        // Store face detection results on the layer
        l.faceDetected = true;
        l.faceConfidence = result.confidence;
        l.faceLandmarks = {
          leftEye: result.landmarks.leftEye,
          rightEye: result.landmarks.rightEye,
          noseTip: result.landmarks.noseTip,
          mouthCenter: result.landmarks.mouthCenter,
        };
        l.headTiltAngle = result.headTiltAngle;
        l.faceSize = result.faceSize;
        
        this.sync();
        toast.success(`Face detected! Confidence: ${Math.round((result.confidence || 0) * 100)}%`);
      } else {
        l.faceDetected = false;
        this.sync();
        toast.error("No face detected in this photo");
      }
    } catch (error) {
      console.error("Face detection failed:", error);
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      toast.error(`Face detection failed: ${errorMessage}. Check browser console for details.`);
    }
  }

  async detectFaceInAllLayers(): Promise<void> {
    const layers = this.layers.filter(l => l.visible);
    if (layers.length === 0) {
      toast.error("No visible layers to detect faces in");
      return;
    }

    toast.message(`Detecting faces in ${layers.length} photo(s)...`);
    
    try {
      await initializeFaceDetector();
      
      let detected = 0;
      for (const layer of layers) {
        const result = await detectFace(layer.current, layer.current.width, layer.current.height);
        
        if (result.detected && result.landmarks) {
          layer.faceDetected = true;
          layer.faceConfidence = result.confidence;
          layer.faceLandmarks = {
            leftEye: result.landmarks.leftEye,
            rightEye: result.landmarks.rightEye,
            noseTip: result.landmarks.noseTip,
            mouthCenter: result.landmarks.mouthCenter,
          };
          layer.headTiltAngle = result.headTiltAngle;
          layer.faceSize = result.faceSize;
          detected++;
        } else {
          layer.faceDetected = false;
        }
      }
      
      this.sync();
      
      if (detected > 0) {
        toast.success(`Face detection complete: ${detected}/${layers.length} photos`);
      } else {
        toast.error("No faces detected in any photos");
      }
    } catch (error) {
      console.error("Batch face detection failed:", error);
      toast.error("Face detection failed. Please try again.");
    }
  }

  async rotateActive90() {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    const src = l.current;
    const c = document.createElement("canvas");
    c.width = src.height;
    c.height = src.width;
    const x = c.getContext("2d");
    if (!x) return;
    x.translate(c.width / 2, c.height / 2);
    x.rotate(Math.PI / 2);
    x.drawImage(src, -src.width / 2, -src.height / 2);
    l.current = await canvasToImage(c);
    this.invalidateLayerFilterCache(l.id);
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    const nw = l.h;
    const nh = l.w;
    l.w = nw;
    l.h = nh;
    l.x = cx - nw / 2;
    l.y = cy - nh / 2;
    l.aspect = l.w / Math.max(1, l.h);
    this.renderAll();
    this.sync();
    toast.message("Rotated 90°");
  }

  setAdjustment<K extends keyof Layer["adjustments"]>(key: K, value: number) {
    const l = this.active();
    if (!l) return;
    l.adjustments[key] = value;
    this.invalidateCache();
    this.renderStudio();
    this.renderPrint();
    this.syncLight();
  }

  resetAdjustments() {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    l.adjustments = cloneAdj();
    this.renderAll();
    this.sync();
  }

  enhancePortrait() {
    const l = this.active();
    if (!l) return;
    
    // Check if portrait enhancement is already applied
    const targetAdjustments = { brightness: 114, contrast: 116, saturation: 108, warmth: 7, smoothing: 1 };
    const isAlreadyApplied = 
      l.adjustments.brightness === targetAdjustments.brightness &&
      l.adjustments.contrast === targetAdjustments.contrast &&
      l.adjustments.saturation === targetAdjustments.saturation &&
      l.adjustments.warmth === targetAdjustments.warmth &&
      l.adjustments.smoothing === targetAdjustments.smoothing;
    
    if (isAlreadyApplied) {
      toast.message("Portrait enhancement already applied");
      return;
    }
    
    this.pushUndo();
    l.adjustments = targetAdjustments;
    this.renderAll();
    this.sync();
    toast.success("Portrait lighting lifted");
  }

  cleanDocument() {
    const l = this.active();
    if (!l) return;
    
    // Check if document cleanup is already applied
    const targetAdjustments = { brightness: 128, contrast: 162, saturation: 0, warmth: 0, smoothing: 0 };
    const isAlreadyApplied = 
      l.adjustments.brightness === targetAdjustments.brightness &&
      l.adjustments.contrast === targetAdjustments.contrast &&
      l.adjustments.saturation === targetAdjustments.saturation &&
      l.adjustments.warmth === targetAdjustments.warmth &&
      l.adjustments.smoothing === targetAdjustments.smoothing;
    
    if (isAlreadyApplied) {
      toast.message("Document cleanup already applied");
      return;
    }
    
    this.pushUndo();
    l.adjustments = targetAdjustments;
    this.renderAll();
    this.sync();
    toast.success("Document contrast cleaned");
  }

  applyColorPreset(adjustments: Adjustments) {
    const l = this.active();
    if (!l) return;
    
    // Check if preset is already applied (all values match)
    const isAlreadyApplied = 
      l.adjustments.brightness === adjustments.brightness &&
      l.adjustments.contrast === adjustments.contrast &&
      l.adjustments.saturation === adjustments.saturation &&
      l.adjustments.warmth === adjustments.warmth &&
      l.adjustments.smoothing === adjustments.smoothing;
    
    if (isAlreadyApplied) {
      toast.message("Preset already applied");
      return;
    }
    
    this.pushUndo();
    l.adjustments = { ...adjustments };
    this.renderAll();
    this.sync();
    toast.success("Color preset applied");
  }

  applyAdjustmentsToAll() {
    const src = this.active();
    if (!src) {
      toast.message("Select a photo first");
      return;
    }
    this.pushUndo();
    const adj = cloneAdj(src.adjustments);
    this.layers.forEach((l) => {
      l.adjustments = cloneAdj(adj);
    });
    this.renderAll();
    this.sync();
    toast.success(`Adjustments applied to ${this.layers.length} layer${this.layers.length === 1 ? "" : "s"}`);
  }

  setFrame(frame: FrameId) {
    this.pushUndo();
    this.frame = frame;
    this.renderAll();
    this.sync();
  }

  setCutting(px: number) {
    this.pushUndo();
    this.cuttingBorder = px;
    this.renderAll();
    this.sync();
  }

  setCaption(partial: Partial<CaptionState>) {
    this.caption = { ...this.caption, ...partial };
    this.renderAll();
    this.sync();
  }

  setLockAspect(v: boolean) {
    this.lockAspect = v;
    this.sync();
  }

  setBrush(
    mode?: BrushMode,
    size?: number,
    opacity?: number,
    hardness?: number,
    shape?: "round" | "square" | "soft",
    color?: string,
    flow?: number,
  ) {
    if (mode) this.brushMode = mode;
    if (size !== undefined) this.brushSize = size;
    if (opacity !== undefined) this.brushOpacity = opacity;
    if (hardness !== undefined) this.brushHardness = hardness;
    if (shape) this.brushShape = shape;
    if (color) this.brushColor = color;
    if (flow !== undefined) this.brushFlow = flow;
    this.sync();
  }

  clearStrokes() {
    const l = this.active();
    if (!l) return;
    this.pushUndo();
    l.strokes = [];
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();
  }

  private async renderRefinedMask(layer: Layer, raw: { data: Uint8Array; width: number; height: number }, tolerance: number): Promise<HTMLImageElement> {
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = raw.width;
    resultCanvas.height = raw.height;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Failed to get result canvas context");

    resultCtx.drawImage(layer.original, 0, 0, raw.width, raw.height);
    const imageData = resultCtx.getImageData(0, 0, raw.width, raw.height);
    const pixels = imageData.data;
    const len = Math.min(raw.data.length, pixels.length / 4);
    for (let i = 0; i < len; i++) {
      pixels[i * 4 + 3] = refineMaskAlpha(raw.data[i], tolerance);
    }
    resultCtx.putImageData(imageData, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to create output blob"))), "image/png");
    });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to load result image"));
      img.src = url;
    });
    URL.revokeObjectURL(url);
    return img;
  }

  setTolerance(v: number) {
    this.bgTolerance = v;
    const l = this.active();
    if (l) {
      l.bgTolerance = v;
      if (l.bgRawMask && l.bgRawMaskKey === getImageCacheKey(l.original)) {
        const raw = l.bgRawMask;
        void this.renderRefinedMask(l, raw, v).then((refined) => {
          if (l.bgTolerance !== v) return;
          l.bgRemovedCache = refined;
          l.current = refined;
          this.invalidateLayerFilterCache(l.id);
          this.renderAll();
          this.syncLight();
        });
      }
    }
    this.sync();
  }

  async removeBackground() {
    const l = this.selectedId ? this.layerById(this.selectedId) : null;
    if (!l) {
      toast.message("Select a photo first, then remove its background.");
      return;
    }

    const originalKey = getImageCacheKey(l.original);
    const currentImageKey = getImageCacheKey(l.current);

    // If we already have a raw AI mask for this original image, re-apply with current tolerance instantaneously
    if (l.bgRawMask && l.bgRawMaskKey === originalKey) {
      try {
        const refined = await this.renderRefinedMask(l, l.bgRawMask, this.bgTolerance);
        this.pushUndo();
        l.bgRemovedCache = refined;
        l.bgRemovedCacheKey = currentImageKey;
        l.current = refined;
        l.bgReplaced = false;
        this.invalidateLayerFilterCache(l.id);
        this.renderAll();
        this.sync();
        toast.success(`Background removed (tolerance ${this.bgTolerance})`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        toast.error(`Background refinement failed: ${msg}`);
      }
      return;
    }

    // If offline and AI model isn't loaded yet, run local corner flood-fill fallback using bgTolerance
    if (!bgRemovalPipeline && typeof navigator !== "undefined" && navigator.onLine === false) {
      useStudio.getState().patch({
        processing: true,
        processingLabel: "Offline — removing backdrop locally...",
      });
      try {
        const fallbackImg = await offlineFloodFillRemoveBg(l.current, this.bgTolerance);
        this.pushUndo();
        l.current = fallbackImg;
        l.bgReplaced = false;
        this.invalidateLayerFilterCache(l.id);
        this.renderAll();
        this.sync();
        toast.warning("Offline mode: used color-based background removal", {
          description: "Adjust Tolerance to refine edges, or reconnect for AI cutout.",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        toast.error(`Offline background removal failed: ${msg}`);
      } finally {
        useStudio.getState().patch({ processing: false, processingLabel: "" });
      }
      return;
    }

    try {
      const isFirstTime = !bgRemovalPipeline;

      useStudio.getState().patch({
        processing: true,
        processingLabel: isFirstTime
          ? "Loading AI model (first time: ~50MB download)..."
          : "Removing background...",
      });

      const canvas = document.createElement("canvas");
      canvas.width = l.current.width;
      canvas.height = l.current.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Failed to get canvas context");
      ctx.drawImage(l.current, 0, 0);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to convert canvas to blob"))), "image/png");
      });

      const pipe = await getBackgroundRemovalPipeline();

      if (!isFirstTime) {
        useStudio.getState().patch({ processingLabel: "Removing background..." });
      }

      const image = await RawImage.fromBlob(blob);
      const output = await pipe(image);

      if (!output || output.length === 0) {
        throw new Error("Model returned no results");
      }

      const result = output[0];
      if (!result || !result.mask) {
        throw new Error("Model returned invalid mask");
      }

      const mask = result.mask;
      const rawBytes = new Uint8Array(mask.data.length);
      for (let i = 0; i < mask.data.length; i++) {
        rawBytes[i] = Math.max(0, Math.min(255, Math.round(mask.data[i])));
      }

      l.bgRawMask = { data: rawBytes, width: image.width, height: image.height };
      l.bgRawMaskKey = originalKey;

      const resultImage = await this.renderRefinedMask(l, l.bgRawMask, this.bgTolerance);

      l.bgRemovedCache = resultImage;
      l.bgRemovedCacheKey = currentImageKey;

      this.pushUndo();
      l.current = resultImage;
      l.bgReplaced = false;
      this.invalidateLayerFilterCache(l.id);
      this.renderAll();
      this.sync();

      toast.success("Background removed! Slide Tolerance to fine-tune edges.");
    } catch (error) {
      console.error("Background removal error:", error);
      // Graceful local fallback when model fails to download (network/CORS/offline)
      try {
        useStudio.getState().patch({ processingLabel: "AI unavailable — using local fallback..." });
        const fallbackImg = await offlineFloodFillRemoveBg(l.current, this.bgTolerance);
        this.pushUndo();
        l.current = fallbackImg;
        l.bgReplaced = false;
        this.invalidateLayerFilterCache(l.id);
        this.renderAll();
        this.sync();
        toast.warning("AI model unavailable — used local color removal instead", {
          description: "Adjust Tolerance to refine edges, or retry when online.",
        });
      } catch {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        toast.error(`Background removal failed: ${errorMessage}`);
      }
    } finally {
      useStudio.getState().patch({
        processing: false,
        processingLabel: "",
      });
    }
  }

  setBackdrop(hex: string) {
    const l = this.selectedId ? this.layerById(this.selectedId) : null;
    if (!l) {
      toast.message("Select a photo first to set its backdrop.");
      return;
    }
    this.pushUndo();
    
    // Handle transparent background
    if (hex === "transparent") {
      l.bgReplaced = false; // No background replacement
      l.bgColor = "#ffffff"; // Default color (won't be used)
    } else {
      l.bgReplaced = true;
      l.bgColor = hex;
    }
    
    // Don't add "transparent" to recent colors
    if (hex !== "transparent") {
      const prev = useStudio.getState().recentColors.filter((c) => c.toLowerCase() !== hex.toLowerCase());
      const next = [hex, ...prev].slice(0, 8);
      persistRecentColors(next);
      useStudio.getState().patch({ recentColors: next });
      if (!l.bgRawMask && !l.bgRemovedCache) {
        toast.message("Tip: click Remove background first to reveal backdrop color");
      }
    }
    
    this.renderAll();
    this.sync();
  }

  setCropAspect(ratio: number) {
    if (!this.crop) this.resetCrop();
    if (!this.crop) return;
    if (ratio <= 0) {
      useStudio.getState().patch({ cropAspectId: "free" });
      this.lockAspect = false;
      this.sync();
      return;
    }
    const maxW = this.canvasW - 32;
    const maxH = this.canvasH - 32;
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }
    w = Math.round(w);
    h = Math.round(h);
    this.crop.x = Math.round((this.canvasW - w) / 2);
    this.crop.y = Math.round((this.canvasH - h) / 2);
    this.crop.w = w;
    this.crop.h = h;
    this.lockAspect = true;
    this.drawOverlay();
    this.sync();
  }

  async restoreBg() {
    const l = this.selectedId ? this.layerById(this.selectedId) : null;
    if (!l) {
      toast.message("Select a photo first to restore its background.");
      return;
    }
    this.pushUndo();
    l.current = l.original;
    this.invalidateLayerFilterCache(l.id);
    l.bgReplaced = false;
    // Clear background removal cache since we're restoring original
    clearBgRemovalCache(l);
    this.renderAll();
    this.sync();
  }

  toggleGuide() {
    this.showGuide = !this.showGuide;
    this.drawOverlay();
    this.sync();
  }

  toggleGrid() {
    this.showGrid = !this.showGrid;
    this.drawOverlay();
    this.sync();
  }

  resetCrop() {
    this.crop = { x: 0, y: 0, w: this.canvasW, h: this.canvasH };
    useStudio.getState().patch({ cropW: this.canvasW, cropH: this.canvasH });
    this.drawOverlay();
    this.sync();
  }

  setCropSize(w: number, h: number, lockAspect = false) {
    if (!this.crop) this.resetCrop();
    if (!this.crop) return;
    let nw = Math.max(MIN_SIZE, Math.min(this.canvasW - this.crop.x, Math.round(w)));
    let nh = Math.max(MIN_SIZE, Math.min(this.canvasH - this.crop.y, Math.round(h)));
    if (lockAspect && this.crop.w > 0) {
      const aspect = this.crop.w / this.crop.h;
      nh = Math.round(nw / aspect);
      if (nh > this.canvasH - this.crop.y) {
        nh = this.canvasH - this.crop.y;
        nw = Math.round(nh * aspect);
      }
    }
    this.crop.w = nw;
    this.crop.h = nh;
    useStudio.getState().patch({ cropW: nw, cropH: nh });
    this.drawOverlay();
    this.sync();
  }

  setLayerSize(w: number, h: number, lockAspect?: boolean) {
    const l = this.selectedId ? this.layerById(this.selectedId) : null;
    if (!l || l.locked) return;
    this.pushUndo();
    const useLock = lockAspect ?? this.lockAspect;
    const nw = Math.max(MIN_SIZE, Math.round(w));
    let nh = Math.max(MIN_SIZE, Math.round(h));
    if (useLock && l.aspect > 0) {
      nh = Math.round(nw / l.aspect);
    }
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    l.w = nw;
    l.h = nh;
    l.x = cx - nw / 2;
    l.y = cy - nh / 2;
    this.invalidateCache();
    this.renderStudio();
    this.drawOverlay();
    this.sync();
  }

  applyCrop() {
    if (!this.crop || !this.main) return;
    this.pushUndo();
    const cr = this.crop;
    this.layers.forEach((l) => {
      l.x -= cr.x;
      l.y -= cr.y;
    });
    this.canvasW = Math.round(cr.w);
    this.canvasH = Math.round(cr.h);
    this.presetId = "custom";
    this.applyCanvasSize(this.canvasW, this.canvasH, false);
    this.crop = null;
    this.marquee = null;
    this.compareOriginal = false;
    useStudio.getState().patch({ compareOriginal: false });
    this.tool = "select";
    this.renderAll();
    this.sync();
    toast.success("Canvas cropped");
  }

  async cropLayerToMarquee() {
    const l = this.active();
    if (!l || !this.marquee) {
      toast.message("Draw a selection first.");
      return;
    }
    const rawMr = this.marquee;
    const x0 = Math.max(l.x, rawMr.x);
    const y0 = Math.max(l.y, rawMr.y);
    const x1 = Math.min(l.x + l.w, rawMr.x + rawMr.w);
    const y1 = Math.min(l.y + l.h, rawMr.y + rawMr.h);
    const mr: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    if (mr.w < 8 || mr.h < 8) {
      toast.message("Selection must overlap the active photo.");
      return;
    }
    this.pushUndo();
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(mr.w));
    off.height = Math.max(1, Math.round(mr.h));
    const x = off.getContext("2d");
    if (!x) return;
    const sx = l.current.width / Math.max(1, l.w);
    const sy = l.current.height / Math.max(1, l.h);

    if (this.marqueeType === "ellipse") {
      x.save();
      x.beginPath();
      x.ellipse(off.width / 2, off.height / 2, off.width / 2, off.height / 2, 0, 0, Math.PI * 2);
      x.clip();
    }

    x.drawImage(
      l.current,
      (mr.x - l.x) * sx,
      (mr.y - l.y) * sy,
      mr.w * sx,
      mr.h * sy,
      0,
      0,
      off.width,
      off.height,
    );

    if (this.marqueeType === "ellipse") {
      x.restore();
    }

    l.current = await canvasToImage(off);
    l.strokes = [];
    this.invalidateLayerFilterCache(l.id);
    clearBgRemovalCache(l);
    l.x = mr.x;
    l.y = mr.y;
    l.w = mr.w;
    l.h = mr.h;
    l.aspect = mr.w / Math.max(1, mr.h);
    this.marquee = null;
    this.renderAll();
    this.sync();
  }

  fillMarquee(color = "#ffffff") {
    const l = this.active();
    if (!l || !this.marquee || this.marquee.w < 4 || this.marquee.h < 4) {
      toast.message("Draw a selection over the photo first.");
      return;
    }
    this.pushUndo();
    l.strokes.push({
      type: "fill-shape",
      shape: this.marqueeType === "ellipse" ? "ellipse" : "rect",
      x: this.marquee.x - l.x,
      y: this.marquee.y - l.y,
      w: this.marquee.w,
      h: this.marquee.h,
      color,
      mode: "paint",
      size: 1,
      opacity: 1,
      hardness: 1,
      brushShape: "round",
    });
    this.marquee = null;
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();
  }

  clearMarquee() {
    this.marquee = null;
    this.drawOverlay();
    this.sync();
  }

  centerAll() {
    if (!this.layers.length) return;
    this.pushUndo();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    this.layers.forEach((l) => {
      minX = Math.min(minX, l.x);
      minY = Math.min(minY, l.y);
      maxX = Math.max(maxX, l.x + l.w);
      maxY = Math.max(maxY, l.y + l.h);
    });
    const dx = (this.canvasW - (maxX - minX)) / 2 - minX;
    const dy = (this.canvasH - (maxY - minY)) / 2 - minY;
    this.layers.forEach((l) => {
      l.x = Math.round(l.x + dx);
      l.y = Math.round(l.y + dy);
    });
    this.renderAll();
    this.sync();
  }

  nudge(dx: number, dy: number) {
    if (this.page === "print") {
      const t = this.tiles.find((x) => x.id === this.selectedTileId);
      if (!t || t.locked) return;
      t.x += dx;
      t.y += dy;
      this.renderPrint();
      this.drawPrintOverlay();
      this.sync();
      return;
    }
    const l = this.active();
    if (!l || l.locked) return;
    l.x += dx;
    l.y += dy;
    this.renderAll();
    this.sync();
  }

  setPaper(id: PaperId) {
    if (this.paperId === id) return;
    this.confirmRepack(() => {
      this.paperId = id;
      this.repackPrint();
      this.renderPrint();
      this.drawPrintOverlay();
      this.sync();
      requestAnimationFrame(() => {
        this.fitPrintView();
      });
    });
  }

  setCopies(n: number) {
    const newCopies = Math.max(1, Math.min(48, n));
    if (this.copies === newCopies && this.packMode === "copies") return;
    this.confirmRepack(() => {
      this.copies = newCopies;
      this.packMode = "copies";
      this.repackPrint();
      this.sync();
    });
  }

  setPackMode(mode: PrintPackMode) {
    if (this.packMode === mode) return;
    this.confirmRepack(() => {
      this.packMode = mode;
      this.repackPrint();
      this.sync();
    });
  }

  setGap(mm: number) {
    if (this.gapMm === mm) return;
    this.confirmRepack(() => {
      this.gapMm = mm;
      this.repackPrint();
      this.sync();
    });
  }

  setMargin(mm: number) {
    if (this.marginMm === mm) return;
    this.confirmRepack(() => {
      this.marginMm = mm;
      this.repackPrint();
      this.sync();
    });
  }

  setPrintFlags(partial: { cutGuides?: boolean; cornerMarks?: boolean; trimmerLines?: boolean }) {
    if (partial.cutGuides !== undefined) this.cutGuides = partial.cutGuides;
    if (partial.cornerMarks !== undefined) this.cornerMarks = partial.cornerMarks;
    if (partial.trimmerLines !== undefined) this.trimmerLines = partial.trimmerLines;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  /**
   * Computes optimal non-overlapping tile placements on a sheet using:
   * 1) All upright grid
   * 2) All 90°-rotated grid
   * 3) Mixed horizontal strip (upright rows + rotated rows filling leftover bottom space)
   * 4) Mixed vertical strip (upright cols + rotated cols filling leftover right space)
   * Returns the candidate that fits the MOST tiles (tie-breaking on tighter/balanced aspect fit).
   */
  private computeOptimalPlacements(
    tileW: number,
    tileH: number,
    sheetW: number,
    sheetH: number,
    margin: number,
    gap: number,
    footerReserve: number,
  ): Array<{ x: number; y: number; w: number; h: number; rotation: number }> {
    const usableW = Math.max(1, sheetW - margin * 2);
    const usableH = Math.max(1, sheetH - margin * 2 - footerReserve);
    const w0 = Math.max(1, Math.round(tileW));
    const h0 = Math.max(1, Math.round(tileH));
    const w1 = h0;
    const h1 = w0;

    type Slot = { x: number; y: number; w: number; h: number; rotation: number };
    const candidates: Slot[][] = [];

    const buildGrid = (tw: number, th: number, rot: number): Slot[] => {
      const cols = Math.floor((usableW + gap) / (tw + gap));
      const rows = Math.floor((usableH + gap) / (th + gap));
      if (cols <= 0 || rows <= 0) return [];
      const slots: Slot[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          slots.push({
            x: c * (tw + gap),
            y: r * (th + gap),
            w: tw,
            h: th,
            rotation: rot,
          });
        }
      }
      return slots;
    };

    // 1 & 2: Pure upright and pure rotated
    candidates.push(buildGrid(w0, h0, 0));
    candidates.push(buildGrid(w1, h1, 90));

    // 3: Mixed horizontal strips (k rows of primary + fill bottom remainder with rotated)
    const tryMixedRows = (pw: number, ph: number, pr: number, sw: number, sh: number, sr: number) => {
      const pCols = Math.floor((usableW + gap) / (pw + gap));
      const maxPRows = Math.floor((usableH + gap) / (ph + gap));
      const sCols = Math.floor((usableW + gap) / (sw + gap));
      if (pCols <= 0 || sCols <= 0) return;
      for (let pRows = 1; pRows <= maxPRows; pRows++) {
        const usedH = pRows * ph + (pRows - 1) * gap;
        const remH = usableH - usedH - gap;
        const sRows = remH >= sh ? Math.floor((remH + gap) / (sh + gap)) : 0;
        if (sRows <= 0) continue;
        const slots: Slot[] = [];
        for (let r = 0; r < pRows; r++) {
          for (let c = 0; c < pCols; c++) {
            slots.push({ x: c * (pw + gap), y: r * (ph + gap), w: pw, h: ph, rotation: pr });
          }
        }
        const yOff = usedH + gap;
        for (let r = 0; r < sRows; r++) {
          for (let c = 0; c < sCols; c++) {
            slots.push({ x: c * (sw + gap), y: yOff + r * (sh + gap), w: sw, h: sh, rotation: sr });
          }
        }
        candidates.push(slots);
      }
    };

    // 4: Mixed vertical strips (k cols of primary + fill right remainder with rotated)
    const tryMixedCols = (pw: number, ph: number, pr: number, sw: number, sh: number, sr: number) => {
      const pRows = Math.floor((usableH + gap) / (ph + gap));
      const maxPCols = Math.floor((usableW + gap) / (pw + gap));
      const sRows = Math.floor((usableH + gap) / (sh + gap));
      if (pRows <= 0 || sRows <= 0) return;
      for (let pCols = 1; pCols <= maxPCols; pCols++) {
        const usedW = pCols * pw + (pCols - 1) * gap;
        const remW = usableW - usedW - gap;
        const sCols = remW >= sw ? Math.floor((remW + gap) / (sw + gap)) : 0;
        if (sCols <= 0) continue;
        const slots: Slot[] = [];
        for (let r = 0; r < pRows; r++) {
          for (let c = 0; c < pCols; c++) {
            slots.push({ x: c * (pw + gap), y: r * (ph + gap), w: pw, h: ph, rotation: pr });
          }
        }
        const xOff = usedW + gap;
        for (let r = 0; r < sRows; r++) {
          for (let c = 0; c < sCols; c++) {
            slots.push({ x: xOff + c * (sw + gap), y: r * (sh + gap), w: sw, h: sh, rotation: sr });
          }
        }
        candidates.push(slots);
      }
    };

    tryMixedRows(w0, h0, 0, w1, h1, 90);
    tryMixedRows(w1, h1, 90, w0, h0, 0);
    tryMixedCols(w0, h0, 0, w1, h1, 90);
    tryMixedCols(w1, h1, 90, w0, h0, 0);

    // Pick candidate with highest count; prefer pure upright on ties, then smaller bounding box
    let best: Slot[] = candidates[0] ?? [];
    for (const c of candidates) {
      if (c.length > best.length) {
        best = c;
      } else if (c.length === best.length && c.length > 0) {
        const cRot = c.filter((s) => s.rotation !== 0).length;
        const bRot = best.filter((s) => s.rotation !== 0).length;
        if (cRot < bRot) best = c;
      }
    }

    if (!best.length) return [];

    // Center the winning layout symmetrically inside the printable area
    const maxX = Math.max(...best.map((s) => s.x + s.w));
    const maxY = Math.max(...best.map((s) => s.y + s.h));
    const offX = margin + (usableW - maxX) / 2;
    const offY = margin + (usableH - maxY) / 2;
    return best.map((s) => ({
      ...s,
      x: Math.round(s.x + offX),
      y: Math.round(s.y + offY),
    }));
  }

  private getFooterReservePx(): number {
    const shop = useStudio.getState().shop;
    return shop.footerOnSheet && shop.name ? 38 : 0;
  }

  private buildTileSources(count: number): TileSource[] {
    const visibleLayers = this.layers.filter((l) => l.visible);
    if (this.packMode === "each-layer") {
      return visibleLayers.length ? visibleLayers.map((l) => l.id) : ["composite"];
    }
    if (this.packMode === "mixed" && visibleLayers.length > 0) {
      return Array.from({ length: Math.max(1, count) }, (_, i) => visibleLayers[i % visibleLayers.length].id);
    }
    return Array.from({ length: Math.max(1, count) }, () => "composite");
  }

  maxYield() {
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const margin = mmToPx(this.marginMm);
    const gap = mmToPx(this.gapMm);
    const footer = this.getFooterReservePx();

    const slots = this.computeOptimalPlacements(
      this.canvasW,
      this.canvasH,
      sheetW,
      sheetH,
      margin,
      gap,
      footer,
    );

    if (!slots.length) {
      toast.warning("Tile is larger than printable paper area");
      return;
    }

    this.pushUndo();
    const sources = this.buildTileSources(slots.length);
    this.tiles = slots.map((s, i) => ({
      id: uid("tile"),
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      rotation: s.rotation,
      source: this.packMode === "each-layer" ? sources[i % sources.length] : sources[i] ?? "composite",
      locked: false,
    }));
    this.selectedTileId = this.tiles[0]?.id ?? null;
    this.selectedTileIds = this.selectedTileId ? [this.selectedTileId] : [];
    this.copies = this.tiles.length;
    this.tilesModified = false;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();

    const rotatedCount = slots.filter((s) => s.rotation !== 0).length;
    const hint = rotatedCount > 0 && rotatedCount < slots.length
      ? " (mixed orientation)"
      : rotatedCount === slots.length
        ? " (auto-rotated 90°)"
        : "";
    toast.success(`Smart-packed ${slots.length} photos${hint}`);
  }

  smartLayout(mode: "smart" | "tight" | "spread" | "center") {
    if (!this.tiles.length) {
      this.maxYield();
      return;
    }
    this.pushUndo();
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const margin = mmToPx(this.marginMm);
    const gap = mode === "tight" ? 0 : mmToPx(this.gapMm);
    const footer = this.getFooterReservePx();
    const usableW = Math.max(1, sheetW - margin * 2);
    const usableH = Math.max(1, sheetH - margin * 2 - footer);

    if (mode === "smart") {
      const slots = this.computeOptimalPlacements(
        this.canvasW,
        this.canvasH,
        sheetW,
        sheetH,
        margin,
        gap,
        footer,
      );
      if (slots.length >= this.tiles.length) {
        const subset = slots.slice(0, this.tiles.length);
        // Re-center just the used subset cleanly
        const minX = Math.min(...subset.map((s) => s.x));
        const minY = Math.min(...subset.map((s) => s.y));
        const maxX = Math.max(...subset.map((s) => s.x + s.w));
        const maxY = Math.max(...subset.map((s) => s.y + s.h));
        const ox = margin + (usableW - (maxX - minX)) / 2 - minX;
        const oy = margin + (usableH - (maxY - minY)) / 2 - minY;
        this.tiles.forEach((t, i) => {
          const s = subset[i];
          t.x = Math.round(s.x + ox);
          t.y = Math.round(s.y + oy);
          t.w = s.w;
          t.h = s.h;
          t.rotation = s.rotation;
        });
      } else {
        // Fallback: balanced grid scaling tiles down slightly if needed to fit ALL cleanly on sheet
        const count = this.tiles.length;
        const aspect = this.canvasW / Math.max(1, this.canvasH);
        let bestCols = 1;
        let bestScale = 0;
        for (let cols = 1; cols <= count; cols++) {
          const rows = Math.ceil(count / cols);
          const cellW = (usableW - (cols - 1) * gap) / cols;
          const cellH = (usableH - (rows - 1) * gap) / rows;
          if (cellW <= 10 || cellH <= 10) continue;
          const s = Math.min(cellW / Math.max(1, this.canvasW), cellH / Math.max(1, this.canvasH));
          if (s > bestScale) {
            bestScale = s;
            bestCols = cols;
          }
        }
        const rows = Math.ceil(count / bestCols);
        const tw = Math.max(24, Math.round(this.canvasW * bestScale));
        const th = Math.max(24, Math.round(tw / Math.max(0.05, aspect)));
        const gridW = bestCols * tw + (bestCols - 1) * gap;
        const gridH = rows * th + (rows - 1) * gap;
        const sx = margin + (usableW - gridW) / 2;
        const sy = margin + (usableH - gridH) / 2;
        this.tiles.forEach((t, i) => {
          const r = Math.floor(i / bestCols);
          const c = i % bestCols;
          t.w = tw;
          t.h = th;
          t.rotation = 0;
          t.x = Math.round(sx + c * (tw + gap));
          t.y = Math.round(sy + r * (th + gap));
        });
        toast.message(`Auto-scaled ${count} tiles to fit full sheet`);
      }
    } else {
      const tileW = this.tiles[0].w;
      const tileH = this.tiles[0].h;
      const cols = Math.max(1, Math.min(this.tiles.length, Math.floor((usableW + gap) / Math.max(1, tileW + gap))));
      const rows = Math.ceil(this.tiles.length / cols);

      if (mode === "tight") {
        this.tiles.forEach((t, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          t.x = Math.round(margin + c * tileW);
          t.y = Math.round(margin + r * tileH);
        });
      } else if (mode === "spread") {
        const effGapX = cols > 1 ? Math.max(0, (usableW - cols * tileW) / (cols - 1)) : 0;
        const effGapY = rows > 1 ? Math.max(0, (usableH - rows * tileH) / (rows - 1)) : 0;
        const startX = cols === 1 ? margin + (usableW - tileW) / 2 : margin;
        const startY = rows === 1 ? margin + (usableH - tileH) / 2 : margin;
        this.tiles.forEach((t, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          t.x = Math.round(startX + c * (tileW + effGapX));
          t.y = Math.round(startY + r * (tileH + effGapY));
        });
      } else {
        // center
        const gridW = cols * tileW + (cols - 1) * gap;
        const gridH = rows * tileH + (rows - 1) * gap;
        const sx = margin + (usableW - gridW) / 2;
        const sy = margin + (usableH - gridH) / 2;
        this.tiles.forEach((t, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          t.x = Math.round(sx + c * (tileW + gap));
          t.y = Math.round(sy + r * (tileH + gap));
        });
      }
    }

    this.tilesModified = false;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  swapPaperOrientation() {
    const paper = this.currentPaper();
    if (this.paperId === "4x6") {
      this.setPaper("6x4");
      return;
    }
    if (this.paperId === "6x4") {
      this.setPaper("4x6");
      return;
    }
    this.setCustomPaper(paper.hMm, paper.wMm);
  }

  setSpacingPreset(marginMm: number, gapMm: number) {
    this.marginMm = marginMm;
    this.gapMm = gapMm;
    this.repackPrint();
    this.sync();
  }

  setAutoReflowPrint(enabled: boolean) {
    useStudio.getState().patch({ autoReflowPrint: enabled });
  }

  repackPrint() {
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const gap = mmToPx(this.gapMm);
    const margin = mmToPx(this.marginMm);
    const tileW = this.canvasW;
    const tileH = this.canvasH;

    const visibleLayers = this.layers.filter((l) => l.visible);
    const sources: TileSource[] = (() => {
      if (this.packMode === "each-layer") {
        return visibleLayers.length ? visibleLayers.map((l) => l.id) : ["composite"];
      }
      if (this.packMode === "mixed" && visibleLayers.length > 0) {
        const countMixed = Math.max(1, this.copies);
        return Array.from({ length: countMixed }, (_, i) => visibleLayers[i % visibleLayers.length].id);
      }
      return Array.from({ length: Math.max(1, this.copies) }, () => "composite");
    })();

    const count = Math.max(1, sources.length);
    const usableW = sheetW - margin * 2;
    let cols = Math.max(1, Math.floor((usableW + gap) / (tileW + gap)));
    if (this.paperId === "4x6") cols = count <= 8 ? 2 : 3;
    if (this.paperId === "6x4") cols = count <= 6 ? 3 : 4;
    cols = Math.max(1, Math.min(cols, count));
    const rows = Math.ceil(count / cols);
    const gridW = cols * tileW + (cols - 1) * gap;
    const gridH = rows * tileH + (rows - 1) * gap;
    const startX = (sheetW - gridW) / 2;
    const startY = (sheetH - gridH) / 2;

    this.tiles = [];
    let n = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (n >= count) break;
        this.tiles.push({
          id: uid("tile"),
          x: Math.round(startX + c * (tileW + gap)),
          y: Math.round(startY + r * (tileH + gap)),
          w: Math.round(tileW),
          h: Math.round(tileH),
          rotation: 0,
          source: sources[n] ?? "composite",
          locked: false,
        });
        n++;
      }
    }
    this.selectedTileId = this.tiles[0]?.id ?? null;
    this.selectedTileIds = this.selectedTileId ? [this.selectedTileId] : [];
    this.copies = this.tiles.length;
    this.tilesModified = false;
    this.renderPrint();
    this.drawPrintOverlay();
  }

  addTile(source?: TileSource) {
    this.pushUndo();
    const paper = this.currentPaper();
    const tileW = this.canvasW;
    const tileH = this.canvasH;
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const last = this.tiles[this.tiles.length - 1];
    const tile: PrintTile = {
      id: uid("tile"),
      x: last ? Math.min(sheetW - tileW - 8, last.x + 22) : Math.round((sheetW - tileW) / 2),
      y: last ? Math.min(sheetH - tileH - 8, last.y + 22) : Math.round((sheetH - tileH) / 2),
      w: tileW,
      h: tileH,
      rotation: 0,
      source: source ?? this.selectedId ?? "composite",
      locked: false,
    };
    this.tiles.push(tile);
    this.selectedTileId = tile.id;
    this.selectedTileIds = [tile.id];
    this.copies = this.tiles.length;
    if (useStudio.getState().autoReflowPrint && this.tiles.length > 1) {
      this.reflowExistingTilesSilent();
    }
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  /** Intelligently places existing tiles (keeping their sources) to utilize the full sheet cleanly. */
  private reflowExistingTilesSilent() {
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const margin = mmToPx(this.marginMm);
    const gap = mmToPx(this.gapMm);
    const footer = this.getFooterReservePx();
    const usableW = Math.max(1, sheetW - margin * 2);
    const usableH = Math.max(1, sheetH - margin * 2 - footer);

    const slots = this.computeOptimalPlacements(
      this.canvasW,
      this.canvasH,
      sheetW,
      sheetH,
      margin,
      gap,
      footer,
    );

    if (slots.length >= this.tiles.length) {
      const subset = slots.slice(0, this.tiles.length);
      const minX = Math.min(...subset.map((s) => s.x));
      const minY = Math.min(...subset.map((s) => s.y));
      const maxX = Math.max(...subset.map((s) => s.x + s.w));
      const maxY = Math.max(...subset.map((s) => s.y + s.h));
      const ox = margin + (usableW - (maxX - minX)) / 2 - minX;
      const oy = margin + (usableH - (maxY - minY)) / 2 - minY;
      this.tiles.forEach((t, i) => {
        const s = subset[i];
        t.x = Math.round(s.x + ox);
        t.y = Math.round(s.y + oy);
        t.w = s.w;
        t.h = s.h;
        t.rotation = s.rotation;
      });
    } else {
      const count = this.tiles.length;
      const aspect = this.canvasW / Math.max(1, this.canvasH);
      let bestCols = 1;
      let bestScale = 0;
      for (let cols = 1; cols <= count; cols++) {
        const rows = Math.ceil(count / cols);
        const cellW = (usableW - (cols - 1) * gap) / cols;
        const cellH = (usableH - (rows - 1) * gap) / rows;
        if (cellW <= 10 || cellH <= 10) continue;
        const s = Math.min(cellW / Math.max(1, this.canvasW), cellH / Math.max(1, this.canvasH));
        if (s > bestScale) {
          bestScale = s;
          bestCols = cols;
        }
      }
      const rows = Math.ceil(count / bestCols);
      const tw = Math.max(24, Math.round(this.canvasW * bestScale));
      const th = Math.max(24, Math.round(tw / Math.max(0.05, aspect)));
      const gridW = bestCols * tw + (bestCols - 1) * gap;
      const gridH = rows * th + (rows - 1) * gap;
      const sx = margin + (usableW - gridW) / 2;
      const sy = margin + (usableH - gridH) / 2;
      this.tiles.forEach((t, i) => {
        const r = Math.floor(i / bestCols);
        const c = i % bestCols;
        t.w = tw;
        t.h = th;
        t.rotation = 0;
        t.x = Math.round(sx + c * (tw + gap));
        t.y = Math.round(sy + r * (th + gap));
      });
    }
  }

  rotateTile() {
    const targets =
      this.selectedTileIds.length > 0
        ? this.tiles.filter((x) => this.selectedTileIds.includes(x.id) && !x.locked)
        : this.tiles.filter((x) => x.id === this.selectedTileId && !x.locked);
    if (!targets.length) return;
    this.pushUndo();
    targets.forEach((t) => {
      const cx = t.x + t.w / 2;
      const cy = t.y + t.h / 2;
      const w = t.w;
      t.w = t.h;
      t.h = w;
      t.x = Math.round(cx - t.w / 2);
      t.y = Math.round(cy - t.h / 2);
      t.rotation = (t.rotation + 90) % 360;
    });
    this.tilesModified = true;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  duplicateTile() {
    const t = this.tiles.find((x) => x.id === this.selectedTileId);
    if (!t) return;
    this.pushUndo();
    const copy: PrintTile = { ...t, id: uid("tile"), x: t.x + 18, y: t.y + 18 };
    this.tiles.push(copy);
    this.selectedTileId = copy.id;
    this.selectedTileIds = [copy.id];
    this.copies = this.tiles.length;
    if (useStudio.getState().autoReflowPrint && this.tiles.length > 1) {
      this.reflowExistingTilesSilent();
    }
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  deleteTile() {
    if (!this.tiles.length) return;
    const idsToDelete =
      this.selectedTileIds.length > 0
        ? new Set(this.selectedTileIds)
        : this.selectedTileId
          ? new Set([this.selectedTileId])
          : new Set<string>();
    if (!idsToDelete.size) return;

    this.pushUndo();
    this.tiles = this.tiles.filter((t) => !idsToDelete.has(t.id));
    this.selectedTileId = this.tiles[0]?.id ?? null;
    this.selectedTileIds = this.selectedTileId ? [this.selectedTileId] : [];
    this.copies = this.tiles.length;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  setTileSource(source: TileSource) {
    // If multiple tiles selected, update all of them
    if (this.selectedTileIds.length > 1) {
      this.pushUndo();
      this.selectedTileIds.forEach((id) => {
        const t = this.tiles.find((x) => x.id === id);
        if (t) t.source = source;
      });
      this.renderPrint();
      this.drawPrintOverlay();
      this.sync();
      toast.success(`Updated source for ${this.selectedTileIds.length} tiles`);
      return;
    }
    
    // Single tile
    const t = this.tiles.find((x) => x.id === this.selectedTileId);
    if (!t) return;
    t.source = source;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  alignTiles(how: "left" | "right" | "top" | "bottom" | "hcenter" | "vcenter" | "distribute-h" | "distribute-v") {
    if (this.tiles.length < 2 && how.startsWith("distribute")) return;
    this.pushUndo();
    const ts = this.tiles;
    if (how === "left") {
      const m = Math.min(...ts.map((t) => t.x));
      ts.forEach((t) => (t.x = m));
    } else if (how === "right") {
      const m = Math.max(...ts.map((t) => t.x + t.w));
      ts.forEach((t) => (t.x = m - t.w));
    } else if (how === "top") {
      const m = Math.min(...ts.map((t) => t.y));
      ts.forEach((t) => (t.y = m));
    } else if (how === "bottom") {
      const m = Math.max(...ts.map((t) => t.y + t.h));
      ts.forEach((t) => (t.y = m - t.h));
    } else if (how === "hcenter") {
      const paper = this.currentPaper();
      const sheetW = mmToPx(paper.wMm);
      ts.forEach((t) => (t.x = (sheetW - t.w) / 2));
    } else if (how === "vcenter") {
      const paper = this.currentPaper();
      const sheetH = mmToPx(paper.hMm);
      ts.forEach((t) => (t.y = (sheetH - t.h) / 2));
    } else if (how === "distribute-h") {
      const sorted = [...ts].sort((a, b) => a.x - b.x);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.x + last.w - first.x;
      const used = sorted.reduce((s, t) => s + t.w, 0);
      const gap = (span - used) / Math.max(1, sorted.length - 1);
      let x = first.x;
      sorted.forEach((t) => {
        t.x = x;
        x += t.w + gap;
      });
    } else if (how === "distribute-v") {
      const sorted = [...ts].sort((a, b) => a.y - b.y);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.y + last.h - first.y;
      const used = sorted.reduce((s, t) => s + t.h, 0);
      const gap = (span - used) / Math.max(1, sorted.length - 1);
      let y = first.y;
      sorted.forEach((t) => {
        t.y = y;
        y += t.h + gap;
      });
    }
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  // Multi-selection methods
  selectAllTiles() {
    this.selectedTileIds = this.tiles.map((t) => t.id);
    this.selectedTileId = this.tiles[0]?.id ?? null;
    this.drawPrintOverlay();
    this.sync();
    toast.message(`Selected ${this.tiles.length} tiles`);
  }

  deselectAllTiles() {
    this.selectedTileIds = [];
    this.selectedTileId = null;
    this.drawPrintOverlay();
    this.sync();
  }

  toggleTileSelection(id: string, addToSelection: boolean = false) {
    if (addToSelection) {
      const idx = this.selectedTileIds.indexOf(id);
      if (idx >= 0) {
        // Remove from selection
        this.selectedTileIds = this.selectedTileIds.filter((tid) => tid !== id);
        // Update primary selection to first remaining tile
        this.selectedTileId = this.selectedTileIds[0] ?? null;
      } else {
        // Add to selection
        this.selectedTileIds.push(id);
        this.selectedTileId = id;
      }
    } else {
      this.selectedTileIds = [id];
      this.selectedTileId = id;
    }
    this.drawPrintOverlay();
    this.sync();
  }

  deleteSelectedTiles() {
    if (this.selectedTileIds.length === 0) {
      this.deleteTile(); // Fall back to single selection
      return;
    }
    
    const count = this.selectedTileIds.length;
    const allTiles = this.tiles.length;
    
    // Warning when deleting all tiles or many tiles
    if (count === allTiles || count >= 5) {
      // Show custom UI dialog instead of browser confirm
      useStudio.getState().patch({
        deleteConfirmOpen: true,
        pendingDeleteCount: count,
        pendingDeleteIsAll: count === allTiles
      });
      return;
    }
    
    // Delete without confirmation for < 5 tiles
    this.performDeleteSelected();
  }

  // Actual delete logic (called after confirmation or directly for small deletes)
  performDeleteSelected() {
    const count = this.selectedTileIds.length;
    this.pushUndo();
    this.tiles = this.tiles.filter((t) => !this.selectedTileIds.includes(t.id));
    this.selectedTileIds = [];
    this.selectedTileId = this.tiles[0]?.id ?? null;
    this.copies = this.tiles.length;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    toast.success(`Deleted ${count} tile${count > 1 ? 's' : ''}`);
  }

  alignSelectedTiles(how: "left" | "right" | "top" | "bottom" | "hcenter" | "vcenter" | "distribute-h" | "distribute-v") {
    const selected = this.selectedTileIds.length > 0
      ? this.tiles.filter((t) => this.selectedTileIds.includes(t.id))
      : this.tiles;
    
    if (selected.length < 2 && how.startsWith("distribute")) {
      toast.message("Select at least 2 tiles to distribute");
      return;
    }
    
    this.pushUndo();
    const ts = selected;
    if (how === "left") {
      const m = Math.min(...ts.map((t) => t.x));
      ts.forEach((t) => (t.x = m));
    } else if (how === "right") {
      const m = Math.max(...ts.map((t) => t.x + t.w));
      ts.forEach((t) => (t.x = m - t.w));
    } else if (how === "top") {
      const m = Math.min(...ts.map((t) => t.y));
      ts.forEach((t) => (t.y = m));
    } else if (how === "bottom") {
      const m = Math.max(...ts.map((t) => t.y + t.h));
      ts.forEach((t) => (t.y = m - t.h));
    } else if (how === "hcenter") {
      const paper = this.currentPaper();
      const sheetW = mmToPx(paper.wMm);
      ts.forEach((t) => (t.x = (sheetW - t.w) / 2));
    } else if (how === "vcenter") {
      const paper = this.currentPaper();
      const sheetH = mmToPx(paper.hMm);
      ts.forEach((t) => (t.y = (sheetH - t.h) / 2));
    } else if (how === "distribute-h") {
      const sorted = [...ts].sort((a, b) => a.x - b.x);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.x + last.w - first.x;
      const used = sorted.reduce((s, t) => s + t.w, 0);
      const gap = (span - used) / Math.max(1, sorted.length - 1);
      let x = first.x;
      sorted.forEach((t) => {
        t.x = x;
        x += t.w + gap;
      });
    } else if (how === "distribute-v") {
      const sorted = [...ts].sort((a, b) => a.y - b.y);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.y + last.h - first.y;
      const used = sorted.reduce((s, t) => s + t.h, 0);
      const gap = (span - used) / Math.max(1, sorted.length - 1);
      let y = first.y;
      sorted.forEach((t) => {
        t.y = y;
        y += t.h + gap;
      });
    }
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    toast.success(`Aligned ${ts.length} tiles`);
  }

  // Smart arrangement presets
  arrangeGrid() {
    const selected = this.selectedTileIds.length > 0
      ? this.tiles.filter((t) => this.selectedTileIds.includes(t.id))
      : this.tiles;
    
    if (selected.length === 0) return;
    this.pushUndo();
    const paper = this.currentPaper();
    const sheetW = mmToPx(paper.wMm);
    const margin = mmToPx(this.marginMm);
    const gap = mmToPx(this.gapMm);
    
    // Calculate optimal grid
    const tileW = selected[0].w;
    const tileH = selected[0].h;
    const cols = Math.max(1, Math.floor((sheetW - 2 * margin + gap) / Math.max(1, tileW + gap)));

    selected.forEach((t, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      t.x = Math.round(margin + col * (tileW + gap));
      t.y = Math.round(margin + row * (tileH + gap));
    });
    
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    toast.success(`Arranged ${selected.length} tiles in grid`);
  }

  arrangeCircle() {
    const selected = this.selectedTileIds.length > 0
      ? this.tiles.filter((t) => this.selectedTileIds.includes(t.id))
      : this.tiles;

    if (selected.length < 3) {
      toast.message("Need at least 3 tiles for circle arrangement");
      return;
    }
    this.pushUndo();
    const paper = this.currentPaper();
    const sheetW = mmToPx(paper.wMm);
    const sheetH = mmToPx(paper.hMm);
    const margin = mmToPx(this.marginMm);
    const centerX = sheetW / 2;
    const centerY = sheetH / 2;

    const maxHalfW = Math.max(...selected.map((t) => t.w / 2));
    const maxHalfH = Math.max(...selected.map((t) => t.h / 2));
    const maxRadiusX = Math.max(0, centerX - maxHalfW - margin);
    const maxRadiusY = Math.max(0, centerY - maxHalfH - margin);
    const radius = Math.min(maxRadiusX, maxRadiusY);

    const minNonOverlapRadius =
      (Math.max(...selected.map((t) => Math.max(t.w, t.h))) + mmToPx(this.gapMm)) /
      Math.max(0.01, 2 * Math.sin(Math.PI / selected.length));

    selected.forEach((t, i) => {
      const angle = (i / selected.length) * 2 * Math.PI - Math.PI / 2;
      const x = centerX + Math.cos(angle) * radius - t.w / 2;
      const y = centerY + Math.sin(angle) * radius - t.h / 2;
      t.x = Math.round(Math.max(margin, Math.min(sheetW - margin - t.w, x)));
      t.y = Math.round(Math.max(margin, Math.min(sheetH - margin - t.h, y)));
    });

    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    if (radius < minNonOverlapRadius * 0.9) {
      toast.warning("Arranged in circle — tiles overlap on this paper size");
    } else {
      toast.success(`Arranged ${selected.length} tiles in circle`);
    }
  }

  private captureImages(): Map<string, { current: HTMLImageElement; original: HTMLImageElement }> {
    const map = new Map<string, { current: HTMLImageElement; original: HTMLImageElement }>();
    for (const l of this.layers) {
      map.set(l.id, { current: l.current, original: l.original });
    }
    return map;
  }

  private snapshot(): Snapshot {
    const ui = useStudio.getState();
    return {
      canvasW: this.canvasW,
      canvasH: this.canvasH,
      presetId: this.presetId,
      customPresetW: ui.customPresetW,
      customPresetH: ui.customPresetH,
      frame: this.frame,
      cuttingBorder: this.cuttingBorder,
      caption: { ...this.caption },
      selectedId: this.selectedId,
      selectedTileIds: [...this.selectedTileIds],
      page: this.page,
      tool: this.tool,
      sidebar: ui.sidebar,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      printZoom: this.printZoom,
      printPanX: this.printPanX,
      printPanY: this.printPanY,
      showGuide: this.showGuide,
      showGrid: this.showGrid,
      gridType: this.gridType,
      gridSpacing: this.gridSpacing,
      gridOpacity: this.gridOpacity,
      showMeasurementRulers: ui.showMeasurementRulers,
      showPrintRulers: ui.showPrintRulers,
      faceDetectionEnabled: this.faceDetectionEnabled,
      paperId: this.paperId,
      customPaperWMm: this.customPaperWMm,
      customPaperHMm: this.customPaperHMm,
      gapMm: this.gapMm,
      marginMm: this.marginMm,
      packMode: this.packMode,
      copies: this.copies,
      printTiles: this.tiles.map((t) => ({ ...t })),
      layers: this.layers.map((l) => ({
        id: l.id,
        filename: l.filename,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        aspect: l.aspect,
        visible: l.visible,
        locked: l.locked,
        adjustments: cloneAdj(l.adjustments),
        bgReplaced: l.bgReplaced,
        bgColor: l.bgColor,
        bgTolerance: l.bgTolerance,
        strokes: JSON.parse(JSON.stringify(l.strokes)),
        currentSrc: l.current.src,
        originalSrc: l.original.src,
        faceDetected: l.faceDetected,
        faceConfidence: l.faceConfidence,
        faceLandmarks: l.faceLandmarks ? { ...l.faceLandmarks } : undefined,
        headTiltAngle: l.headTiltAngle,
        faceSize: l.faceSize,
      })),
    };
  }

  pushUndo(label = "Edit", coalesceKey?: string) {
    const now = Date.now();
    const top = this.undo[this.undo.length - 1];
    // Smart coalescing: merge rapid continuous tweaks (e.g. slider drags) into one history step
    if (
      coalesceKey &&
      top &&
      top.coalesceKey === coalesceKey &&
      now - top.timestamp < COALESCE_WINDOW_MS
    ) {
      top.timestamp = now;
      this.redo = [];
      return;
    }
    this.undo.push({
      label,
      timestamp: now,
      coalesceKey,
      snap: this.snapshot(),
      images: this.captureImages(),
    });
    if (this.undo.length > MAX_HISTORY) this.undo.shift();
    this.redo = [];
    this.sync();
  }

  async undoAction() {
    if (this.isRestoringHistory) return;
    if (!this.undo.length) {
      toast.message("Nothing to undo");
      return;
    }
    this.isRestoringHistory = true;
    try {
      const target = this.undo.pop()!;
      this.redo.push({
        label: target.label,
        timestamp: Date.now(),
        snap: this.snapshot(),
        images: this.captureImages(),
      });
      await this.restore(target.snap, target.images);
      toast.message(`Undid: ${target.label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to undo";
      toast.error(`Undo error: ${msg}`);
    } finally {
      this.isRestoringHistory = false;
    }
  }

  async redoAction() {
    if (this.isRestoringHistory) return;
    if (!this.redo.length) {
      toast.message("Nothing to redo");
      return;
    }
    this.isRestoringHistory = true;
    try {
      const target = this.redo.pop()!;
      this.undo.push({
        label: target.label,
        timestamp: Date.now(),
        snap: this.snapshot(),
        images: this.captureImages(),
      });
      await this.restore(target.snap, target.images);
      toast.message(`Redid: ${target.label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to redo";
      toast.error(`Redo error: ${msg}`);
    } finally {
      this.isRestoringHistory = false;
    }
  }

  async jumpToUndo(index: number) {
    if (this.isRestoringHistory) return;
    if (index < 0 || index >= this.undo.length) return;
    this.isRestoringHistory = true;
    try {
      const target = this.undo[index];
      // Push current state plus intermediate entries onto redo stack in reverse order
      const redoToPush: HistoryEntry[] = [
        {
          label: this.undo[this.undo.length - 1]?.label ?? "Edit",
          timestamp: Date.now(),
          snap: this.snapshot(),
          images: this.captureImages(),
        },
      ];
      for (let i = this.undo.length - 1; i > index; i--) {
        redoToPush.push(this.undo[i]);
      }
      this.redo.push(...redoToPush);
      this.undo = this.undo.slice(0, index);
      await this.restore(target.snap, target.images);
      toast.message(`Reverted to before: ${target.label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to revert";
      toast.error(`History error: ${msg}`);
    } finally {
      this.isRestoringHistory = false;
    }
  }

  private async restore(
    snap: Snapshot,
    images?: Map<string, { current: HTMLImageElement; original: HTMLImageElement }>,
    restoreView = false,
  ) {
    const prevW = this.canvasW;
    const prevH = this.canvasH;
    this.canvasW = snap.canvasW;
    this.canvasH = snap.canvasH;
    this.presetId = snap.presetId;
    this.frame = snap.frame;
    this.cuttingBorder = snap.cuttingBorder;
    this.caption = { ...snap.caption };
    if (snap.showGuide !== undefined) this.showGuide = snap.showGuide;
    if (snap.showGrid !== undefined) this.showGrid = snap.showGrid;
    if (snap.gridType !== undefined) this.gridType = snap.gridType;
    if (snap.gridSpacing !== undefined) this.gridSpacing = snap.gridSpacing;
    if (snap.gridOpacity !== undefined) this.gridOpacity = snap.gridOpacity;
    if (snap.faceDetectionEnabled !== undefined) this.faceDetectionEnabled = snap.faceDetectionEnabled;
    if (snap.paperId !== undefined) this.paperId = snap.paperId;
    if (snap.customPaperWMm !== undefined) this.customPaperWMm = snap.customPaperWMm;
    if (snap.customPaperHMm !== undefined) this.customPaperHMm = snap.customPaperHMm;
    if (snap.gapMm !== undefined) this.gapMm = snap.gapMm;
    if (snap.marginMm !== undefined) this.marginMm = snap.marginMm;
    if (snap.packMode !== undefined) this.packMode = snap.packMode;
    if (snap.copies !== undefined) this.copies = snap.copies;
    if (restoreView) {
      if (snap.page) this.page = snap.page;
      if (snap.tool) this.tool = snap.tool;
      if (snap.zoom !== undefined) this.zoom = snap.zoom;
      if (snap.panX !== undefined) this.panX = snap.panX;
      if (snap.panY !== undefined) this.panY = snap.panY;
      if (snap.printZoom !== undefined) this.printZoom = snap.printZoom;
      if (snap.printPanX !== undefined) this.printPanX = snap.printPanX;
      if (snap.printPanY !== undefined) this.printPanY = snap.printPanY;
      const patchExtra: Record<string, unknown> = {};
      if (snap.sidebar) patchExtra.sidebar = snap.sidebar;
      if (snap.customPresetW !== undefined) patchExtra.customPresetW = snap.customPresetW;
      if (snap.customPresetH !== undefined) patchExtra.customPresetH = snap.customPresetH;
      if (snap.showMeasurementRulers !== undefined) patchExtra.showMeasurementRulers = snap.showMeasurementRulers;
      if (snap.showPrintRulers !== undefined) patchExtra.showPrintRulers = snap.showPrintRulers;
      if (Object.keys(patchExtra).length) useStudio.getState().patch(patchExtra);
    }
    this.tiles = snap.printTiles.map((t) => ({ ...t }));
    this.selectedTileIds = snap.selectedTileIds ? [...snap.selectedTileIds] : [];
    this.selectedTileId = this.selectedTileIds[0] ?? this.tiles[0]?.id ?? null;

    this.layers = await Promise.all(
      snap.layers.map(async (s) => {
        const cached = images?.get(s.id);
        let current: HTMLImageElement;
        let original: HTMLImageElement;
        if (cached && cached.current.complete && cached.original.complete) {
          current = cached.current;
          original = cached.original;
        } else {
          [current, original] = await Promise.all([
            loadImageFromUrl(s.currentSrc),
            loadImageFromUrl(s.originalSrc),
          ]);
        }
        return {
          id: s.id,
          filename: s.filename,
          original,
          current,
          x: s.x,
          y: s.y,
          w: s.w,
          h: s.h,
          aspect: s.aspect,
          visible: s.visible,
          locked: s.locked,
          adjustments: cloneAdj(s.adjustments),
          bgReplaced: s.bgReplaced,
          bgColor: s.bgColor,
          bgTolerance: s.bgTolerance,
          strokes: JSON.parse(JSON.stringify(s.strokes)),
          faceDetected: s.faceDetected,
          faceConfidence: s.faceConfidence,
          faceLandmarks: s.faceLandmarks ? { ...s.faceLandmarks } : undefined,
          headTiltAngle: s.headTiltAngle,
          faceSize: s.faceSize,
        } satisfies Layer;
      }),
    );

    this.selectedId = snap.selectedId;
    this.compareOriginal = false;
    useStudio.getState().patch({ compareOriginal: false });
    this.thumbCache.clear();
    this.applyCanvasSize(this.canvasW, this.canvasH, false);
    this.invalidateCache();
    this.layers.forEach((l) => this.invalidateLayerFilterCache(l.id));
    if (restoreView) {
      this.updateTransform();
      this.updatePrintTransform();
    } else if (prevW !== this.canvasW || prevH !== this.canvasH) {
      this.fitView();
    }
    this.renderAll();
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
  }

  resetEdits() {
    this.pushUndo("Reset edits");
    this.layers.forEach((l) => {
      l.adjustments = cloneAdj();
      l.current = l.original;
      this.invalidateLayerFilterCache(l.id);
      l.bgReplaced = false;
      l.strokes = [];
    });
    this.frame = "none";
    this.cuttingBorder = 0;
    this.caption = { ...this.caption, enabled: false };
    this.renderAll();
    this.sync();
    toast.message("Edits cleared — photos kept");
  }

  resetFresh() {
    this.pushUndo();
    this.layers = [];
    this.selectedId = null;
    this.tiles = [];
    this.selectedTileIds = [];
    this.presetId = "passport_in";
    this.canvasW = 413;
    this.canvasH = 531;
    this.frame = "none";
    this.cuttingBorder = 0;
    this.caption = { ...this.caption, enabled: false, name: "", exam: "" };
    this.applyCanvasSize(413, 531, false);
    this.renderPrint();
    this.drawPrintOverlay();
    this.renderAll();
    this.sync();
    void clearWorkspaceSnapshot();
    toast.message("Workspace cleared");
  }

  private canvasPoint(e: PointerEvent, canvas: HTMLCanvasElement): Point {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  }

  private onEditorDown(e: PointerEvent) {
    if (!this.overlay) return;
    if (e.pointerType === "touch") {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.startPinchIfTwoPointers("editor")) return;
    }
    if (e.button === 1 || this.space || e.altKey) {
      this.drag = { kind: "pan" };
      this.panOrigin = { x: e.clientX - this.panX, y: e.clientY - this.panY };
      this.overlay.style.cursor = "grabbing";
      return;
    }
    if (e.button !== 0 && e.pointerType !== "touch") return;
    const pt = this.canvasPoint(e, this.overlay);
    const isTouch = e.pointerType === "touch";
    const handleHitSize = isTouch ? 28 : 14;

    if (this.tool === "crop" && this.crop) {
      const hs = handlesFor(this.crop, isTouch ? 30 : 16);
      const h = hitHandle(hs, pt.x, pt.y);
      if (h) {
        this.drag = { kind: "crop-resize", handle: h.key, start: { ...this.crop }, mouse: pt };
        return;
      }
      if (pt.x >= this.crop.x && pt.x <= this.crop.x + this.crop.w && pt.y >= this.crop.y && pt.y <= this.crop.y + this.crop.h) {
        this.drag = { kind: "crop-move", start: { ...this.crop }, mouse: pt };
        return;
      }
    }

    if (this.tool === "canvas") {
      const hs = handlesFor({ x: 0, y: 0, w: this.canvasW, h: this.canvasH }, isTouch ? 32 : 18);
      const h = hitHandle(hs, pt.x, pt.y);
      if (h) {
        this.pushUndo();
        this.drag = {
          kind: "canvas-resize",
          handle: h.key,
          startW: this.canvasW,
          startH: this.canvasH,
          startPanX: this.panX,
          startPanY: this.panY,
          startLayers: this.layers.map((l) => ({ id: l.id, x: l.x, y: l.y })),
          screen: { x: e.clientX, y: e.clientY },
        };
        return;
      }
    }

    if (this.tool === "select") {
      const selected = this.active();
      if (selected && !selected.locked) {
        const hs = handlesFor(selected, handleHitSize);
        const h = hitHandle(hs, pt.x, pt.y);
        if (h) {
          this.pushUndo();
          this.drag = {
            kind: "layer-resize",
            id: selected.id,
            handle: h.key,
            start: { x: selected.x, y: selected.y, w: selected.w, h: selected.h },
            mouse: pt,
          };
          return;
        }
      }
    }

    const hit = this.layerAt(pt.x, pt.y);
    if (hit) {
      this.selectedId = hit.id;
      this.sync();
      this.drawOverlay();
      if (this.tool === "select" && !hit.locked) {
        this.pushUndo();
        this.drag = {
          kind: "layer-move",
          id: hit.id,
          start: { x: hit.x, y: hit.y, w: hit.w, h: hit.h },
          mouse: pt,
        };
        return;
      }
    }

    if (this.tool === "marquee-rect" || this.tool === "marquee-ellipse") {
      this.marqueeType = this.tool === "marquee-ellipse" ? "ellipse" : "rect";
      this.drag = { kind: "marquee", origin: pt };
      this.marquee = { x: pt.x, y: pt.y, w: 0, h: 0 };
      this.sync();
      return;
    }

    if (this.tool === "bg" && this.bgMaskBrushMode !== "none") {
      const target = hit ?? this.active();
      if (target && target.bgRawMask) {
        this.selectedId = target.id;
        this.pushUndo(this.bgMaskBrushMode === "keep" ? "Restore BG mask" : "Erase BG mask");
        this.isMaskPainting = true;
        this.paintBgMaskAt(pt, target);
        void this.commitBgMaskStroke(target);
        return;
      }
    }

    if (this.tool === "brush") {
      const target = hit ?? this.active();
      if (!target || target.locked) return;
      this.selectedId = target.id;
      this.pushUndo();
      target.strokes.push({
        type: "stroke",
        mode: this.brushMode,
        color: this.brushMode === "eraser" ? "#ffffff" : this.brushColor,
        size: this.brushSize,
        opacity: this.brushOpacity / 100,
        flow: this.brushFlow / 100,
        hardness: this.brushHardness / 100,
        brushShape: this.brushShape,
        points: [{ x: pt.x - target.x, y: pt.y - target.y }],
        pressure: [this.pressureSensitivity && e.pressure > 0 ? Math.max(0.15, Math.min(1, e.pressure)) : 1],
      });
      this.drag = { kind: "brush", id: target.id };
      this.invalidateLayerFilterCache(target.id);
      this.invalidateCache();
      this.renderStudio();
    }
  }

  private onPrintDown(e: PointerEvent) {
    if (!this.printOverlay) return;
    if (e.pointerType === "touch") {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.startPinchIfTwoPointers("print")) return;
    }

    // Middle click or Space+click or Alt+click for panning
    if (e.button === 1 || this.space || e.altKey) {
      e.preventDefault();
      this.drag = { kind: "print-pan" };
      this.panOrigin = { x: e.clientX - this.printPanX, y: e.clientY - this.printPanY };
      this.printOverlay.style.cursor = "grabbing";
      return;
    }

    if (e.button !== 0 && e.pointerType !== "touch") return;
    const pt = this.canvasPoint(e, this.printOverlay);
    const isMultiSelect = e.ctrlKey || e.metaKey;
    const tileHandleSize = e.pointerType === "touch" ? 28 : 14;

    // Check for resize handle on selected tile
    for (let i = this.tiles.length - 1; i >= 0; i--) {
      const t = this.tiles[i];
      if (this.selectedTileId === t.id) {
        const hs = handlesFor(t, tileHandleSize);
        const h = hitHandle(hs, pt.x, pt.y);
        if (h && !t.locked) {
          this.drag = {
            kind: "tile-resize",
            id: t.id,
            handle: h.key,
            start: { x: t.x, y: t.y, w: t.w, h: t.h },
            mouse: pt,
          };
          return;
        }
      }
    }
    
    // Check if clicking on a tile
    for (let i = this.tiles.length - 1; i >= 0; i--) {
      const t = this.tiles[i];
      if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.y && pt.y <= t.y + t.h) {
        if (isMultiSelect) {
          // Multi-select mode: toggle selection
          this.toggleTileSelection(t.id, true);
        } else {
          // Single select or start dragging
          if (!this.selectedTileIds.includes(t.id)) {
            this.selectedTileId = t.id;
            this.selectedTileIds = [t.id];
          }
          if (!t.locked) {
            // Store initial positions of all selected tiles for group dragging
            const selectedAtStart = this.selectedTileIds.map((id) => {
              const tile = this.tiles.find((tile) => tile.id === id);
              return { id, x: tile?.x ?? 0, y: tile?.y ?? 0 };
            });
            this.drag = { 
              kind: "tile-move", 
              id: t.id, 
              offset: { x: pt.x - t.x, y: pt.y - t.y },
              selectedAtStart
            };
          }
        }
        this.drawPrintOverlay();
        this.sync();
        return;
      }
    }
    
    // Clicking on empty space - start drag selection box
    if (!isMultiSelect) {
      this.selectedTileId = null;
      this.selectedTileIds = [];
    }
    this.drag = { kind: "tile-box-select", start: pt, addToSelection: isMultiSelect };
    this.dragSelectionBox = { x: pt.x, y: pt.y, w: 0, h: 0 };
    this.drawPrintOverlay();
    this.sync();
  }

  private onPointerMove(e: PointerEvent) {
    if (e.pointerType === "touch" && this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinchState && this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const scale = dist / Math.max(1, this.pinchState.startDist);
        const dx = mid.x - this.pinchState.startMid.x;
        const dy = mid.y - this.pinchState.startMid.y;

        if (this.pinchState.mode === "editor") {
          this.zoom = Math.min(3.6, Math.max(0.2, this.pinchState.startZoom * scale));
          this.panX = this.pinchState.startPanX + dx;
          this.panY = this.pinchState.startPanY + dy;
          this.updateTransform();
          useStudio.getState().patch({ zoom: this.zoom });
        } else {
          this.printZoom = Math.min(3.6, Math.max(0.1, this.pinchState.startZoom * scale));
          this.printPanX = this.pinchState.startPanX + dx;
          this.printPanY = this.pinchState.startPanY + dy;
          this.updatePrintTransform();
          useStudio.getState().patch({ printZoom: this.printZoom });
        }
        return;
      }
    }

    if (this.drag.kind === "pan") {
      this.panX = e.clientX - this.panOrigin.x;
      this.panY = e.clientY - this.panOrigin.y;
      this.updateTransform();
      return;
    }

    if (this.drag.kind === "print-pan") {
      this.printPanX = e.clientX - this.panOrigin.x;
      this.printPanY = e.clientY - this.panOrigin.y;
      this.updatePrintTransform();
      return;
    }

    if (this.isMaskPainting && this.overlay) {
      const pt = this.canvasPoint(e, this.overlay);
      this.brushCursor = pt;
      const target = this.active();
      if (target && target.bgRawMask) {
        this.paintBgMaskAt(pt, target);
        void this.commitBgMaskStroke(target);
      }
      this.drawOverlay();
      return;
    }

    if (this.overlay && this.page === "editor" && this.drag.kind === "none" && !this.space) {
      const pt = this.canvasPoint(e, this.overlay);
      this.updateEditorCursor(pt);
      if (this.tool === "brush" || (this.tool === "bg" && this.bgMaskBrushMode !== "none")) {
        this.brushCursor = pt;
        this.drawOverlay();
      } else if (this.brushCursor) {
        this.brushCursor = null;
        this.drawOverlay();
      }
    }

    if (this.drag.kind === "canvas-resize") {
      const d = this.drag;
      const screenDx = (e.clientX - d.screen.x) / this.zoom;
      const screenDy = (e.clientY - d.screen.y) / this.zoom;

      // Always resize sides & corners independently unless Shift is held (proportional corner resize)
      const startRect = { x: 0, y: 0, w: d.startW, h: d.startH };
      const isCorner = d.handle.length === 2;
      const aspect = isCorner && e.shiftKey ? d.startW / d.startH : undefined;
      const newRect = applyHandle(startRect, d.handle, screenDx, screenDy, aspect);

      const newW = Math.max(80, Math.round(newRect.w));
      const newH = Math.max(80, Math.round(newRect.h));

      // Keep the opposite edge/corner pinned on screen (compensate flex-centered canvas wrapper)
      const dw = newW - d.startW;
      const dh = newH - d.startH;
      let nextPanX = d.startPanX;
      let nextPanY = d.startPanY;
      if (d.handle.includes("e")) nextPanX = d.startPanX + (dw * this.zoom) / 2;
      if (d.handle.includes("w")) nextPanX = d.startPanX - (dw * this.zoom) / 2;
      if (d.handle.includes("s")) nextPanY = d.startPanY + (dh * this.zoom) / 2;
      if (d.handle.includes("n")) nextPanY = d.startPanY - (dh * this.zoom) / 2;

      // Keep photos fixed in place when dragging left/top canvas edges
      const shiftX = d.handle.includes("w") ? -dw : 0;
      const shiftY = d.handle.includes("n") ? -dh : 0;
      d.startLayers.forEach((s) => {
        const l = this.layerById(s.id);
        if (!l) return;
        l.x = Math.round(s.x - shiftX);
        l.y = Math.round(s.y - shiftY);
      });

      this.presetId = "custom";
      this.panX = nextPanX;
      this.panY = nextPanY;
      this.applyCanvasSize(newW, newH, true);
      // Setting canvas width/height clears the 2D buffer — re-render immediately so the image stays visible!
      this.invalidateCache();
      this.renderStudio();
      this.drawOverlay();
      return;
    }

    if (!this.overlay) return;

    if (this.drag.kind === "crop-move" || this.drag.kind === "crop-resize") {
      const pt = this.canvasPoint(e, this.overlay);
      if (!this.crop) return;
      if (this.drag.kind === "crop-move") {
        const dx = pt.x - this.drag.mouse.x;
        const dy = pt.y - this.drag.mouse.y;
        this.crop.x = Math.max(0, Math.min(this.canvasW - this.crop.w, this.drag.start.x + dx));
        this.crop.y = Math.max(0, Math.min(this.canvasH - this.crop.h, this.drag.start.y + dy));
      } else {
        const dx = pt.x - this.drag.mouse.x;
        const dy = pt.y - this.drag.mouse.y;
        // Sides always resize independently; corners lock aspect only if Shift is held or lockAspect is toggled ON
        const isCorner = this.drag.handle.length === 2;
        const aspect =
          isCorner && (this.lockAspect || e.shiftKey) && this.drag.start.w > 0 && this.drag.start.h > 0
            ? this.drag.start.w / this.drag.start.h
            : undefined;
        this.crop = applyHandle(this.drag.start, this.drag.handle, dx, dy, aspect);

        if (this.crop.x < 0) {
          this.crop.w += this.crop.x;
          this.crop.x = 0;
        }
        if (this.crop.y < 0) {
          this.crop.h += this.crop.y;
          this.crop.y = 0;
        }
        if (this.crop.x + this.crop.w > this.canvasW) {
          this.crop.w = this.canvasW - this.crop.x;
        }
        if (this.crop.y + this.crop.h > this.canvasH) {
          this.crop.h = this.canvasH - this.crop.y;
        }

        this.crop.w = Math.max(MIN_SIZE, Math.min(this.canvasW, this.crop.w));
        this.crop.h = Math.max(MIN_SIZE, Math.min(this.canvasH, this.crop.h));
        this.crop.x = Math.max(0, Math.min(this.canvasW - this.crop.w, this.crop.x));
        this.crop.y = Math.max(0, Math.min(this.canvasH - this.crop.h, this.crop.y));
      }
      useStudio.getState().patch({ cropW: this.crop.w, cropH: this.crop.h });
      this.drawOverlay();
      return;
    }

    if (this.drag.kind === "layer-move" || this.drag.kind === "layer-resize") {
      const pt = this.canvasPoint(e, this.overlay);
      const l = this.layerById(this.drag.id);
      if (!l) return;
      if (this.drag.kind === "layer-move") {
        const keepVisible = 28;
        const rawX = this.drag.start.x + (pt.x - this.drag.mouse.x);
        const rawY = this.drag.start.y + (pt.y - this.drag.mouse.y);
        l.x = Math.max(-l.w + keepVisible, Math.min(this.canvasW - keepVisible, rawX));
        l.y = Math.max(-l.h + keepVisible, Math.min(this.canvasH - keepVisible, rawY));

        // Check if in snap zone for visual feedback
        this.inSnapZone = this.isInSnapZone(l);
      } else {
        const dx = pt.x - this.drag.mouse.x;
        const dy = pt.y - this.drag.mouse.y;
        // Sides always resize independently; corners lock aspect only if Shift is held or lockAspect is toggled ON
        const isCorner = this.drag.handle.length === 2;
        const aspect = isCorner && (this.lockAspect || e.shiftKey) ? l.aspect : undefined;
        const next = applyHandle(this.drag.start, this.drag.handle, dx, dy, aspect);
        l.x = next.x;
        l.y = next.y;
        l.w = next.w;
        l.h = next.h;
      }
      this.invalidateCache();
      this.renderStudio();
      this.drawOverlay();
      // Don't sync during drag - only on mouseup to avoid lag
      return;
    }

    if (this.drag.kind === "marquee") {
      const pt = this.canvasPoint(e, this.overlay);
      let dx = pt.x - this.drag.origin.x;
      let dy = pt.y - this.drag.origin.y;
      if (e.shiftKey) {
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        dx = dx < 0 ? -size : size;
        dy = dy < 0 ? -size : size;
      }
      const ex = this.drag.origin.x + dx;
      const ey = this.drag.origin.y + dy;
      this.marquee = {
        x: Math.min(this.drag.origin.x, ex),
        y: Math.min(this.drag.origin.y, ey),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      this.drawOverlay();
      return;
    }

    if (this.drag.kind === "brush") {
      const pt = this.canvasPoint(e, this.overlay);
      this.brushCursor = pt;
      const l = this.layerById(this.drag.id);
      const stroke = l?.strokes[l.strokes.length - 1];
      if (stroke?.points) {
        const lastPt = stroke.points[stroke.points.length - 1];
        const localPt = { x: pt.x - l!.x, y: pt.y - l!.y };
        const dxLocal = localPt.x - lastPt.x;
        const dyLocal = localPt.y - lastPt.y;
        if (Math.hypot(dxLocal, dyLocal) >= 2) {
          stroke.points.push(localPt);
          if (!stroke.pressure) stroke.pressure = new Array(stroke.points.length - 1).fill(1);
          const pVal = this.pressureSensitivity && e.pressure > 0 ? Math.max(0.15, Math.min(1, e.pressure)) : 1;
          stroke.pressure.push(pVal);
          this.invalidateLayerFilterCache(l!.id);
          this.invalidateCache();
          this.renderStudio();
        }
      }
      this.drawOverlay();
      return;
    }

    if (this.drag.kind === "tile-move" && this.printOverlay) {
      const pt = this.canvasPoint(e, this.printOverlay);
      const tileId = this.drag.id;
      const offset = this.drag.offset;
      const t = this.tiles.find((x) => x.id === tileId);
      if (!t) return;
      
      // Calculate the delta movement for the primary tile
      let newX = pt.x - offset.x;
      let newY = pt.y - offset.y;
      
      // Apply snapping to the primary tile
      this.printSnapX = null;
      this.printSnapY = null;
      const snap = 16;
      this.tiles.forEach((o) => {
        if (this.selectedTileIds.includes(o.id)) return; // Don't snap to selected tiles
        if (Math.abs(newX - o.x) < snap) {
          newX = o.x;
          this.printSnapX = o.x;
        }
        if (Math.abs(newX + t.w - o.x) < snap) {
          newX = o.x - t.w;
          this.printSnapX = o.x;
        }
        if (Math.abs(newY - o.y) < snap) {
          newY = o.y;
          this.printSnapY = o.y;
        }
        if (Math.abs(newY + t.h - o.y) < snap) {
          newY = o.y - t.h;
          this.printSnapY = o.y;
        }
      });
      
      // Update delta after snapping
      const snappedDeltaX = newX - this.drag.selectedAtStart.find((s) => s.id === tileId)!.x;
      const snappedDeltaY = newY - this.drag.selectedAtStart.find((s) => s.id === tileId)!.y;
      
      // Move all selected tiles by the same delta
      this.drag.selectedAtStart.forEach((startPos) => {
        const tile = this.tiles.find((t) => t.id === startPos.id);
        if (tile && !tile.locked) {
          tile.x = Math.round(Math.max(0, Math.min(this.printOverlay!.width - tile.w, startPos.x + snappedDeltaX)));
          tile.y = Math.round(Math.max(0, Math.min(this.printOverlay!.height - tile.h, startPos.y + snappedDeltaY)));
        }
      });
      
      this.renderPrint();
      this.drawPrintOverlay();
      return;
    }

    if (this.drag.kind === "tile-resize" && this.printOverlay) {
      const pt = this.canvasPoint(e, this.printOverlay);
      const drag = this.drag;
      const t = this.tiles.find((x) => x.id === drag.id);
      if (!t) return;
      const dx = pt.x - drag.mouse.x;
      const dy = pt.y - drag.mouse.y;
      const next = applyHandle(drag.start, drag.handle, dx, dy, t.w / Math.max(1, t.h));
      t.x = next.x;
      t.y = next.y;
      t.w = next.w;
      t.h = next.h;
      this.renderPrint();
      this.drawPrintOverlay();
    }

    if (this.drag.kind === "tile-box-select" && this.printOverlay) {
      const pt = this.canvasPoint(e, this.printOverlay);
      const start = this.drag.start;
      const x = Math.min(start.x, pt.x);
      const y = Math.min(start.y, pt.y);
      const w = Math.abs(pt.x - start.x);
      const h = Math.abs(pt.y - start.y);
      this.dragSelectionBox = { x, y, w, h };
      
      // Get tiles in selection box
      const tilesInBox = this.tiles
        .filter((t) => {
          return (
            t.x < x + w &&
            t.x + t.w > x &&
            t.y < y + h &&
            t.y + t.h > y
          );
        })
        .map((t) => t.id);
      
      // If addToSelection mode (Ctrl held), merge with existing selection
      if (this.drag.addToSelection) {
        const existingIds = this.selectedTileIds.filter((id) => !tilesInBox.includes(id));
        this.selectedTileIds = [...existingIds, ...tilesInBox];
      } else {
        this.selectedTileIds = tilesInBox;
      }
      
      this.selectedTileId = this.selectedTileIds[0] ?? null;
      this.drawPrintOverlay();
      return;
    }
  }

  private updateEditorCursor(pt: Point) {
    if (!this.overlay) return;
    if (this.tool === "canvas") {
      const h = hitHandle(handlesFor({ x: 0, y: 0, w: this.canvasW, h: this.canvasH }, 18), pt.x, pt.y);
      this.overlay.style.cursor = h?.cursor ?? "crosshair";
      return;
    }
    if (this.tool === "select") {
      const l = this.active();
      if (l) {
        const h = hitHandle(handlesFor(l, 14), pt.x, pt.y);
        if (h) {
          this.overlay.style.cursor = h.cursor;
          return;
        }
      }
      const hit = this.layerAt(pt.x, pt.y);
      this.overlay.style.cursor = hit ? "move" : "default";
      return;
    }
    if (this.tool === "crop" || this.tool.startsWith("marquee") || this.tool === "brush") {
      this.overlay.style.cursor = "crosshair";
      return;
    }
    this.overlay.style.cursor = "default";
  }

  private onPointerUp(e: PointerEvent) {
    if (e.pointerType === "touch") {
      this.activePointers.delete(e.pointerId);
      if (this.pinchState && this.activePointers.size < 2) {
        this.pinchState = null;
        return;
      }
    }
    if (this.isMaskPainting) {
      this.isMaskPainting = false;
      this.renderAll();
      this.sync();
      return;
    }
    if (this.drag.kind === "layer-move") {
      const l = this.layerById(this.drag.id);
      if (l) {
        const dx = l.x - this.drag.start.x;
        const dy = l.y - this.drag.start.y;
        if (Math.hypot(dx, dy) < 1.5) {
          l.x = this.drag.start.x;
          l.y = this.drag.start.y;
          this.undo.pop();
        } else {
          this.snapLayer(l);
        }
      }
      this.inSnapZone = false;
    }
    if (this.drag.kind === "canvas-resize") {
      useStudio.getState().patch({
        customPresetW: this.canvasW,
        customPresetH: this.canvasH,
      });
      this.resetCrop();
      if (this.tiles.length > 0 && !this.tilesModified) {
        this.repackPrint();
      }
      toast.message(`Canvas ${this.canvasW} × ${this.canvasH} px (${cmLabel(this.canvasW, this.canvasH)})`);
    }
    if (this.drag.kind === "tile-move" || this.drag.kind === "tile-resize") {
      this.tilesModified = true;
      this.printSnapX = null;
      this.printSnapY = null;
    }
    if (this.drag.kind === "tile-box-select") {
      this.dragSelectionBox = null;
      this.drawPrintOverlay();
      if (this.selectedTileIds.length > 0) {
        toast.message(`Selected ${this.selectedTileIds.length} tiles`);
      }
    }
    if (this.drag.kind === "print-pan" && this.printOverlay) {
      this.printOverlay.style.cursor = this.space ? "grab" : "default";
    }
    this.drag = { kind: "none" };
    this.renderAll();
    this.sync();
  }

  private snapLayer(l: Layer) {
    // Standard canvas edge snapping
    if (Math.abs(l.x) < SNAP) l.x = 0;
    if (Math.abs(l.y) < SNAP) l.y = 0;
    if (Math.abs(l.x + l.w - this.canvasW) < SNAP) l.x = this.canvasW - l.w;
    if (Math.abs(l.y + l.h - this.canvasH) < SNAP) l.y = this.canvasH - l.h;
    if (Math.abs(l.x + l.w / 2 - this.canvasW / 2) < SNAP) l.x = (this.canvasW - l.w) / 2;
    if (Math.abs(l.y + l.h / 2 - this.canvasH / 2) < SNAP) l.y = (this.canvasH - l.h) / 2;
    
    // Snap to guide if enabled and guide is visible
    if (this.snapToGuide && this.showGuide) {
      const w = this.canvasW;
      const h = this.canvasH;
      const preset = GUIDE_PRESETS[this.guidePreset];
      const aspectRatio = w / h;
      
      let faceXInset = preset.faceXInset;
      let faceTopInset = preset.faceTopInset;
      let faceBottomInset = preset.faceBottomInset;
      
      if (aspectRatio > 0.9) {
        const factor = 0.85;
        faceXInset *= factor;
        faceTopInset *= factor;
        faceBottomInset *= factor;
      }
      
      const faceX = w * faceXInset;
      const faceY = h * faceTopInset;
      const faceW = w * (1 - faceXInset * 2);
      const faceH = h * (1 - faceTopInset - faceBottomInset);
      
      // Calculate target positions
      const targetEyeLineY = faceY + faceH * preset.eyeLinePosition;
      const faceCenterX = faceX + faceW / 2;
      
      // Layer's assumed eye position (35% from top)
      const layerEyeY = l.y + l.h * 0.35;
      const layerCenterX = l.x + l.w / 2;
      
      // Snap threshold (larger than edge snap for guide)
      const GUIDE_SNAP_THRESHOLD = 30;
      
      // Snap to eye line
      if (Math.abs(layerEyeY - targetEyeLineY) < GUIDE_SNAP_THRESHOLD) {
        l.y = targetEyeLineY - l.h * 0.35;
      }
      
      // Snap to horizontal center of face zone
      if (Math.abs(layerCenterX - faceCenterX) < GUIDE_SNAP_THRESHOLD) {
        l.x = faceCenterX - l.w / 2;
      }
    }
  }

  private isInSnapZone(l: Layer): boolean {
    if (!this.snapToGuide || !this.showGuide) return false;
    
    const w = this.canvasW;
    const h = this.canvasH;
    const preset = GUIDE_PRESETS[this.guidePreset];
    const aspectRatio = w / h;
    
    let faceXInset = preset.faceXInset;
    let faceTopInset = preset.faceTopInset;
    let faceBottomInset = preset.faceBottomInset;
    
    if (aspectRatio > 0.9) {
      const factor = 0.85;
      faceXInset *= factor;
      faceTopInset *= factor;
      faceBottomInset *= factor;
    }
    
    const faceX = w * faceXInset;
    const faceY = h * faceTopInset;
    const faceW = w * (1 - faceXInset * 2);
    const faceH = h * (1 - faceTopInset - faceBottomInset);
    
    const targetEyeLineY = faceY + faceH * preset.eyeLinePosition;
    const faceCenterX = faceX + faceW / 2;
    
    const layerEyeY = l.y + l.h * 0.35;
    const layerCenterX = l.x + l.w / 2;
    
    const GUIDE_SNAP_THRESHOLD = 30;
    
    // Check if near eye line or horizontal center
    return (
      Math.abs(layerEyeY - targetEyeLineY) < GUIDE_SNAP_THRESHOLD ||
      Math.abs(layerCenterX - faceCenterX) < GUIDE_SNAP_THRESHOLD
    );
  }

  private onKey(e: KeyboardEvent, phase: "down" | "up") {
    if (e.code === "Space") {
      this.space = phase === "down";
      // Update cursor for both editor and print overlays
      if (this.overlay && this.drag.kind === "none") {
        this.overlay.style.cursor = this.space ? "grab" : "default";
      }
      if (this.printOverlay && this.drag.kind === "none" && this.page === "print") {
        this.printOverlay.style.cursor = this.space ? "grab" : "grab";
      }
      if (phase === "down") e.preventDefault();
      return;
    }
    if (phase !== "down") return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) void this.redoAction();
      else void this.undoAction();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      void this.redoAction();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
      e.preventDefault();
      this.printSheet();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      this.exportHd();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      this.duplicateActive();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      if (this.page === "print") {
        this.selectAllTiles();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "0") {
      e.preventDefault();
      this.fitView();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "1") {
      e.preventDefault();
      this.resetView();
      return;
    }
    if (e.key === "0") {
      e.preventDefault();
      if (this.page === "print") {
        if (e.shiftKey) this.resetPrintView();
        else this.fitPrintView();
      } else {
        if (e.shiftKey) this.resetView();
        else this.fitView();
      }
      return;
    }
    if (e.key === "\\") {
      e.preventDefault();
      this.setCompareOriginal(!this.compareOriginal);
      return;
    }

    if (e.key === "Escape") {
      if (this.page === "print" && this.selectedTileIds.length > 0) {
        this.deselectAllTiles();
        return;
      }
      this.clearMarquee();
      if (this.tool === "crop") this.setTool("select");
      if (this.tool === "canvas") this.setTool("select");
      return;
    }
    if (e.key === "Enter") {
      if (this.tool === "canvas") {
        this.setTool("select");
        return;
      }
      if (this.tool === "crop" && this.crop) {
        this.applyCrop();
        return;
      }
      if ((this.tool === "marquee-rect" || this.tool === "marquee-ellipse") && this.marquee) {
        void this.cropLayerToMarquee();
        return;
      }
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (this.page === "print") {
        if (this.selectedTileIds.length > 1) {
          this.deleteSelectedTiles();
        } else {
          this.deleteTile();
        }
      }
      else this.deleteActive();
      return;
    }
    if (e.key === "v" || e.key === "V") this.setTool("select");
    if (e.key === "c" || e.key === "C") this.setTool("crop");
    if (e.key === "m" || e.key === "M") this.setTool("marquee-rect");
    if (e.key === "b" || e.key === "B") this.setTool("brush");
    if (e.key === "w" || e.key === "W") this.setTool("bg");
    if (e.key === "r" || e.key === "R") this.setTool("canvas");
    if (e.key === "g" || e.key === "G") this.toggleGuide();
    if (e.key === "f" || e.key === "F") void this.flipActive("h");
    if (e.key === "[") this.setBrush(undefined, Math.max(4, this.brushSize - 2));
    if (e.key === "]") this.setBrush(undefined, Math.min(70, this.brushSize + 2));

    const step = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      this.nudge(-step, 0);
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      this.nudge(step, 0);
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      this.nudge(0, -step);
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      this.nudge(0, step);
    }
  }

  renderAll() {
    this.invalidateCache();
    this.renderStudio();
    this.drawOverlay();
    
    // Only render print when user is viewing print page
    if (this.page === "print") {
      this.renderPrint();
      this.drawPrintOverlay();
    }
  }

  setCompareOriginal(active: boolean) {
    if (this.compareOriginal === active) return;
    this.compareOriginal = active;
    useStudio.getState().patch({ compareOriginal: active });
    this.renderStudio();
  }

  setCompareSplit(ratio: number) {
    const clamped = Math.max(0.04, Math.min(0.96, ratio));
    this.compareSplit = clamped;
    useStudio.getState().patch({ compareSplit: clamped });
    if (this.compareOriginal) this.renderStudio();
  }

  setBgMaskBrushMode(mode: "none" | "keep" | "erase") {
    this.bgMaskBrushMode = mode;
    useStudio.getState().patch({ bgMaskBrushMode: mode });
    this.drawOverlay();
  }

  private paintBgMaskAt(pt: Point, l: Layer) {
    if (!l.bgRawMask) return;
    const mode = this.bgMaskBrushMode;
    if (mode === "none") return;
    const mask = l.bgRawMask;
    const mx = ((pt.x - l.x) / Math.max(1, l.w)) * mask.width;
    const my = ((pt.y - l.y) / Math.max(1, l.h)) * mask.height;
    const radius = Math.max(2, (this.brushSize / 2) * (mask.width / Math.max(1, l.w)));
    const targetVal = mode === "keep" ? 255 : 0;

    const x0 = Math.max(0, Math.floor(mx - radius));
    const x1 = Math.min(mask.width - 1, Math.ceil(mx + radius));
    const y0 = Math.max(0, Math.floor(my - radius));
    const y1 = Math.min(mask.height - 1, Math.ceil(my + radius));
    const r2 = radius * radius;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - mx) * (x - mx) + (y - my) * (y - my);
        if (d2 > r2) continue;
        const falloff = Math.min(1, (1 - Math.sqrt(d2) / radius) * 2.2);
        const idx = y * mask.width + x;
        mask.data[idx] = Math.round(mask.data[idx] + (targetVal - mask.data[idx]) * falloff);
      }
    }
  }

  private async commitBgMaskStroke(l: Layer) {
    if (!l.bgRawMask) return;
    const refined = await this.renderRefinedMask(l, l.bgRawMask, this.bgTolerance);
    l.bgRemovedCache = refined;
    l.current = refined;
    this.invalidateLayerFilterCache(l.id);
    this.invalidateCache();
    this.renderStudio();
  }

  async addSuitOverlay(spec: SuitOverlaySpec) {
    const active = this.active();
    this.pushUndo(`Add ${spec.label}`);
    try {
      const img = await renderSuitOverlayImage(spec);
      const targetW = active ? Math.round(active.w * 0.92) : Math.round(this.canvasW * 0.94);
      const aspect = img.width / Math.max(1, img.height);
      const targetH = Math.round(targetW / Math.max(0.1, aspect));
      const x = active ? Math.round(active.x + (active.w - targetW) / 2) : Math.round((this.canvasW - targetW) / 2);
      const y = Math.round(this.canvasH - targetH + targetH * 0.08);
      this.addLayerWithOriginal(`${spec.label}.svg`, img, img, x, y, targetW, targetH, false);
      this.renderAll();
      this.sync();
      toast.success(`Added ${spec.label} — drag or resize to fit shoulders`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add suit overlay");
    }
  }

  getWorkspaceSnapshot(): Snapshot {
    return this.snapshot();
  }

  async loadProjectSnapshot(snap: Snapshot, name: string) {
    this.pushUndo(`Open project: ${name}`);
    await this.restore(snap, undefined, true);
    toast.success(`Opened "${name}"`);
  }

  async estimateHdSizes(dpi?: number): Promise<{ png: number; jpeg: number } | null> {
    if (!this.layers.length) return null;
    const built = this.buildHdCanvas(dpi);
    if (!built) return null;
    const { canvas } = built;
    const [pngBlob, jpegBlob] = await Promise.all([
      new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png")),
      canvasToJpegBlob(canvas, 0.92),
    ]);
    if (!pngBlob) return null;
    return { png: pngBlob.size, jpeg: jpegBlob.size };
  }

  async batchProcessLayers(opts: {
    fit: "cover" | "contain";
    enhance: boolean;
    bgColor?: string;
    format: "jpeg" | "png";
    targetKb?: number;
    output: "zip" | "print";
  }) {
    const visible = this.layers.filter((l) => l.visible);
    if (!visible.length) {
      toast.message("Import photos first");
      return;
    }

    useStudio.getState().patch({
      processing: true,
      processingLabel: `Batch processing ${visible.length} photos...`,
    });

    try {
      this.pushUndo("Batch process");

      if (opts.output === "print") {
        // Apply enhancement & pack 1 copy of each layer onto the print sheet
        for (const l of visible) {
          if (opts.enhance) {
            const stats = this.analyzeLayerContent(l.current, l.filename);
            l.adjustments = {
              brightness: Math.round(Math.max(88, Math.min(132, 100 + (138 - stats.meanL) * 0.5))),
              contrast: Math.round(Math.max(96, Math.min(126, 100 + (195 - stats.range) * 0.2))),
              warmth: Math.round(Math.max(-18, Math.min(18, (stats.avgB - stats.avgR) * 0.18))),
              saturation: 105,
              smoothing: 0,
            };
          }
          if (opts.bgColor && (l.bgRawMask || l.bgRemovedCache)) {
            l.bgReplaced = true;
            l.bgColor = opts.bgColor;
          }
          this.invalidateLayerFilterCache(l.id);
        }
        this.packMode = "each-layer";
        this.repackPrint();
        this.setPage("print");
        this.sync();
        toast.success(`Packed ${visible.length} photos onto print sheet`);
        return;
      }

      // ZIP export: render each visible layer cleanly at preset size & active DPI
      const dpi = useStudio.getState().exportDpi || 300;
      const scale = Math.max(1, Math.min(3, dpi / 300));
      const outW = Math.round(this.canvasW * scale);
      const outH = Math.round(this.canvasH * scale);
      const entries: Array<{ name: string; data: Uint8Array }> = [];

      for (let idx = 0; idx < visible.length; idx++) {
        const l = visible[idx];
        const c = document.createElement("canvas");
        c.width = outW;
        c.height = outH;
        const ctx = c.getContext("2d");
        if (!ctx) continue;

        ctx.fillStyle = opts.bgColor || "#ffffff";
        ctx.fillRect(0, 0, outW, outH);

        const fitScale =
          opts.fit === "cover"
            ? Math.max(outW / Math.max(1, l.current.width), outH / Math.max(1, l.current.height))
            : Math.min(outW / Math.max(1, l.current.width), outH / Math.max(1, l.current.height));
        const dw = l.current.width * fitScale;
        const dh = l.current.height * fitScale;
        const dx = (outW - dw) / 2;
        const dy = (outH - dh) / 2;

        if (opts.enhance) {
          const stats = this.analyzeLayerContent(l.current, l.filename);
          const br = Math.round(Math.max(88, Math.min(132, 100 + (138 - stats.meanL) * 0.5)));
          const ct = Math.round(Math.max(96, Math.min(126, 100 + (195 - stats.range) * 0.2)));
          ctx.filter = `brightness(${br}%) contrast(${ct}%) saturate(105%)`;
        }
        ctx.drawImage(l.current, dx, dy, dw, dh);
        ctx.filter = "none";

        if (this.frame !== "none") this.drawFrame(ctx, outW, outH);
        if (this.cuttingBorder > 0) {
          ctx.strokeStyle = "#18181b";
          ctx.lineWidth = this.cuttingBorder;
          ctx.strokeRect(
            this.cuttingBorder / 2,
            this.cuttingBorder / 2,
            outW - this.cuttingBorder,
            outH - this.cuttingBorder,
          );
        }

        const baseName = l.filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_") || `photo_${idx + 1}`;
        let blob: Blob;
        let ext = opts.format === "jpeg" ? "jpg" : "png";
        if (opts.format === "jpeg") {
          if (opts.targetKb && opts.targetKb > 0) {
            const r = await canvasToJpegTargetSize(c, opts.targetKb);
            blob = r.blob;
          } else {
            blob = await canvasToJpegBlob(c, 0.92);
          }
        } else {
          blob = await new Promise<Blob>((resolve, reject) =>
            c.toBlob((b) => (b ? resolve(b) : reject(new Error("Encode failed"))), "image/png"),
          );
          ext = "png";
        }
        const buf = await blob.arrayBuffer();
        entries.push({ name: `${String(idx + 1).padStart(2, "0")}_${baseName}.${ext}`, data: new Uint8Array(buf) });
      }

      const zipBlob = createZipBlob(entries);
      downloadBlob(zipBlob, `CSC_Batch_${this.presetId}_${entries.length}photos.zip`);
      toast.success(`Exported ${entries.length} photos as ZIP (${formatBytes(zipBlob.size)})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Batch export failed");
    } finally {
      useStudio.getState().patch({ processing: false, processingLabel: "" });
    }
  }

  smartAutoEnhance() {
    const l = this.active();
    if (!l) {
      toast.message("Select a photo first");
      return;
    }
    const sample = document.createElement("canvas");
    const s = 96;
    sample.width = s;
    sample.height = s;
    const sctx = sample.getContext("2d", { willReadFrequently: true });
    if (!sctx) return;
    sctx.drawImage(l.current, 0, 0, s, s);
    const data = sctx.getImageData(0, 0, s, s).data;

    const lums: number[] = [];
    let sumR = 0, sumB = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      lums.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
      sumR += r;
      sumB += b;
      count++;
    }
    if (!count) return;

    lums.sort((a, b) => a - b);
    const meanL = lums.reduce((a, b) => a + b, 0) / count;
    const p5 = lums[Math.floor(count * 0.05)] ?? 0;
    const p95 = lums[Math.min(count - 1, Math.floor(count * 0.95))] ?? 255;
    const range = Math.max(20, p95 - p5);

    const avgR = sumR / count;
    const avgB = sumB / count;

    // Target healthy studio portrait luminance (~138) & dynamic range (~195)
    const brightness = Math.round(Math.max(85, Math.min(138, 100 + (138 - meanL) * 0.55)));
    const contrast = Math.round(Math.max(92, Math.min(136, 100 + (195 - range) * 0.25)));
    const warmth = Math.round(Math.max(-22, Math.min(22, (avgB - avgR) * 0.22)));
    const saturation = Math.round(Math.max(95, Math.min(118, range < 130 ? 112 : 104)));

    this.pushUndo();
    l.adjustments = {
      brightness,
      contrast,
      saturation,
      warmth,
      smoothing: 0,
    };
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();

    const parts: string[] = [];
    if (brightness !== 100) parts.push(`Brightness ${brightness > 100 ? "+" : ""}${brightness - 100}%`);
    if (contrast !== 100) parts.push(`Contrast ${contrast > 100 ? "+" : ""}${contrast - 100}%`);
    if (warmth !== 0) parts.push(`Warmth ${warmth > 0 ? "+" : ""}${warmth}`);
    toast.success("Smart auto-enhanced", {
      description: parts.length ? parts.join(" · ") : "Balanced lighting applied",
    });
  }

  async autoStraightenActive() {
    const l = this.active();
    if (!l) {
      toast.message("Select a photo first");
      return;
    }
    const tilt = l.headTiltAngle ?? 0;
    if (!l.faceDetected || Math.abs(tilt) < 0.8) {
      toast.message("Head is already straight (run AI Scan first if unsure)");
      return;
    }

    this.pushUndo();
    const src = l.current;
    const rad = (-tilt * Math.PI) / 180;
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));
    // Slight zoom to hide empty corners introduced by straightening
    const coverScale = Math.max(absCos + absSin * (src.height / Math.max(1, src.width)), absCos + absSin * (src.width / Math.max(1, src.height)));

    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const x = c.getContext("2d");
    if (!x) return;
    x.fillStyle = l.bgReplaced ? l.bgColor : "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2);
    x.rotate(rad);
    x.scale(coverScale, coverScale);
    x.drawImage(src, -src.width / 2, -src.height / 2);

    l.current = await canvasToImage(c);
    l.strokes = [];
    l.headTiltAngle = 0;
    clearBgRemovalCache(l);
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();
    toast.success(`Straightened by ${Math.abs(tilt).toFixed(1)}°`);
  }

  /**
   * Fast local analyzer that classifies a layer as a portrait/passport photo
   * or a document/ID card scan, returning key histogram statistics.
   */
  private analyzeLayerContent(img: HTMLImageElement, filename: string) {
    const s = 96;
    const c = document.createElement("canvas");
    c.width = s;
    c.height = s;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return {
        isDocHint: false,
        meanL: 128,
        p5: 15,
        p95: 240,
        range: 225,
        avgR: 128,
        avgB: 128,
        whiteShare: 0,
        avgSat: 0.25,
        skinShare: 0,
        edgeDensity: 0,
      };
    }
    ctx.drawImage(img, 0, 0, s, s);
    const d = ctx.getImageData(0, 0, s, s).data;
    const lums: number[] = [];
    let sumR = 0;
    let sumB = 0;
    let sumSat = 0;
    let whiteCount = 0;
    let skinCount = 0;
    let edgeCount = 0;
    let count = 0;

    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const i = (y * s + x) * 4;
        if (d[i + 3] < 128) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

        lums.push(l);
        sumR += r;
        sumB += b;
        sumSat += sat;
        if (l > 205 && sat < 0.16) whiteCount++;

        // YCbCr skin-tone range
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (l > 65 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) skinCount++;

        if (x > 0 && y > 0) {
          const iLeft = i - 4;
          const iTop = i - s * 4;
          const dlx = Math.abs(l - (0.2126 * d[iLeft] + 0.7152 * d[iLeft + 1] + 0.0722 * d[iLeft + 2]));
          const dly = Math.abs(l - (0.2126 * d[iTop] + 0.7152 * d[iTop + 1] + 0.0722 * d[iTop + 2]));
          if (dlx > 36 || dly > 36) edgeCount++;
        }
        count++;
      }
    }

    if (!count) {
      return {
        isDocHint: false,
        meanL: 128,
        p5: 15,
        p95: 240,
        range: 225,
        avgR: 128,
        avgB: 128,
        whiteShare: 0,
        avgSat: 0.25,
        skinShare: 0,
        edgeDensity: 0,
      };
    }

    lums.sort((a, b) => a - b);
    const meanL = lums.reduce((a, b) => a + b, 0) / count;
    const p5 = lums[Math.floor(count * 0.05)] ?? 0;
    const p95 = lums[Math.min(count - 1, Math.floor(count * 0.95))] ?? 255;
    const range = Math.max(20, p95 - p5);
    const whiteShare = whiteCount / count;
    const avgSat = sumSat / count;
    const skinShare = skinCount / count;
    const edgeDensity = edgeCount / count;
    const nameLower = filename.toLowerCase();
    const docNameMatch =
      /(doc|aadhar|aadhaar|pan|scan|receipt|bill|invoice|cert|marksheet|form|letter|page|pdf|license|id_?card)/.test(
        nameLower,
      );
    const isDocHint =
      docNameMatch ||
      (whiteShare > 0.42 && avgSat < 0.22 && skinShare < 0.14) ||
      (edgeDensity > 0.14 && avgSat < 0.2 && skinShare < 0.12);

    return {
      isDocHint,
      meanL,
      p5,
      p95,
      range,
      avgR: sumR / count,
      avgB: sumB / count,
      whiteShare,
      avgSat,
      skinShare,
      edgeDensity,
    };
  }

  /**
   * One-click intelligent pipeline:
   * - ALWAYS respects your chosen preset canvas size (this.canvasW × this.canvasH).
   * - Detects each visible layer as Signature, Document/ID Scan, or Portrait/Passport.
   * - Perfectly fits & frames the image inside the current preset canvas:
   *   • Portraits: auto-straightens tilt, scales face to target ICAO height (with full cover, zero blank edges),
   *     centers eyes on guide eye-line, and applies adaptive exposure/contrast/white-balance.
   *   • Documents: clean centered fit with adaptive white-paper lift & sharp ink contrast.
   *   • Signatures: clean centered fit with pure white background & crisp dark ink.
   */
  async magicAutoProcess() {
    const visible = this.layers.filter((l) => l.visible);
    if (!visible.length) {
      toast.message("Import a photo or document first");
      return;
    }

    useStudio.getState().patch({
      processing: true,
      processingLabel: `Magic optimizing ${visible.length} image${visible.length > 1 ? "s" : ""}...`,
    });

    try {
      this.pushUndo("Magic Auto");
      let portraitCount = 0;
      let docCount = 0;
      let signCount = 0;
      let straightenedCount = 0;
      const canTryFaceAI = typeof navigator === "undefined" || navigator.onLine !== false;

      // Always keep the user's chosen canvas preset & dimensions untouched
      const keepW = this.canvasW;
      const keepH = this.canvasH;

      const primary = visible[visible.length - 1];
      const primaryStats = this.analyzeLayerContent(primary.current, primary.filename);
      const primaryImgAspect = primary.current.width / Math.max(1, primary.current.height);
      const primaryIsSignHint =
        this.presetId === "signature" ||
        /sign(ature)?/.test(primary.filename.toLowerCase()) ||
        (primaryStats.whiteShare > 0.68 &&
          primaryStats.avgSat < 0.14 &&
          primaryStats.skinShare < 0.05 &&
          primaryImgAspect > 1.5);

      if (canTryFaceAI && !primaryStats.isDocHint && !primaryIsSignHint) {
        try {
          await initializeFaceDetector();
        } catch {
          /* continue with local analysis */
        }
      }

      for (const l of visible) {
        const stats = l.id === primary.id ? primaryStats : this.analyzeLayerContent(l.current, l.filename);
        const srcW = Math.max(1, l.current.width);
        const srcH = Math.max(1, l.current.height);
        const imgAspect = srcW / srcH;
        const nameLower = l.filename.toLowerCase();
        const isSignatureHint =
          this.presetId === "signature" ||
          /sign(ature)?/.test(nameLower) ||
          (stats.whiteShare > 0.68 && stats.avgSat < 0.14 && stats.skinShare < 0.05 && imgAspect > 1.5);

        let faceRes: Awaited<ReturnType<typeof detectFace>> | null = null;
        if (canTryFaceAI && !stats.isDocHint && !isSignatureHint) {
          try {
            faceRes = await detectFace(l.current, srcW, srcH);
          } catch {
            faceRes = null;
          }
        }

        if (isSignatureHint && !faceRes?.detected) {
          signCount++;
          // Clean paper background to pure white + crisp dark ink
          const src = l.current;
          const sc = document.createElement("canvas");
          sc.width = src.width;
          sc.height = src.height;
          const sctx = sc.getContext("2d", { willReadFrequently: true });
          if (sctx) {
            sctx.drawImage(src, 0, 0);
            const id = sctx.getImageData(0, 0, sc.width, sc.height);
            const d = id.data;
            const samples: number[] = [];
            const step = Math.max(1, Math.floor((sc.width * sc.height) / 4000));
            for (let p = 0; p < sc.width * sc.height; p += step) {
              const i = p * 4;
              samples.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
            }
            samples.sort((a, b) => a - b);
            const paperLum = samples[Math.floor(samples.length * 0.78)] ?? 200;
            const whiteCut = Math.max(115, paperLum * 0.84);
            const darkCut = Math.max(30, whiteCut * 0.56);
            for (let i = 0; i < d.length; i += 4) {
              const r = d[i], g = d[i + 1], b = d[i + 2];
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              if (lum >= whiteCut) {
                d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
              } else if (lum <= darkCut) {
                const darken = Math.max(0.15, lum / Math.max(1, darkCut));
                d[i] = Math.round(r * darken * 0.55);
                d[i + 1] = Math.round(g * darken * 0.55);
                d[i + 2] = Math.round(b * darken * 0.65);
                d[i + 3] = 255;
              } else {
                const t = (lum - darkCut) / Math.max(1, whiteCut - darkCut);
                d[i] = Math.round(r + (255 - r) * t);
                d[i + 1] = Math.round(g + (255 - g) * t);
                d[i + 2] = Math.round(b + (255 - b) * t);
                d[i + 3] = 255;
              }
            }
            sctx.putImageData(id, 0, 0);
            l.current = await canvasToImage(sc);
            l.strokes = [];
            clearBgRemovalCache(l);
          }

          // Perfectly fit signature inside preset canvas with clean breathing margin
          const fitScale = Math.min(keepW / Math.max(1, l.current.width), keepH / Math.max(1, l.current.height)) * 0.94;
          l.w = Math.round(l.current.width * fitScale);
          l.h = Math.round(l.current.height * fitScale);
          l.x = Math.round((keepW - l.w) / 2);
          l.y = Math.round((keepH - l.h) / 2);
          l.aspect = l.current.width / Math.max(1, l.current.height);
          l.adjustments = cloneAdj();
          l.faceDetected = false;
          this.invalidateLayerFilterCache(l.id);
          continue;
        }

        const isDoc =
          faceRes?.detected
            ? false
            : this.presetId === "pvc_id" ||
              this.presetId === "a4_scan" ||
              stats.isDocHint ||
              (stats.skinShare < 0.08 && (imgAspect > 1.3 || stats.whiteShare > 0.35));

        if (isDoc) {
          docCount++;
          // Perfectly fit document/ID card inside current preset canvas
          const canvasAspect = keepW / Math.max(1, keepH);
          const ratioDiff = Math.abs(imgAspect - canvasAspect) / Math.max(0.1, canvasAspect);
          const padFactor = this.presetId === "pvc_id" && ratioDiff < 0.18 ? 1 : 0.96;
          const fitScale = Math.min(keepW / srcW, keepH / srcH) * padFactor;
          l.w = Math.round(srcW * fitScale);
          l.h = Math.round(srcH * fitScale);
          l.x = Math.round((keepW - l.w) / 2);
          l.y = Math.round((keepH - l.h) / 2);
          l.aspect = srcW / srcH;

          // Adaptive document clarity: lift dull paper, sharpen text contrast, cut yellow cast
          const brightness = Math.round(Math.max(106, Math.min(138, 110 + Math.max(0, 190 - stats.p95) * 0.45)));
          const contrast = Math.round(Math.max(122, Math.min(156, 128 + (220 - stats.range) * 0.25)));
          l.adjustments = {
            brightness,
            contrast,
            saturation: 12,
            warmth: 0,
            smoothing: 0,
          };
          l.faceDetected = false;
          this.invalidateLayerFilterCache(l.id);
        } else {
          portraitCount++;
          // 1) Auto-straighten head tilt cleanly if face detected
          if (faceRes?.detected && faceRes.landmarks) {
            l.faceDetected = true;
            l.faceConfidence = faceRes.confidence;
            l.faceLandmarks = {
              leftEye: faceRes.landmarks.leftEye,
              rightEye: faceRes.landmarks.rightEye,
              noseTip: faceRes.landmarks.noseTip,
              mouthCenter: faceRes.landmarks.mouthCenter,
            };
            l.headTiltAngle = faceRes.headTiltAngle ?? 0;
            l.faceSize = faceRes.faceSize;

            if (Math.abs(l.headTiltAngle) >= 1.0 && Math.abs(l.headTiltAngle) <= 15) {
              const rad = (-l.headTiltAngle * Math.PI) / 180;
              const absCos = Math.abs(Math.cos(rad));
              const absSin = Math.abs(Math.sin(rad));
              const cover = Math.max(
                absCos + absSin * (l.current.height / Math.max(1, l.current.width)),
                absCos + absSin * (l.current.width / Math.max(1, l.current.height)),
              );
              const rc = document.createElement("canvas");
              rc.width = l.current.width;
              rc.height = l.current.height;
              const rctx = rc.getContext("2d");
              if (rctx) {
                rctx.fillStyle = l.bgReplaced ? l.bgColor : "#ffffff";
                rctx.fillRect(0, 0, rc.width, rc.height);
                rctx.translate(rc.width / 2, rc.height / 2);
                rctx.rotate(rad);
                rctx.scale(cover, cover);
                rctx.drawImage(l.current, -l.current.width / 2, -l.current.height / 2);
                l.current = await canvasToImage(rc);
                l.strokes = [];
                l.headTiltAngle = 0;
                clearBgRemovalCache(l);
                straightenedCount++;
                // Refresh face landmarks on straightened image for pixel-accurate framing
                try {
                  const re = await detectFace(l.current, l.current.width, l.current.height);
                  if (re.detected && re.landmarks) {
                    l.faceLandmarks = {
                      leftEye: re.landmarks.leftEye,
                      rightEye: re.landmarks.rightEye,
                      noseTip: re.landmarks.noseTip,
                      mouthCenter: re.landmarks.mouthCenter,
                    };
                    l.faceSize = re.faceSize;
                  }
                } catch {
                  /* keep existing landmarks */
                }
              }
            }
          }

          // 2) Smart cover-fit + optional ICAO face-height zoom (guarantees zero blank edges!)
          const curW = Math.max(1, l.current.width);
          const curH = Math.max(1, l.current.height);
          const coverScale = Math.max(keepW / curW, keepH / curH);
          let targetScale = coverScale;

          const guidePreset = GUIDE_PRESETS[this.guidePreset];
          if (l.faceDetected && l.faceSize && l.faceSize > 8 && l.faceSize < 90) {
            const targetFacePct = (guidePreset.minFaceHeightPercent + guidePreset.maxFaceHeightPercent) / 2;
            const currentFacePxH = (l.faceSize / 100) * curH;
            const desiredFacePxH = (targetFacePct / 100) * keepH;
            const faceScale = desiredFacePxH / Math.max(1, currentFacePxH);
            // Clamp zoom between full cover (no gaps) and 2.2x cover (never over-zoom)
            targetScale = Math.max(coverScale, Math.min(coverScale * 2.2, faceScale));
          }

          l.w = Math.round(curW * targetScale);
          l.h = Math.round(curH * targetScale);
          l.aspect = curW / curH;

          // 3) Align eye-line inside passport oval guide (or headroom-biased center fallback)
          if (l.faceDetected && l.faceLandmarks) {
            const aspectRatio = keepW / Math.max(1, keepH);
            const f = aspectRatio > 0.9 ? 0.85 : 1;
            const faceY = keepH * guidePreset.faceTopInset * f;
            const faceH = keepH * (1 - (guidePreset.faceTopInset + guidePreset.faceBottomInset) * f);
            const targetEyeY = faceY + faceH * guidePreset.eyeLinePosition;
            const eyeImgX = (l.faceLandmarks.leftEye.x + l.faceLandmarks.rightEye.x) / 2;
            const eyeImgY = (l.faceLandmarks.leftEye.y + l.faceLandmarks.rightEye.y) / 2;
            const desiredX = keepW / 2 - (eyeImgX / curW) * l.w;
            const desiredY = targetEyeY - (eyeImgY / curH) * l.h;
            l.x = Math.round(Math.max(keepW - l.w, Math.min(0, desiredX)));
            l.y = Math.round(Math.max(keepH - l.h, Math.min(0, desiredY)));
          } else {
            // Headroom-biased smart center: keeps top of head nicely framed when aspect differs
            l.x = Math.round((keepW - l.w) / 2);
            const overflowY = l.h - keepH;
            l.y = overflowY > 0 ? Math.round(-overflowY * 0.28) : Math.round((keepH - l.h) / 2);
          }

          // 4) Adaptive portrait exposure, contrast, white balance & natural skin tone saturation
          l.adjustments = {
            brightness: Math.round(Math.max(88, Math.min(134, 100 + (138 - stats.meanL) * 0.52))),
            contrast: Math.round(Math.max(96, Math.min(128, 100 + (195 - stats.range) * 0.22))),
            warmth: Math.round(Math.max(-18, Math.min(18, (stats.avgB - stats.avgR) * 0.18))),
            saturation: Math.round(Math.max(96, Math.min(115, stats.range < 130 ? 110 : 103))),
            smoothing: 0,
          };
          this.invalidateLayerFilterCache(l.id);
        }
      }

      if (visible.length === 1) {
        if (portraitCount > 0) this.showGuide = true;
        else if (docCount > 0 || signCount > 0) this.showGuide = false;
      }

      this.invalidateCache();
      this.renderAll();
      this.sync();

      const parts: string[] = [];
      if (portraitCount > 0) parts.push(`${portraitCount} portrait${portraitCount > 1 ? "s" : ""} fitted & enhanced`);
      if (docCount > 0) parts.push(`${docCount} document${docCount > 1 ? "s" : ""} fitted & cleaned`);
      if (signCount > 0) parts.push(`${signCount} signature${signCount > 1 ? "s" : ""} fitted & whitened`);
      if (straightenedCount > 0) parts.push(`${straightenedCount} straightened`);

      toast.success(`Magic (${keepW}×${keepH} px): ${parts.join(", ")}`, {
        action:
          portraitCount > 0
            ? {
                label: "Remove BG",
                onClick: () => void this.removeBackground(),
              }
            : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Magic failed: ${msg}`);
    } finally {
      useStudio.getState().patch({ processing: false, processingLabel: "" });
    }
  }

  renderStudio() {
    const ctx = this.ctx;
    const canvas = this.main;
    if (!ctx || !canvas) return;

    if (this.compareOriginal) {
      if (!this.cacheValid || !this.cachedCanvas) {
        this.rebuildCache();
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Right side: edited output
      if (this.cachedCanvas) {
        ctx.drawImage(this.cachedCanvas, 0, 0);
      }
      // Left side: original photo clipped at compareSplit
      const splitX = Math.max(0, Math.min(canvas.width, Math.round(canvas.width * this.compareSplit)));
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, canvas.height);
      ctx.clip();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, splitX, canvas.height);
      this.layers.forEach((l) => {
        if (!l.visible) return;
        ctx.drawImage(l.original, l.x, l.y, l.w, l.h);
      });
      ctx.restore();
      this.emitPreviewRender("editor");
      return;
    }

    if (this.cacheValid && this.cachedCanvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(this.cachedCanvas, 0, 0);
      this.emitPreviewRender("editor");
      return;
    }

    this.rebuildCache();

    if (this.cachedCanvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(this.cachedCanvas, 0, 0);
    }
    this.emitPreviewRender("editor");
  }

  private rebuildCache() {
    if (!this.cachedCanvas || !this.cachedCtx || !this.main) return;

    if (this.cachedCanvas.width !== this.main.width || this.cachedCanvas.height !== this.main.height) {
      this.cachedCanvas.width = this.main.width;
      this.cachedCanvas.height = this.main.height;
    }

    const ctx = this.cachedCtx;
    const canvas = this.cachedCanvas;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (this.tool === "canvas") {
      ctx.fillStyle = "#f8f8f8";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const size = 20;
      ctx.fillStyle = "rgba(0, 0, 0, 0.02)";
      for (let y = 0; y < canvas.height; y += size) {
        for (let x = 0; x < canvas.width; x += size) {
          if ((x / size + y / size) % 2 === 0) {
            ctx.fillRect(x, y, size, size);
          }
        }
      }
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    this.layers.forEach((l) => {
      if (!l.visible) return;
      ctx.save();
      
      // Performance: Cache filtered layer to avoid re-applying expensive CSS filters
      const a = l.adjustments;
      const cacheKey = `${a.brightness}-${a.contrast}-${a.saturation}-${a.smoothing}-${a.warmth}-${l.bgReplaced}-${l.bgColor}-${l.strokes.length}`;
      
      if (!l.filteredCache || l.filterCacheKey !== cacheKey || 
          l.filteredCache.width !== l.w || l.filteredCache.height !== l.h) {
        // Create or update filtered cache
        if (!l.filteredCache) {
          l.filteredCache = document.createElement('canvas');
        }
        l.filteredCache.width = l.w;
        l.filteredCache.height = l.h;
        
        const cacheCtx = l.filteredCache.getContext('2d', { willReadFrequently: false });
        if (cacheCtx) {
          cacheCtx.clearRect(0, 0, l.w, l.h);
          
          // Apply background replacement
          if (l.bgReplaced) {
            cacheCtx.fillStyle = l.bgColor;
            cacheCtx.fillRect(0, 0, l.w, l.h);
          }
          
          // Apply filters to cached version
          cacheCtx.filter = `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%) blur(${a.smoothing}px)`;
          cacheCtx.drawImage(l.current, 0, 0, l.w, l.h);
          cacheCtx.filter = "none";
          
          // Apply warmth overlay
          if (a.warmth !== 0) {
            const alpha = (Math.abs(a.warmth) / 100) * 0.32;
            cacheCtx.fillStyle = a.warmth > 0 ? `rgba(210, 140, 70, ${alpha})` : `rgba(70, 130, 200, ${alpha})`;
            cacheCtx.fillRect(0, 0, l.w, l.h);
          }
          
          // Draw strokes in layer-local coordinates (never drift when layer moves)
          if (l.strokes.length) {
            l.strokes.forEach((s) => this.drawStroke(cacheCtx, s));
          }
          
          l.filterCacheKey = cacheKey;
        }
      }
      
      // Draw the cached filtered version (fast!)
      if (l.filteredCache) {
        ctx.drawImage(l.filteredCache, l.x, l.y);
      }
      
      ctx.restore();
    });

    this.drawFrame(ctx, canvas.width, canvas.height);
    if (this.cuttingBorder > 0) {
      ctx.strokeStyle = "#111111";
      ctx.lineWidth = this.cuttingBorder;
      ctx.strokeRect(
        this.cuttingBorder / 2,
        this.cuttingBorder / 2,
        canvas.width - this.cuttingBorder,
        canvas.height - this.cuttingBorder,
      );
    }
    if (this.hasBannerContent()) this.drawBanner(ctx, canvas.width, canvas.height);

    this.cacheValid = true;
  }

  private invalidateCache() {
    this.cacheValid = false;
  }
  
  private invalidateLayerFilterCache(layerId?: string) {
    if (layerId) {
      const layer = this.layerById(layerId);
      if (layer) {
        layer.filterCacheKey = undefined;
      }
    } else {
      // Invalidate all layer caches
      this.layers.forEach(l => {
        l.filterCacheKey = undefined;
      });
    }
  }

  private drawStroke(ctx: CanvasRenderingContext2D, s: Layer["strokes"][number]) {
    const opacity = Math.max(0.01, Math.min(1, s.opacity ?? 0.8));
    const flow = Math.max(0.05, Math.min(1, s.flow ?? 1));
    const hardness = Math.max(0, Math.min(0.98, s.hardness ?? 0.8));

    // Helper: stamp stroke mask onto any target 2D context in current transform coords
    const paintMask = (mctx: CanvasRenderingContext2D, color: string, perStampAlpha: number, isEraser = false) => {
      if (s.type === "fill-shape") {
        mctx.save();
        mctx.globalAlpha = perStampAlpha;
        mctx.fillStyle = color;
        if (s.shape === "ellipse") {
          mctx.beginPath();
          mctx.ellipse((s.x ?? 0) + (s.w ?? 0) / 2, (s.y ?? 0) + (s.h ?? 0) / 2, (s.w ?? 0) / 2, (s.h ?? 0) / 2, 0, 0, Math.PI * 2);
          mctx.fill();
        } else {
          mctx.fillRect(s.x ?? 0, s.y ?? 0, s.w ?? 0, s.h ?? 0);
        }
        mctx.restore();
        return;
      }

      if (!s.points || !s.points.length) return;
      const hasPressure = !!s.pressure && s.pressure.length === s.points.length;

      const stampPoint = (x: number, y: number, radius: number) => {
        const r = Math.max(0.5, radius);
        if (s.brushShape === "square") {
          mctx.fillStyle = color;
          mctx.globalAlpha = perStampAlpha;
          mctx.fillRect(x - r, y - r, r * 2, r * 2);
        } else if (s.brushShape === "round") {
          mctx.fillStyle = color;
          mctx.globalAlpha = perStampAlpha;
          mctx.beginPath();
          mctx.arc(x, y, r, 0, Math.PI * 2);
          mctx.fill();
        } else {
          // True soft brush: radial gradient feathering controlled by hardness
          const grad = mctx.createRadialGradient(x, y, 0, x, y, r);
          const innerStop = Math.max(0.01, Math.min(0.96, hardness));
          grad.addColorStop(0, this.setColorAlpha(color, perStampAlpha));
          grad.addColorStop(innerStop, this.setColorAlpha(color, perStampAlpha * (0.45 + 0.55 * hardness)));
          grad.addColorStop(1, this.setColorAlpha(color, 0));
          mctx.globalAlpha = isEraser ? 1 : 1;
          mctx.fillStyle = grad;
          mctx.beginPath();
          mctx.arc(x, y, r, 0, Math.PI * 2);
          mctx.fill();
        }
      };

      mctx.save();
      for (let i = 0; i < s.points.length; i++) {
        const p1 = s.points[i];
        const pr1 = hasPressure ? s.pressure![i] : 1;
        if (i === 0) {
          stampPoint(p1.x, p1.y, (s.size * pr1) / 2);
          continue;
        }
        const p0 = s.points[i - 1];
        const pr0 = hasPressure ? s.pressure![i - 1] : 1;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const dist = Math.hypot(dx, dy);
        const avgSize = s.size * ((pr0 + pr1) / 2);
        const spacing = Math.max(1, avgSize * (s.brushShape === "soft" ? 0.18 : 0.22));
        const steps = Math.max(1, Math.ceil(dist / spacing));
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const x = p0.x + dx * t;
          const y = p0.y + dy * t;
          const pr = pr0 + (pr1 - pr0) * t;
          stampPoint(x, y, (s.size * pr) / 2);
        }
      }
      mctx.restore();
    };

    // Real pixel-level blur & sharpen brush: sample underlying canvas pixels, filter, and composite through mask
    if ((s.mode === "blur" || s.mode === "sharpen") && s.points && s.points.length) {
      const targetCanvas = ctx.canvas;
      if (!targetCanvas || targetCanvas.width === 0 || targetCanvas.height === 0) return;

      const tform = ctx.getTransform();
      const pad = s.size;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of s.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      // Project bounding box into backing-store pixel coords
      const corners = [
        [minX - pad, minY - pad],
        [maxX + pad, minY - pad],
        [minX - pad, maxY + pad],
        [maxX + pad, maxY + pad],
      ];
      let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
      for (const [cx, cy] of corners) {
        const tx = tform.a * cx + tform.c * cy + tform.e;
        const ty = tform.b * cx + tform.d * cy + tform.f;
        if (tx < px0) px0 = tx;
        if (ty < py0) py0 = ty;
        if (tx > px1) px1 = tx;
        if (ty > py1) py1 = ty;
      }
      const rx = Math.max(0, Math.floor(px0));
      const ry = Math.max(0, Math.floor(py0));
      const rw = Math.min(targetCanvas.width - rx, Math.ceil(px1) - rx);
      const rh = Math.min(targetCanvas.height - ry, Math.ceil(py1) - ry);
      if (rw <= 2 || rh <= 2) return;

      const srcData = ctx.getImageData(rx, ry, rw, rh);
      const blurred = boxBlurImageData(srcData.data, rw, rh, s.mode === "blur" ? Math.max(2, Math.round(s.size / 10)) : 2);
      const outData = new ImageData(rw, rh);
      if (s.mode === "blur") {
        outData.data.set(blurred);
      } else {
        // Unsharp mask: original + (original - blurred) * amount
        const amount = 1.35 * opacity * flow;
        const src = srcData.data;
        const dst = outData.data;
        for (let i = 0; i < src.length; i += 4) {
          dst[i] = Math.max(0, Math.min(255, src[i] + (src[i] - blurred[i]) * amount));
          dst[i + 1] = Math.max(0, Math.min(255, src[i + 1] + (src[i + 1] - blurred[i + 1]) * amount));
          dst[i + 2] = Math.max(0, Math.min(255, src[i + 2] + (src[i + 2] - blurred[i + 2]) * amount));
          dst[i + 3] = src[i + 3];
        }
      }

      const patchCanvas = document.createElement("canvas");
      patchCanvas.width = rw;
      patchCanvas.height = rh;
      const pctx = patchCanvas.getContext("2d");
      if (!pctx) return;
      pctx.putImageData(outData, 0, 0);

      // Build brush mask in backing-store pixel space aligned with (rx, ry)
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = rw;
      maskCanvas.height = rh;
      const mctx = maskCanvas.getContext("2d");
      if (!mctx) return;
      mctx.setTransform(tform.a, tform.b, tform.c, tform.d, tform.e - rx, tform.f - ry);
      const stampAlpha = Math.max(0.08, Math.min(1, flow * opacity));
      paintMask(mctx, "#ffffff", stampAlpha);

      pctx.globalCompositeOperation = "destination-in";
      pctx.setTransform(1, 0, 0, 1, 0, 0);
      pctx.drawImage(maskCanvas, 0, 0);

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = opacity;
      ctx.drawImage(patchCanvas, rx, ry);
      ctx.restore();
      return;
    }

    ctx.save();
    if (s.mode === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      const stampAlpha = Math.max(0.03, Math.min(1, opacity * flow * (s.brushShape === "soft" ? 0.55 : 0.75)));
      paintMask(ctx, "#000000", stampAlpha, true);
    } else if (s.mode === "dodge") {
      ctx.globalCompositeOperation = "screen";
      const stampAlpha = Math.max(0.015, Math.min(0.45, opacity * flow * 0.14));
      paintMask(ctx, "#ffffff", stampAlpha);
    } else if (s.mode === "burn") {
      ctx.globalCompositeOperation = "multiply";
      const stampAlpha = Math.max(0.015, Math.min(0.45, opacity * flow * 0.16));
      paintMask(ctx, "#222222", stampAlpha);
    } else {
      ctx.globalCompositeOperation = "source-over";
      const stampAlpha = Math.max(0.02, Math.min(1, opacity * flow * (s.brushShape === "soft" ? 0.45 : 0.9)));
      paintMask(ctx, s.color, stampAlpha);
    }
    ctx.restore();
  }

  private setColorAlpha(color: string, alpha: number): string {
    if (color.startsWith("rgba")) {
      return color.replace(/[\d.]+\)$/g, `${alpha})`);
    } else if (color.startsWith("rgb")) {
      return color.replace("rgb", "rgba").replace(")", `, ${alpha})`);
    } else if (color.startsWith("#")) {
      const r = parseInt(color.slice(1, 3), 16);
      const g = parseInt(color.slice(3, 5), 16);
      const b = parseInt(color.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return color;
  }

  private drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (this.frame === "thin-black") {
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
    } else if (this.frame === "double-line") {
      ctx.strokeStyle = "#1c1915";
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(14, 14, w - 28, h - 28);
    } else if (this.frame === "studio-navy") {
      ctx.strokeStyle = "#0f3a48";
      ctx.lineWidth = 16;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.strokeStyle = "#d7ecee";
      ctx.lineWidth = 2;
      ctx.strokeRect(18, 18, w - 36, h - 36);
    } else if (this.frame === "warm-wood") {
      ctx.strokeStyle = "#5c3a22";
      ctx.lineWidth = 18;
      ctx.strokeRect(9, 9, w - 18, h - 18);
      ctx.strokeStyle = "#c4a574";
      ctx.lineWidth = 3;
      ctx.strokeRect(20, 20, w - 40, h - 40);
    } else if (this.frame === "polaroid") {
      const ph = Math.round(h * 0.14);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, h - ph, w, ph);
      ctx.strokeStyle = "#d7d0c5";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, h - ph);
      ctx.lineTo(w, h - ph);
      ctx.stroke();
    }
  }

  private hasBannerContent(): boolean {
    return (
      this.caption.enabled &&
      Boolean(this.caption.name.trim() || this.caption.date.trim() || this.caption.exam.trim())
    );
  }

  private drawBanner(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const bh = Math.max(36, Math.round(h * 0.13));
    const y = h - bh;
    const hasName = Boolean(this.caption.name.trim());
    const metaParts: string[] = [];
    if (this.caption.date.trim()) metaParts.push(`D.O.P: ${this.caption.date.trim()}`);
    if (this.caption.exam.trim()) metaParts.push(this.caption.exam.trim().toUpperCase());
    const metaLine = metaParts.join("  |  ");

    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, y, w, bh);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = Math.max(1, Math.round(h / 260));
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    ctx.fillStyle = "#111";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const nameFontPx = Math.max(9, Math.round(bh * 0.25));
    const metaFontPx = Math.max(8, Math.round(bh * 0.19));

    if (hasName && metaLine) {
      ctx.font = `bold ${nameFontPx}px 'Inter', sans-serif`;
      ctx.fillText(this.caption.name.trim().toUpperCase(), w / 2, y + bh * 0.34, w - 12);
      ctx.font = `bold ${metaFontPx}px 'JetBrains Mono', monospace`;
      ctx.fillText(metaLine, w / 2, y + bh * 0.72, w - 12);
    } else if (hasName) {
      ctx.font = `bold ${nameFontPx}px 'Inter', sans-serif`;
      ctx.fillText(this.caption.name.trim().toUpperCase(), w / 2, y + bh * 0.5, w - 12);
    } else if (metaLine) {
      ctx.font = `bold ${metaFontPx}px 'JetBrains Mono', monospace`;
      ctx.fillText(metaLine, w / 2, y + bh * 0.5, w - 12);
    }
    ctx.restore();
  }

  drawOverlay() {
    const ctx = this.octx;
    const canvas = this.overlay;
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (this.showGrid) {
      ctx.save();
      const opacity = this.gridOpacity / 100;
      ctx.strokeStyle = `rgba(37, 99, 235, ${opacity})`;
      ctx.lineWidth = 1;
      
      if (this.gridType === "thirds") {
        // Rule of thirds - divide into 3x3
        const stepX = canvas.width / 3;
        const stepY = canvas.height / 3;
        
        for (let i = 1; i <= 2; i++) {
          // Vertical lines
          ctx.beginPath();
          ctx.moveTo(stepX * i, 0);
          ctx.lineTo(stepX * i, canvas.height);
          ctx.stroke();
          
          // Horizontal lines
          ctx.beginPath();
          ctx.moveTo(0, stepY * i);
          ctx.lineTo(canvas.width, stepY * i);
          ctx.stroke();
        }
      } else if (this.gridType === "crosshair") {
        // Center crosshairs
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        
        // Vertical center line
        ctx.beginPath();
        ctx.moveTo(centerX, 0);
        ctx.lineTo(centerX, canvas.height);
        ctx.stroke();
        
        // Horizontal center line
        ctx.beginPath();
        ctx.moveTo(0, centerY);
        ctx.lineTo(canvas.width, centerY);
        ctx.stroke();
        
        // Optional: Add tick marks at 25%, 50%, 75%
        ctx.strokeStyle = `rgba(37, 99, 235, ${opacity * 0.5})`;
        const marks = [0.25, 0.75];
        marks.forEach(ratio => {
          // Vertical marks
          const x = canvas.width * ratio;
          ctx.beginPath();
          ctx.moveTo(x, centerY - 10);
          ctx.lineTo(x, centerY + 10);
          ctx.stroke();
          
          // Horizontal marks
          const y = canvas.height * ratio;
          ctx.beginPath();
          ctx.moveTo(centerX - 10, y);
          ctx.lineTo(centerX + 10, y);
          ctx.stroke();
        });
      } else {
        // Basic grid with adjustable spacing
        let step: number;
        switch (this.gridSpacing) {
          case "fine":
            step = Math.max(10, Math.round(this.canvasW / 20));
            break;
          case "coarse":
            step = Math.max(40, Math.round(this.canvasW / 5));
            break;
          default: // medium
            step = Math.max(20, Math.round(this.canvasW / 10));
        }
        
        for (let x = step; x < canvas.width; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, canvas.height);
          ctx.stroke();
        }
        for (let y = step; y < canvas.height; y += step) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(canvas.width, y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const active = this.active();
    if (this.tool === "select" && active) this.drawSelectChrome(ctx, active);
    if (this.tool === "crop" && this.crop) this.drawCrop(ctx, this.crop);
    if (this.tool === "canvas") this.drawCanvasResize(ctx);
    if (this.marquee) this.drawMarquee(ctx, this.marquee);
    if (this.showGuide) {
      this.drawFaceGuide(ctx);
      this.drawICAOWarnings(ctx);
    }
    if ((this.tool === "brush" || (this.tool === "bg" && this.bgMaskBrushMode !== "none")) && this.brushCursor) {
      const r = Math.max(2, this.brushSize / 2);
      ctx.save();
      ctx.beginPath();
      if (this.brushShape === "square") {
        ctx.rect(this.brushCursor.x - r, this.brushCursor.y - r, r * 2, r * 2);
      } else {
        ctx.arc(this.brushCursor.x, this.brushCursor.y, r, 0, Math.PI * 2);
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = "rgba(24, 24, 27, 0.85)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFaceGuide(ctx: CanvasRenderingContext2D) {
    const w = this.canvasW;
    const h = this.canvasH;
    const opacity = this.guideOpacity / 100;
    const preset = GUIDE_PRESETS[this.guidePreset];
    
    ctx.save();
    
    // Outer border
    ctx.strokeStyle = `rgba(37, 99, 235, ${opacity * 0.5})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(1, 1, w - 2, h - 2);
    
    // Get face zone dimensions from preset
    let faceXInset = preset.faceXInset;
    let faceTopInset = preset.faceTopInset;
    let faceBottomInset = preset.faceBottomInset;
    
    // Adjust for canvas aspect ratio (more square = adjust insets slightly)
    const aspectRatio = w / h;
    if (aspectRatio > 0.9) {
      // More square (like 2x2 passport) - reduce insets proportionally
      const factor = 0.85;
      faceXInset *= factor;
      faceTopInset *= factor;
      faceBottomInset *= factor;
    }
    
    const faceX = w * faceXInset;
    const faceY = h * faceTopInset;
    const faceW = w * (1 - faceXInset * 2);
    const faceH = h * (1 - faceTopInset - faceBottomInset);
    const centerX = faceX + faceW / 2;
    const centerY = faceY + faceH / 2;
    
    // Face ellipse zone
    const inSnapZone = this.inSnapZone && this.drag.kind === "layer-move";
    
    if (inSnapZone) {
      // Highlight ellipse when in snap zone
      ctx.strokeStyle = `rgba(34, 197, 94, ${opacity * 0.9})`;
      ctx.lineWidth = 3;
      ctx.shadowColor = "rgba(34, 197, 94, 0.4)";
      ctx.shadowBlur = 10;
    } else {
      ctx.strokeStyle = `rgba(37, 99, 235, ${opacity * 0.8})`;
      ctx.lineWidth = 2;
    }
    
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, faceW / 2, faceH / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
    
    // Center vertical line (snap indicator) - show when in snap zone
    if (inSnapZone) {
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(34, 197, 94, ${opacity * 0.7})`;
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(34, 197, 94, 0.4)";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(centerX, faceY);
      ctx.lineTo(centerX, faceY + faceH);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
    }
    
    // Preset-specific label at top
    ctx.setLineDash([]);
    const labelText = `${preset.minFaceHeightPercent}–${preset.maxFaceHeightPercent}% face`;
    ctx.font = "600 11px 'Inter', sans-serif";
    const labelWidth = ctx.measureText(labelText).width + 16;
    ctx.fillStyle = `rgba(37, 99, 235, ${opacity * 0.92})`;
    ctx.beginPath();
    ctx.roundRect(centerX - labelWidth / 2, faceY - 10, labelWidth, 18, 4);
    ctx.fill();
    ctx.fillStyle = "#f3fbfb";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(labelText, centerX, faceY);
    
    // Preset name badge (top-left corner)
    const presetBadgeText = preset.name;
    ctx.font = "600 9px 'Inter', sans-serif";
    const presetBadgeWidth = ctx.measureText(presetBadgeText).width + 12;
    ctx.fillStyle = `rgba(37, 99, 235, ${opacity * 0.90})`;
    ctx.beginPath();
    ctx.roundRect(12, 12, presetBadgeWidth, 16, 3);
    ctx.fill();
    ctx.fillStyle = "#f3fbfb";
    ctx.textAlign = "center";
    ctx.fillText(presetBadgeText, 12 + presetBadgeWidth / 2, 20);
    
    // Eye line (horizontal at preset-specified position from top of face zone)
    const eyeLineY = faceY + faceH * preset.eyeLinePosition;
    
    // Highlight if in snap zone (during drag)
    if (inSnapZone) {
      // Pulsing glow effect for snap zone
      ctx.strokeStyle = `rgba(34, 197, 94, ${opacity * 0.9})`;
      ctx.lineWidth = 3;
      ctx.shadowColor = "rgba(34, 197, 94, 0.6)";
      ctx.shadowBlur = 12;
    } else {
      ctx.strokeStyle = `rgba(37, 99, 235, ${opacity * 0.7})`;
      ctx.lineWidth = 1.5;
    }
    
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(faceX, eyeLineY);
    ctx.lineTo(faceX + faceW, eyeLineY);
    ctx.stroke();
    
    // Reset shadow
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
    
    // Eye line label
    const eyeLabelText = inSnapZone ? "Eye line (snap)" : "Eye line";
    ctx.font = "600 10px 'Inter', sans-serif";
    const eyeLabelWidth = ctx.measureText(eyeLabelText).width + 12;
    ctx.fillStyle = inSnapZone ? `rgba(34, 197, 94, ${opacity * 0.95})` : `rgba(37, 99, 235, ${opacity * 0.92})`;
    ctx.beginPath();
    ctx.roundRect(faceX + faceW - eyeLabelWidth - 4, eyeLineY - 10, eyeLabelWidth, 16, 3);
    ctx.fill();
    ctx.fillStyle = "#f3fbfb";
    ctx.textAlign = "center";
    ctx.fillText(eyeLabelText, faceX + faceW - eyeLabelWidth / 2 - 4, eyeLineY - 2);
    
    // Chin line (lower, preset-specified width and position)
    const chinLineY = faceY + faceH * preset.chinLinePosition;
    const chinLineW = faceW * preset.chinLineWidth;
    const chinLineX = centerX - chinLineW / 2;
    ctx.strokeStyle = `rgba(239, 68, 68, ${opacity * 0.7})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(chinLineX, chinLineY);
    ctx.lineTo(chinLineX + chinLineW, chinLineY);
    ctx.stroke();
    
    // Chin label
    const chinLabelText = "Chin";
    const chinLabelWidth = ctx.measureText(chinLabelText).width + 10;
    ctx.fillStyle = `rgba(37, 99, 235, ${opacity * 0.92})`;
    ctx.beginPath();
    ctx.roundRect(chinLineX + chinLineW - chinLabelWidth - 2, chinLineY - 10, chinLabelWidth, 16, 3);
    ctx.fill();
    ctx.fillStyle = "#f3fbfb";
    ctx.textAlign = "center";
    ctx.fillText(chinLabelText, chinLineX + chinLineW - chinLabelWidth / 2 - 2, chinLineY - 2);
    
    ctx.restore();
  }

  private drawICAOWarnings(ctx: CanvasRenderingContext2D) {
    const selected = this.active();
    if (!selected || !this.showGuide) return;
    
    const w = this.canvasW;
    const h = this.canvasH;
    const preset = GUIDE_PRESETS[this.guidePreset];
    
    // Calculate checks using preset validation rules
    const facePercentage = (selected.h / h) * 100;
    const faceSizeOk = facePercentage >= preset.minFaceHeightPercent && facePercentage <= preset.maxFaceHeightPercent;
    const aspectRatio = selected.w / selected.h;
    const aspectOk = aspectRatio > preset.minAspectRatio && aspectRatio < preset.maxAspectRatio;
    const shoulderOk = selected.h >= h * (preset.minShoulderHeightPercent / 100);
    
    const cx = selected.x + selected.w / 2;
    const cy = selected.y + selected.h / 2;
    const centered = Math.abs(cx - w / 2) < w * preset.centerToleranceX && Math.abs(cy - h / 2) < h * preset.centerToleranceY;
    
    const warnings: string[] = [];
    if (!faceSizeOk) warnings.push(`Face ${Math.round(facePercentage)}% (need ${preset.minFaceHeightPercent}-${preset.maxFaceHeightPercent}%)`);
    if (!aspectOk) warnings.push("Adjust aspect ratio");
    if (!shoulderOk) warnings.push("Shoulders not visible");
    if (!centered) warnings.push("Not centered");
    
    // Add AI face detection warnings if available
    if (selected.faceDetected && selected.headTiltAngle !== undefined) {
      if (Math.abs(selected.headTiltAngle) >= 5) {
        warnings.push(`Head tilted ${Math.abs(selected.headTiltAngle).toFixed(1)}° (max 5°)`);
      }
    }
    
    if (warnings.length === 0) return;
    
    // Draw warning indicator in bottom-right corner
    ctx.save();
    ctx.font = "600 10px 'Inter', sans-serif";
    
    const padding = 10;
    const lineHeight = 16;
    const warningWidth = Math.max(...warnings.map(w => ctx.measureText(w).width)) + 24;
    const warningHeight = warnings.length * lineHeight + padding * 2;
    
    const warningX = w - warningWidth - 16;
    const warningY = h - warningHeight - 16;
    
    // Warning box background
    ctx.fillStyle = "rgba(239, 68, 68, 0.95)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.roundRect(warningX, warningY, warningWidth, warningHeight, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    
    // Warning icon
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    const iconX = warningX + 12;
    const iconY = warningY + padding + 2;
    ctx.moveTo(iconX, iconY);
    ctx.lineTo(iconX, iconY + 6);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fillRect(iconX - 1, iconY + 9, 2, 2);
    
    // Warning text
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    warnings.forEach((warning, i) => {
      ctx.fillText(warning, warningX + 24, warningY + padding + i * lineHeight);
    });
    
    ctx.restore();
  }

  private drawSelectChrome(ctx: CanvasRenderingContext2D, l: Layer) {
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(l.x, l.y, l.w, l.h);
    ctx.setLineDash([]);
    const hs = handlesFor(l, 10);
    ctx.fillStyle = "#fffdf8";
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 1.6;
    Object.values(hs).forEach((h) => {
      ctx.fillRect(h.x, h.y, h.w, h.h);
      ctx.strokeRect(h.x, h.y, h.w, h.h);
    });
    
    // Show distance indicators when dragging and guide is visible
    if (this.drag.kind === "layer-move" && this.showGuide) {
      const w = this.canvasW;
      const h = this.canvasH;
      const preset = GUIDE_PRESETS[this.guidePreset];
      const aspectRatio = w / h;
      
      let faceXInset = preset.faceXInset;
      let faceTopInset = preset.faceTopInset;
      let faceBottomInset = preset.faceBottomInset;
      
      if (aspectRatio > 0.9) {
        const factor = 0.85;
        faceXInset *= factor;
        faceTopInset *= factor;
        faceBottomInset *= factor;
      }
      
      const faceX = w * faceXInset;
      const faceY = h * faceTopInset;
      const faceW = w * (1 - faceXInset * 2);
      const faceH = h * (1 - faceTopInset - faceBottomInset);
      const faceCenterX = faceX + faceW / 2;
      const faceCenterY = faceY + faceH / 2;
      
      const layerCenterX = l.x + l.w / 2;
      const layerCenterY = l.y + l.h / 2;
      
      const offsetX = layerCenterX - faceCenterX;
      const offsetY = layerCenterY - faceCenterY;
      const offsetXCm = pxToCm(Math.abs(offsetX));
      const offsetYCm = pxToCm(Math.abs(offsetY));
      
      // Draw distance indicator
      const labelText = `${Math.round(offsetX)}px (${offsetXCm.toFixed(1)}cm), ${Math.round(offsetY)}px (${offsetYCm.toFixed(1)}cm)`;
      ctx.font = "600 11px 'Inter', sans-serif";
      const labelWidth = ctx.measureText(labelText).width + 16;
      
      const labelX = layerCenterX - labelWidth / 2;
      const labelY = l.y - 20;
      
      ctx.fillStyle = "rgba(37, 99, 235, 0.95)";
      ctx.shadowColor = "rgba(0, 0, 0, 0.2)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.roundRect(labelX, labelY, labelWidth, 18, 4);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      
      ctx.fillStyle = "#f3fbfb";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, layerCenterX, labelY + 9);
    }
    
    ctx.restore();
  }

  private drawCrop(ctx: CanvasRenderingContext2D, r: Rect) {
    ctx.save();
    ctx.fillStyle = "rgba(20, 16, 12, 0.45)";
    ctx.fillRect(0, 0, this.canvasW, r.y);
    ctx.fillRect(0, r.y + r.h, this.canvasW, this.canvasH - (r.y + r.h));
    ctx.fillRect(0, r.y, r.x, r.h);
    ctx.fillRect(r.x + r.w, r.y, this.canvasW - (r.x + r.w), r.h);
    ctx.strokeStyle = "#fffdf8";
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(r.x + r.w / 3, r.y);
    ctx.lineTo(r.x + r.w / 3, r.y + r.h);
    ctx.moveTo(r.x + (r.w * 2) / 3, r.y);
    ctx.lineTo(r.x + (r.w * 2) / 3, r.y + r.h);
    ctx.moveTo(r.x, r.y + r.h / 3);
    ctx.lineTo(r.x + r.w, r.y + r.h / 3);
    ctx.moveTo(r.x, r.y + (r.h * 2) / 3);
    ctx.lineTo(r.x + r.w, r.y + (r.h * 2) / 3);
    ctx.stroke();
    const hs = handlesFor(r, 12);
    ctx.fillStyle = "#fffdf8";
    ctx.strokeStyle = "#2563eb";
    Object.values(hs).forEach((h) => {
      ctx.fillRect(h.x, h.y, h.w, h.h);
      ctx.strokeRect(h.x, h.y, h.w, h.h);
    });
    ctx.restore();
  }

  private drawCanvasResize(ctx: CanvasRenderingContext2D) {
    const w = this.canvasW;
    const h = this.canvasH;
    ctx.save();

    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.setLineDash([]);

    const hs = handlesFor({ x: 0, y: 0, w, h }, 14);
    Object.values(hs).forEach((hr) => {
      if (hr.type === "edge") {
        ctx.fillStyle = "#2563eb";
        ctx.strokeStyle = "#fffdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(hr.x, hr.y, hr.w, hr.h, 4);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fffdf8";
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 2;
        ctx.fillRect(hr.x, hr.y, hr.w, hr.h);
        ctx.strokeRect(hr.x, hr.y, hr.w, hr.h);
      }
    });

    const unitMode = useStudio.getState().unitMode;
    const label = formatSize(w, h, unitMode);
    ctx.font = "600 11px 'Inter', sans-serif";
    const tw = ctx.measureText(label).width + 18;
    const labelY = h + 8;

    ctx.fillStyle = "rgba(37, 99, 235, 0.94)";
    ctx.beginPath();
    ctx.roundRect(w / 2 - tw / 2, labelY, tw, 22, 6);
    ctx.fill();
    ctx.fillStyle = "#f3fbfb";
    ctx.textAlign = "center";
    ctx.fillText(label, w / 2, labelY + 15);

    if (this.drag.kind === "canvas-resize") {
      const tooltipText = formatSize(w, h, unitMode);
      ctx.font = "700 14px 'Inter', sans-serif";
      const tooltipW = ctx.measureText(tooltipText).width + 24;
      const tooltipX = w / 2 - tooltipW / 2;
      const tooltipY = h / 2 - 20;

      ctx.fillStyle = "rgba(37, 99, 235, 0.96)";
      ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.roundRect(tooltipX, tooltipY, tooltipW, 40, 8);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.fillText(tooltipText, w / 2, tooltipY + 16);
      ctx.font = "400 11px 'Inter', sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
      ctx.fillText(cmLabel(w, h), w / 2, tooltipY + 30);
    }

    ctx.restore();
  }

  private drawMarquee(ctx: CanvasRenderingContext2D, r: Rect) {
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.lineDashOffset = -this.dash;
    if (this.marqueeType === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.abs(r.w / 2), Math.abs(r.h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  renderPrint() {
    const canvas = this.print;
    const ctx = this.pctx;
    if (!canvas || !ctx) return;
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    canvas.width = sheetW;
    canvas.height = sheetH;
    if (this.printOverlay) {
      this.printOverlay.width = sheetW;
      this.printOverlay.height = sheetH;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sheetW, sheetH);

    const xPos: number[] = [];
    const yPos: number[] = [];
    
    // Performance: Cache rendered tiles to avoid re-filtering layers
    this.tiles.forEach((t) => {
      xPos.push(t.x, t.x + t.w);
      yPos.push(t.y, t.y + t.h);
      
      ctx.save();
      ctx.translate(t.x + t.w / 2, t.y + t.h / 2);
      if (t.rotation) ctx.rotate((t.rotation * Math.PI) / 180);
      
      const dw = t.rotation % 180 !== 0 ? t.h : t.w;
      const dh = t.rotation % 180 !== 0 ? t.w : t.h;
      
      if (t.source === "composite" && this.main) {
        // Use the main canvas directly (already cached)
        ctx.drawImage(this.main, -dw / 2, -dh / 2, dw, dh);
      } else {
        const layer = this.layerById(t.source);
        if (layer) {
          // Use per-layer filter cache if available (massive performance win!)
          if (layer.filteredCache) {
            // Draw cached filtered layer
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = dw;
            tempCanvas.height = dh;
            const tempCtx = tempCanvas.getContext('2d');
            if (tempCtx) {
              // Draw white background
              tempCtx.fillStyle = "#ffffff";
              tempCtx.fillRect(0, 0, dw, dh);
              
              // Draw frame if needed
              if (this.frame !== "none") {
                this.drawFrame(tempCtx, dw, dh);
              }
              
              // Draw the cached filtered layer scaled to tile size
              tempCtx.drawImage(layer.filteredCache, 0, 0, dw, dh);
              
              // Draw cutting border if needed
              if (this.cuttingBorder > 0) {
                tempCtx.strokeStyle = "#111111";
                tempCtx.lineWidth = this.cuttingBorder;
                tempCtx.strokeRect(
                  this.cuttingBorder / 2,
                  this.cuttingBorder / 2,
                  dw - this.cuttingBorder,
                  dh - this.cuttingBorder
                );
              }
              
              // Draw caption if enabled
              if (this.hasBannerContent()) {
                this.drawBanner(tempCtx, dw, dh);
              }
              
              ctx.drawImage(tempCanvas, -dw / 2, -dh / 2);
            }
          } else {
            // Fallback to old method if cache not available
            this.blitLayer(ctx, layer, -dw / 2, -dh / 2, dw, dh);
          }
        } else if (this.main) {
          ctx.drawImage(this.main, -dw / 2, -dh / 2, dw, dh);
        }
      }
      
      ctx.restore();
      
      if (this.cutGuides) {
        ctx.strokeStyle = "#111";
        ctx.lineWidth = 1.1;
        ctx.strokeRect(t.x, t.y, t.w, t.h);
      }
      if (this.cornerMarks) this.drawCross(ctx, t.x, t.y, t.w, t.h);
    });

    if (this.trimmerLines && this.tiles.length) {
      ctx.save();
      ctx.strokeStyle = "#d7d0c5";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      Array.from(new Set(xPos)).forEach((x) => {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, sheetH);
        ctx.stroke();
      });
      Array.from(new Set(yPos)).forEach((y) => {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(sheetW, y);
        ctx.stroke();
      });
      ctx.restore();
    }

    const shop = useStudio.getState().shop;
    if (shop.footerOnSheet && shop.name) {
      ctx.fillStyle = "#6a645b";
      ctx.font = "500 18px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${shop.name}${shop.phone ? "  ·  " + shop.phone : ""}`, sheetW / 2, sheetH - 16);
    }
    this.emitPreviewRender("print");
  }

  private blitLayer(ctx: CanvasRenderingContext2D, l: Layer, x: number, y: number, w: number, h: number) {
    ctx.save();
    if (l.bgReplaced) {
      ctx.fillStyle = l.bgColor;
      ctx.fillRect(x, y, w, h);
    }
    const a = l.adjustments;
    ctx.filter = `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%) blur(${a.smoothing}px)`;
    ctx.drawImage(l.current, x, y, w, h);
    ctx.filter = "none";
    if (a.warmth !== 0) {
      const alpha = (Math.abs(a.warmth) / 100) * 0.32;
      ctx.fillStyle = a.warmth > 0 ? `rgba(210, 140, 70, ${alpha})` : `rgba(70, 130, 200, ${alpha})`;
      ctx.fillRect(x, y, w, h);
    }
    if (l.strokes.length && l.w > 0 && l.h > 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(w / l.w, h / l.h);
      l.strokes.forEach((s) => this.drawStroke(ctx, s));
      ctx.restore();
    }
    ctx.restore();
  }

  private drawCross(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const len = 10;
    ctx.strokeStyle = "#6a645b";
    ctx.lineWidth = 1;
    const corners = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ];
    corners.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.moveTo(cx - len, cy);
      ctx.lineTo(cx + len, cy);
      ctx.moveTo(cx, cy - len);
      ctx.lineTo(cx, cy + len);
      ctx.stroke();
    });
  }

  drawPrintOverlay() {
    const ctx = this.poctx;
    const canvas = this.printOverlay;
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw snap lines
    if (this.printSnapX !== null) {
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(this.printSnapX, 0);
      ctx.lineTo(this.printSnapX, canvas.height);
      ctx.stroke();
      ctx.restore();
    }
    if (this.printSnapY !== null) {
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, this.printSnapY);
      ctx.lineTo(canvas.width, this.printSnapY);
      ctx.stroke();
      ctx.restore();
    }
    
    // Draw drag selection box
    if (this.dragSelectionBox) {
      const box = this.dragSelectionBox;
      ctx.save();
      ctx.fillStyle = "rgba(37, 99, 235, 0.1)";
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.restore();
    }
    
    // Draw multi-selected tiles (light highlight)
    if (this.selectedTileIds.length > 0) {
      ctx.save();
      ctx.strokeStyle = "#ff6b35"; // Orange for multi-select visibility
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 4]);
      this.selectedTileIds.forEach((id) => {
        const tile = this.tiles.find((t) => t.id === id);
        if (tile && tile.id !== this.selectedTileId) {
          ctx.strokeRect(tile.x, tile.y, tile.w, tile.h);
        }
      });
      ctx.restore();
    }
    
    // Draw primary selected tile (with handles)
    const t = this.tiles.find((x) => x.id === this.selectedTileId);
    if (!t) return;
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 3;
    ctx.strokeRect(t.x, t.y, t.w, t.h);
    const hs = handlesFor(t, 10);
    ctx.fillStyle = "#fffdf8";
    Object.values(hs).forEach((h) => {
      ctx.fillRect(h.x, h.y, h.w, h.h);
      ctx.strokeRect(h.x, h.y, h.w, h.h);
    });
    const mmX = Math.round(pxToMm(t.x));
    const mmY = Math.round(pxToMm(t.y));
    const selectionInfo = this.selectedTileIds.length > 1 ? ` · ${this.selectedTileIds.length} selected` : "";
    const label = `${mmX} mm, ${mmY} mm  ·  drag / resize${selectionInfo}`;
    ctx.font = "600 13px 'Inter', sans-serif";
    const tw = ctx.measureText(label).width + 16;
    ctx.fillStyle = "rgba(28, 25, 21, 0.92)";
    ctx.beginPath();
    ctx.roundRect(t.x + t.w / 2 - tw / 2, t.y - 28, tw, 22, 6);
    ctx.fill();
    ctx.fillStyle = "#fffdf8";
    ctx.textAlign = "center";
    ctx.fillText(label, t.x + t.w / 2, t.y - 13);
    ctx.restore();
  }

  private renderStudioAtScale(targetCanvas: HTMLCanvasElement, scale: number): void {
    const ctx = targetCanvas.getContext("2d");
    if (!ctx) return;

    const outW = Math.max(1, Math.round(this.canvasW * scale));
    const outH = Math.max(1, Math.round(this.canvasH * scale));
    targetCanvas.width = outW;
    targetCanvas.height = outH;

    ctx.save();
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.clearRect(0, 0, this.canvasW, this.canvasH);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, this.canvasW, this.canvasH);

    this.layers.forEach((l) => {
      if (!l.visible) return;
      ctx.save();

      if (l.bgReplaced) {
        ctx.fillStyle = l.bgColor;
        ctx.fillRect(l.x, l.y, l.w, l.h);
      }

      const a = l.adjustments;
      ctx.filter = `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%) blur(${a.smoothing}px)`;
      ctx.drawImage(l.current, l.x, l.y, l.w, l.h);
      ctx.filter = "none";

      if (a.warmth !== 0) {
        const alpha = (Math.abs(a.warmth) / 100) * 0.32;
        ctx.fillStyle = a.warmth > 0 ? `rgba(210, 140, 70, ${alpha})` : `rgba(70, 130, 200, ${alpha})`;
        ctx.fillRect(l.x, l.y, l.w, l.h);
      }

      if (l.strokes.length) {
        ctx.save();
        ctx.translate(l.x, l.y);
        l.strokes.forEach((s) => this.drawStroke(ctx, s));
        ctx.restore();
      }
      ctx.restore();
    });

    this.drawFrame(ctx, this.canvasW, this.canvasH);
    if (this.cuttingBorder > 0) {
      ctx.strokeStyle = "#111111";
      ctx.lineWidth = this.cuttingBorder;
      ctx.strokeRect(
        this.cuttingBorder / 2,
        this.cuttingBorder / 2,
        this.canvasW - this.cuttingBorder,
        this.canvasH - this.cuttingBorder,
      );
    }
    if (this.hasBannerContent()) {
      this.drawBanner(ctx, this.canvasW, this.canvasH);
    }
    ctx.restore();
  }

  private buildHdCanvas(dpi?: number): { canvas: HTMLCanvasElement; targetDpi: number; clamped: boolean } | null {
    if (!this.main) return null;
    const targetDpi = dpi ?? useStudio.getState().exportDpi ?? 300;
    const { scale, clamped } = clampExportScale(this.canvasW, this.canvasH, targetDpi / 300);

    const off = document.createElement("canvas");
    this.renderStudioAtScale(off, scale);
    const octx = off.getContext("2d");
    if (!octx) return null;
    this.drawWatermark(octx, off.width, off.height);
    return { canvas: off, targetDpi, clamped };
  }

  private buildPrintCanvas(dpi?: number): { canvas: HTMLCanvasElement; targetDpi: number; clamped: boolean; widthMm: number; heightMm: number } | null {
    if (!this.print) return null;
    const targetDpi = dpi ?? useStudio.getState().exportDpi ?? 300;

    const paper = this.currentPaper();
    const baseW = Math.max(1, Math.round(mmToPx(paper.wMm)));
    const baseH = Math.max(1, Math.round(mmToPx(paper.hMm)));
    const { scale, clamped } = clampExportScale(baseW, baseH, targetDpi / 300);

    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(baseW * scale));
    off.height = Math.max(1, Math.round(baseH * scale));
    const octx = off.getContext("2d");
    if (!octx) return null;

    octx.save();
    octx.scale(scale, scale);
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = "high";

    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, baseW, baseH);

    // Pre-render composite once if any tile uses it
    let compCanvas: HTMLCanvasElement | null = null;
    if (this.tiles.some((t) => t.source === "composite" || !this.layerById(t.source))) {
      compCanvas = document.createElement("canvas");
      const { scale: compScale } = clampExportScale(this.canvasW, this.canvasH, scale);
      this.renderStudioAtScale(compCanvas, compScale);
    }

    const xPos: number[] = [];
    const yPos: number[] = [];

    this.tiles.forEach((t) => {
      xPos.push(t.x, t.x + t.w);
      yPos.push(t.y, t.y + t.h);

      octx.save();
      octx.translate(t.x + t.w / 2, t.y + t.h / 2);
      if (t.rotation) octx.rotate((t.rotation * Math.PI) / 180);
      const dw = t.rotation % 180 !== 0 ? t.h : t.w;
      const dh = t.rotation % 180 !== 0 ? t.w : t.h;

      if (t.source === "composite" && compCanvas) {
        octx.drawImage(compCanvas, -dw / 2, -dh / 2, dw, dh);
      } else {
        const layer = this.layerById(t.source);
        if (layer) {
          octx.save();
          octx.translate(-dw / 2, -dh / 2);
          octx.fillStyle = "#ffffff";
          octx.fillRect(0, 0, dw, dh);
          this.blitLayer(octx, layer, 0, 0, dw, dh);
          if (this.frame !== "none") {
            this.drawFrame(octx, dw, dh);
          }
          if (this.cuttingBorder > 0) {
            octx.strokeStyle = "#111111";
            octx.lineWidth = this.cuttingBorder;
            octx.strokeRect(
              this.cuttingBorder / 2,
              this.cuttingBorder / 2,
              dw - this.cuttingBorder,
              dh - this.cuttingBorder,
            );
          }
          if (this.hasBannerContent()) {
            this.drawBanner(octx, dw, dh);
          }
          octx.restore();
        } else if (compCanvas) {
          octx.drawImage(compCanvas, -dw / 2, -dh / 2, dw, dh);
        }
      }
      octx.restore();

      if (this.cutGuides) {
        octx.strokeStyle = "#111";
        octx.lineWidth = 1.1;
        octx.strokeRect(t.x, t.y, t.w, t.h);
      }
      if (this.cornerMarks) this.drawCross(octx, t.x, t.y, t.w, t.h);
    });

    if (this.trimmerLines && this.tiles.length) {
      octx.save();
      octx.strokeStyle = "#d7d0c5";
      octx.lineWidth = 1;
      octx.setLineDash([4, 6]);
      Array.from(new Set(xPos)).forEach((x) => {
        octx.beginPath();
        octx.moveTo(x, 0);
        octx.lineTo(x, baseH);
        octx.stroke();
      });
      Array.from(new Set(yPos)).forEach((y) => {
        octx.beginPath();
        octx.moveTo(0, y);
        octx.lineTo(baseW, y);
        octx.stroke();
      });
      octx.restore();
    }

    const shop = useStudio.getState().shop;
    if (shop.footerOnSheet && shop.name) {
      octx.fillStyle = "#6a645b";
      octx.font = "500 18px 'Inter', sans-serif";
      octx.textAlign = "center";
      octx.fillText(`${shop.name}${shop.phone ? "  ·  " + shop.phone : ""}`, baseW / 2, baseH - 16);
    }

    octx.restore();
    this.drawWatermark(octx, off.width, off.height);
    return { canvas: off, targetDpi, clamped, widthMm: paper.wMm, heightMm: paper.hMm };
  }

  async replaceActiveImage(canvas: HTMLCanvasElement, label = "Image transform") {
    const l = this.active();
    if (!l) return;
    this.pushUndo(label);
    const img = await canvasToImage(canvas);
    l.current = img;
    l.strokes = [];
    clearBgRemovalCache(l);
    this.invalidateLayerFilterCache(l.id);
    const scale = Math.min(this.canvasW / Math.max(1, img.width), this.canvasH / Math.max(1, img.height));
    l.w = Math.round(img.width * scale);
    l.h = Math.round(img.height * scale);
    l.x = Math.round((this.canvasW - l.w) / 2);
    l.y = Math.round((this.canvasH - l.h) / 2);
    l.aspect = img.width / Math.max(1, img.height);
    this.renderAll();
    this.sync();
  }

  /**
   * Adaptive signature cleaner: turns phone photos of black/blue ink signatures
   * into pure white paper + crisp high-contrast ink for govt portals (<20 KB).
   */
  async cleanSignatureActive() {
    const l = this.active();
    if (!l) {
      toast.message("Import a signature photo first");
      return;
    }
    this.pushUndo("Clean signature");
    const src = l.current;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const d = id.data;

    // Sample paper luminance (80th percentile) so shadows don't crush ink
    const samples: number[] = [];
    const step = Math.max(1, Math.floor((c.width * c.height) / 4000));
    for (let p = 0; p < c.width * c.height; p += step) {
      const i = p * 4;
      samples.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    }
    samples.sort((a, b) => a - b);
    const paperLum = samples[Math.floor(samples.length * 0.78)] ?? 200;
    const whiteCut = Math.max(115, paperLum * 0.84);
    const darkCut = Math.max(30, whiteCut * 0.56);

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum >= whiteCut) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
        d[i + 3] = 255;
      } else if (lum <= darkCut) {
        // Preserve rich dark ink while removing faint gray paper noise
        const darken = Math.max(0.15, lum / Math.max(1, darkCut));
        d[i] = Math.round(r * darken * 0.55);
        d[i + 1] = Math.round(g * darken * 0.55);
        d[i + 2] = Math.round(b * darken * 0.65);
        d[i + 3] = 255;
      } else {
        // Smooth anti-aliased edge ramp between ink and pure white
        const t = (lum - darkCut) / Math.max(1, whiteCut - darkCut);
        d[i] = Math.round(r + (255 - r) * t);
        d[i + 1] = Math.round(g + (255 - g) * t);
        d[i + 2] = Math.round(b + (255 - b) * t);
        d[i + 3] = 255;
      }
    }

    ctx.putImageData(id, 0, 0);
    l.current = await canvasToImage(c);
    l.adjustments = cloneAdj();
    l.strokes = [];
    clearBgRemovalCache(l);
    this.invalidateLayerFilterCache(l.id);
    this.renderAll();
    this.sync();
    toast.success("Signature cleaned — pure white background");
  }

  /**
   * Dual-side ID Card sheet: places Front + Back at exact physical CR80 size
   * (85.6 × 54 mm at 300 DPI) centered neatly on the current paper with cut boxes.
   */
  printIdCardPair() {
    const visible = this.layers.filter((l) => l.visible);
    if (!visible.length) {
      toast.message("Import front & back ID card photos in Studio first");
      return;
    }
    this.pushUndo("ID Front + Back sheet");
    const paper = this.currentPaper();
    const sheetW = Math.round(mmToPx(paper.wMm));
    const sheetH = Math.round(mmToPx(paper.hMm));
    const cardW = Math.round(mmToPx(85.6));
    const cardH = Math.round(mmToPx(54));
    const gap = Math.round(mmToPx(Math.max(4, this.gapMm)));

    const frontSrc = visible[0].id;
    const backSrc = visible[1]?.id ?? visible[0].id;
    const canSideBySide = cardW * 2 + gap <= sheetW - mmToPx(6);

    if (canSideBySide) {
      const startX = Math.round((sheetW - (cardW * 2 + gap)) / 2);
      const startY = Math.round((sheetH - cardH) / 2);
      this.tiles = [
        { id: uid("tile"), x: startX, y: startY, w: cardW, h: cardH, rotation: 0, source: frontSrc, locked: false },
        { id: uid("tile"), x: startX + cardW + gap, y: startY, w: cardW, h: cardH, rotation: 0, source: backSrc, locked: false },
      ];
    } else {
      const startX = Math.round((sheetW - cardW) / 2);
      const startY = Math.round((sheetH - (cardH * 2 + gap)) / 2);
      this.tiles = [
        { id: uid("tile"), x: startX, y: startY, w: cardW, h: cardH, rotation: 0, source: frontSrc, locked: false },
        { id: uid("tile"), x: startX, y: startY + cardH + gap, w: cardW, h: cardH, rotation: 0, source: backSrc, locked: false },
      ];
    }

    this.selectedTileId = this.tiles[0].id;
    this.selectedTileIds = [this.tiles[0].id];
    this.copies = 2;
    this.cutGuides = true;
    this.cornerMarks = true;
    this.tilesModified = false;
    this.renderPrint();
    this.drawPrintOverlay();
    this.sync();
    toast.success(
      visible.length >= 2
        ? "Placed Front & Back at exact 85.6 × 54 mm"
        : "Placed 2 copies at exact 85.6 × 54 mm (import back side too for dual-side)",
    );
  }

  async exportHdJpeg(targetKb?: number, dpi?: number) {
    const built = this.buildHdCanvas(dpi);
    if (!built) return;
    const { canvas, targetDpi } = built;
    try {
      if (targetKb && targetKb > 0) {
        const res = await canvasToJpegTargetSize(canvas, targetKb);
        downloadBlob(res.blob, `CSC_${this.presetId}_${targetKb}kb_${targetDpi}dpi.jpg`);
        if (res.hitTarget) {
          toast.success(`Saved JPEG ${formatBytes(res.bytes)} (under ${targetKb} KB · ${res.width}×${res.height})`);
        } else {
          toast.warning(`Closest possible size: ${formatBytes(res.bytes)} (target was ${targetKb} KB)`);
        }
      } else {
        const blob = await canvasToJpegBlob(canvas, 0.92);
        downloadBlob(blob, `CSC_${this.presetId}_${targetDpi}dpi_${Date.now()}.jpg`);
        toast.success(`Saved HD JPEG (${formatBytes(blob.size)})`);
      }
    } catch (err) {
      toast.error(`JPEG export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  async copyHdToClipboard(dpi?: number) {
    const built = this.buildHdCanvas(dpi);
    if (!built) return;
    try {
      const ok = await copyCanvasToClipboard(built.canvas);
      if (ok) {
        toast.success("Copied image to clipboard — paste anywhere with Ctrl+V");
      } else {
        toast.warning("Clipboard image copy isn't supported in this browser");
      }
    } catch {
      toast.error("Could not copy image to clipboard");
    }
  }

  exportHd(dpi?: number) {
    const built = this.buildHdCanvas(dpi);
    if (!built) return;
    const { canvas: off, targetDpi, clamped } = built;
    const dataUrl = off.toDataURL("image/png");

    const a = document.createElement("a");
    a.download = `CSC_${this.presetId}_${targetDpi}dpi_${Date.now()}.png`;
    a.href = dataUrl;
    a.click();
    if (clamped) {
      toast.warning(`Export capped to ${off.width}×${off.height} px for browser stability`);
    } else {
      toast.success(`Saved HD ${targetDpi} DPI PNG`);
    }
  }

  async exportHdPdf(dpi?: number) {
    const built = this.buildHdCanvas(dpi);
    if (!built) return;
    const { canvas, targetDpi } = built;
    const wMm = pxToMm(this.canvasW);
    const hMm = pxToMm(this.canvasH);
    try {
      const pdf = await canvasToPdfBlob(canvas, wMm, hMm);
      downloadBlob(pdf, `CSC_${this.presetId}_${wMm.toFixed(0)}x${hMm.toFixed(0)}mm_${targetDpi}dpi.pdf`);
      toast.success(`Saved exact-size PDF (${wMm.toFixed(1)}×${hMm.toFixed(1)} mm)`);
    } catch (err) {
      toast.error(`PDF export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  async shareHd(dpi?: number) {
    const built = this.buildHdCanvas(dpi);
    if (!built) return;
    const { canvas, targetDpi } = built;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
    if (!blob) return;
    const result = await shareOrDownloadBlob(blob, `CSC_${this.presetId}_${targetDpi}dpi.png`, "CSC Studio Pro Photo");
    if (result === "shared") toast.success("Shared photo");
    else if (result === "downloaded") toast.success(`Saved HD ${targetDpi} DPI PNG`);
  }

  exportPrint(kind: "png" | "jpeg" = "png", dpi?: number) {
    const built = this.buildPrintCanvas(dpi);
    if (!built) return;
    const { canvas: off, targetDpi, clamped } = built;

    const dataUrl = kind === "png" ? off.toDataURL("image/png") : off.toDataURL("image/jpeg", 0.95);
    const a = document.createElement("a");
    a.download = `CSC_Sheet_${this.paperId}_${targetDpi}dpi_${Date.now()}.${kind === "png" ? "png" : "jpg"}`;
    a.href = dataUrl;
    a.click();
    if (clamped) {
      toast.warning(`Sheet export capped to ${off.width}×${off.height} px for browser stability`);
    } else {
      toast.success(`Downloaded HD ${targetDpi} DPI ${kind.toUpperCase()}`);
    }
  }

  async exportPrintPdf(dpi?: number) {
    const built = this.buildPrintCanvas(dpi);
    if (!built) return;
    const { canvas, targetDpi, widthMm, heightMm } = built;
    try {
      const pdf = await canvasToPdfBlob(canvas, widthMm, heightMm);
      downloadBlob(pdf, `CSC_Sheet_${this.paperId}_${targetDpi}dpi.pdf`);
      toast.success(`Saved exact-size PDF (${widthMm.toFixed(1)}×${heightMm.toFixed(1)} mm)`);
    } catch (err) {
      toast.error(`PDF export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  async sharePrint(dpi?: number) {
    const built = this.buildPrintCanvas(dpi);
    if (!built) return;
    const { canvas, targetDpi } = built;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
    if (!blob) return;
    const result = await shareOrDownloadBlob(blob, `CSC_Sheet_${this.paperId}_${targetDpi}dpi.png`, "CSC Studio Print Sheet");
    if (result === "shared") toast.success("Shared print sheet");
    else if (result === "downloaded") toast.success(`Downloaded HD ${targetDpi} DPI PNG`);
  }

  private drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const wm = useStudio.getState().watermark;
    if (!wm?.enabled || !wm.text) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, wm.opacity));
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(0,0,0,0.8)";
    ctx.lineWidth = 2;
    const size = Math.max(10, wm.size * (w / 800));
    ctx.font = `bold ${size}px Arial, sans-serif`;
    ctx.textBaseline = "alphabetic";
    const tw = ctx.measureText(wm.text).width;
    let x = 12;
    let y = h - 12;
    switch (wm.position) {
      case "br":
        x = w - tw - 12;
        y = h - 12;
        break;
      case "bl":
        x = 12;
        y = h - 12;
        break;
      case "tr":
        x = w - tw - 12;
        y = size + 8;
        break;
      case "tl":
        x = 12;
        y = size + 8;
        break;
      case "center":
        x = (w - tw) / 2;
        y = h / 2;
        break;
    }
    ctx.strokeText(wm.text, x, y);
    ctx.fillText(wm.text, x, y);
    ctx.restore();
  }

  printSheet() {
    this.setPage("print");
    useStudio.getState().patch({ printPreviewOpen: true });
  }

  confirmPrint() {
    this.renderPrint();
    useStudio.getState().patch({ printPreviewOpen: false });
    window.setTimeout(() => window.print(), 120);
  }

  checkPhotoQuality(layer: Layer) {
    const dpiW = layer.original.naturalWidth / (this.canvasW / 300);
    const dpiH = layer.original.naturalHeight / (this.canvasH / 300);
    const effectiveDpi = Math.min(dpiW, dpiH);
    if (effectiveDpi < 200) {
      const msg = `"${layer.filename}" is ~${Math.round(effectiveDpi)} DPI at print size (recommended = 200 DPI). Print may look soft.`;
      useStudio.getState().patch({ qualityWarning: msg });
      toast.warning("Low resolution photo", { description: msg, duration: 6000 });
    }
  }

  toggleTheme() {
    const next = useStudio.getState().theme === "dark" ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    persistTheme(next);
    useStudio.getState().patch({ theme: next });
  }

  setShop<K extends keyof ReturnType<typeof useStudio.getState>["shop"]>(
    key: K,
    value: ReturnType<typeof useStudio.getState>["shop"][K],
  ) {
    const shop = { ...useStudio.getState().shop, [key]: value };
    persistShop(shop);
    useStudio.getState().patch({ shop });
    this.renderPrint();
    this.sync();
  }

  private thumbOf(l: Layer) {
    const key = `${l.id}:${l.current.src.slice(-24)}:${Math.round(l.w)}x${Math.round(l.h)}:${l.adjustments.brightness}`;
    const cached = this.thumbCache.get(key);
    if (cached) return cached;
    const url = makeThumb(l.current);
    this.thumbCache.set(key, url);
    if (this.thumbCache.size > 40) {
      const first = this.thumbCache.keys().next().value;
      if (first) this.thumbCache.delete(first);
    }
    return url;
  }

  private meta(): LayerMeta[] {
    return this.layers.map((l) => ({
      id: l.id,
      filename: l.filename,
      w: l.w,
      h: l.h,
      x: l.x,
      y: l.y,
      visible: l.visible,
      locked: l.locked,
      thumb: this.thumbOf(l),
      adjustments: cloneAdj(l.adjustments),
      bgReplaced: l.bgReplaced,
      bgColor: l.bgColor,
      // Only sync face detection properties if they exist (avoid creating unnecessary objects)
      ...(l.faceDetected !== undefined && { faceDetected: l.faceDetected }),
      ...(l.faceConfidence !== undefined && { faceConfidence: l.faceConfidence }),
      ...(l.faceLandmarks !== undefined && { faceLandmarks: l.faceLandmarks }),
      ...(l.headTiltAngle !== undefined && { headTiltAngle: l.headTiltAngle }),
      ...(l.faceSize !== undefined && { faceSize: l.faceSize }),
      ...(l.original.naturalWidth > 0 && l.original.naturalHeight > 0 && l.w > 0 && l.h > 0 && {
        effectiveDpi: Math.round(
          Math.min(
            l.original.naturalWidth / (l.w / 300),
            l.original.naturalHeight / (l.h / 300),
          ),
        ),
      }),
    }));
  }

  private utilization() {
    const paper = this.currentPaper();
    const area = paper.wMm * paper.hMm;
    let used = 0;
    this.tiles.forEach((t) => {
      used += pxToMm(t.w) * pxToMm(t.h);
    });
    return Math.min(99, Math.round((used / area) * 100));
  }

  sync() {
    const shop = useStudio.getState().shop;
    const util = this.utilization();
    useStudio.getState().patch({
      page: this.page,
      tool: this.tool,
      canvasW: this.canvasW,
      canvasH: this.canvasH,
      presetId: this.presetId,
      zoom: this.zoom,
      printZoom: this.printZoom,
      selectedId: this.selectedId,
      layers: this.meta(),
      frame: this.frame,
      cuttingBorder: this.cuttingBorder,
      caption: { ...this.caption },
      showGuide: this.showGuide,
      guideOpacity: this.guideOpacity,
      showGrid: this.showGrid,
      lockAspect: this.lockAspect,
      brushMode: this.brushMode,
      brushSize: this.brushSize,
      brushOpacity: this.brushOpacity,
      brushHardness: this.brushHardness,
      brushShape: this.brushShape,
      brushColor: this.brushColor,
      brushFlow: this.brushFlow,
      pressureSensitivity: this.pressureSensitivity,
      bgTolerance: this.bgTolerance,
      paperId: this.paperId,
      packMode: this.packMode,
      copies: this.copies,
      gapMm: this.gapMm,
      marginMm: this.marginMm,
      cutGuides: this.cutGuides,
      cornerMarks: this.cornerMarks,
      trimmerLines: this.trimmerLines,
      tiles: this.tiles.map((t) => ({ ...t })),
      selectedTileId: this.selectedTileId,
      selectedTileIds: [...this.selectedTileIds],
      tileCount: this.tiles.length,
      utilization: util,
      bill: this.tiles.length * shop.rate,
      canUndo: this.undo.length > 0,
      canRedo: this.redo.length > 0,
      undoLabel: this.undo[this.undo.length - 1]?.label ?? null,
      redoLabel: this.redo[this.redo.length - 1]?.label ?? null,
      undoHistory: this.undo
        .map((e, index) => ({ index, label: e.label }))
        .slice(-10)
        .reverse(),
      marqueeActive: !!this.marquee,
      cropActive: this.tool === "crop",
    });
    this.schedulePersistWorkspace();
  }

  private syncLight() {
    if (!this.active()) return;
    useStudio.getState().patch({
      layers: this.meta(),
    });
  }
}

export const studio = new StudioEngine();