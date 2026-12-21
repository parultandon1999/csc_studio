export type ToolId =
  | "select"
  | "crop"
  | "marquee-rect"
  | "marquee-ellipse"
  | "brush"
  | "bg"
  | "canvas";

export type PresetId =
  | "passport_in"
  | "passport_us"
  | "ssc_upsc"
  | "nsdl_pan_photo"
  | "signature"
  | "driving_licence"
  | "uk_schengen_visa"
  | "canada_visa"
  | "uae_visa"
  | "voter_ration"
  | "pan_card"
  | "pvc_id"
  | "stamp_size"
  | "a4_scan"
  | "custom";

export type PaperId = "4x6" | "6x4" | "5x7" | "a4" | "a5" | "3x5" | "custom";

export interface CustomPreset {
  id: string;
  name: string;
  w: number;
  h: number;
}

export type FrameId = "none" | "thin-black" | "double-line" | "polaroid" | "studio-navy" | "warm-wood";

export type PageId = "editor" | "print";

export type BrushMode = "paint" | "eraser" | "blur" | "sharpen" | "dodge" | "burn";

export type BrushShape = "round" | "square" | "soft";

export type PrintPackMode = "copies" | "each-layer" | "mixed";

export type GuidePresetId = "icao" | "us" | "india" | "eu";

export interface GuidePreset {
  id: GuidePresetId;
  name: string;
  // Face zone dimensions as percentages of canvas
  faceXInset: number; // horizontal inset from edges
  faceTopInset: number; // inset from top
  faceBottomInset: number; // inset from bottom
  // Validation requirements
  minFaceHeightPercent: number; // min face height as % of canvas
  maxFaceHeightPercent: number; // max face height as % of canvas
  minAspectRatio: number; // min width/height ratio
  maxAspectRatio: number; // max width/height ratio
  minShoulderHeightPercent: number; // min layer height as % of canvas
  centerToleranceX: number; // horizontal centering tolerance (% of canvas)
  centerToleranceY: number; // vertical centering tolerance (% of canvas)
  eyeLinePosition: number; // eye line position as % from top of face zone
  chinLinePosition: number; // chin line position as % from top of face zone
  chinLineWidth: number; // chin line width as % of face zone width
}

export type TileSource = "composite" | string;

export interface Adjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  smoothing: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Stroke {
  type: "stroke" | "fill-shape";
  mode: BrushMode;
  color: string;
  size: number;
  opacity: number;
  flow?: number;
  hardness: number;
  brushShape: BrushShape;
  points?: Point[];
  shape?: "rect" | "ellipse";
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  pressure?: number[];
}

export interface Layer {
  id: string;
  filename: string;
  original: HTMLImageElement;
  current: HTMLImageElement;
  x: number;
  y: number;
  w: number;
  h: number;
  aspect: number;
  visible: boolean;
  locked: boolean;
  adjustments: Adjustments;
  bgReplaced: boolean;
  bgColor: string;
  bgTolerance: number;
  strokes: Stroke[];
  // Face detection results (optional, populated on demand)
  faceDetected?: boolean;
  faceConfidence?: number;
  faceLandmarks?: {
    leftEye: { x: number; y: number };
    rightEye: { x: number; y: number };
    noseTip: { x: number; y: number };
    mouthCenter: { x: number; y: number };
  };
  headTiltAngle?: number;
  faceSize?: number; // as percentage
  // Performance: cached filtered version
  filteredCache?: HTMLCanvasElement;
  filterCacheKey?: string;
  // Background removal cache (stores the background-removed version)
  bgRemovedCache?: HTMLImageElement;
  bgRemovedCacheKey?: string; // Hash of original image to detect if image changed
  // Cached raw AI alpha mask so bgTolerance changes refine edges instantaneously
  bgRawMask?: { data: Uint8Array; width: number; height: number };
  bgRawMaskKey?: string;
}

export interface LayerMeta {
  id: string;
  filename: string;
  w: number;
  h: number;
  x: number;
  y: number;
  visible: boolean;
  locked: boolean;
  thumb: string;
  adjustments: Adjustments;
  bgReplaced: boolean;
  bgColor: string;
  // Face detection results (synced from Layer)
  faceDetected?: boolean;
  faceConfidence?: number;
  faceLandmarks?: {
    leftEye: { x: number; y: number };
    rightEye: { x: number; y: number };
    noseTip: { x: number; y: number };
    mouthCenter: { x: number; y: number };
  };
  headTiltAngle?: number;
  faceSize?: number; // as percentage
  effectiveDpi?: number; // calculated print DPI at current canvas size
}

export interface PrintTile {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  source: TileSource;
  locked: boolean;
}

export interface CaptionState {
  enabled: boolean;
  name: string;
  date: string;
  exam: string;
}

export interface ShopState {
  name: string;
  phone: string;
  rate: number;
  footerOnSheet: boolean;
}

export interface HandleHit {
  key: string;
  cursor: string;
  type: "corner" | "edge";
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Snapshot {
  canvasW: number;
  canvasH: number;
  presetId: PresetId;
  customPresetW?: number;
  customPresetH?: number;
  frame: FrameId;
  cuttingBorder: number;
  caption: CaptionState;
  selectedId: string | null;
  selectedTileIds?: string[];
  page?: PageId;
  tool?: ToolId;
  sidebar?: "adjust" | "layers";
  zoom?: number;
  panX?: number;
  panY?: number;
  printZoom?: number;
  printPanX?: number;
  printPanY?: number;
  showGuide?: boolean;
  showGrid?: boolean;
  gridType?: "basic" | "thirds" | "crosshair";
  gridSpacing?: "fine" | "medium" | "coarse";
  gridOpacity?: number;
  showMeasurementRulers?: boolean;
  showPrintRulers?: boolean;
  faceDetectionEnabled?: boolean;
  paperId?: PaperId;
  customPaperWMm?: number;
  customPaperHMm?: number;
  gapMm?: number;
  marginMm?: number;
  packMode?: PrintPackMode;
  copies?: number;
  printTiles: PrintTile[];
  layers: Array<{
    id: string;
    filename: string;
    x: number;
    y: number;
    w: number;
    h: number;
    aspect: number;
    visible: boolean;
    locked: boolean;
    adjustments: Adjustments;
    bgReplaced: boolean;
    bgColor: string;
    bgTolerance: number;
    strokes: Stroke[];
    currentSrc: string;
    originalSrc: string;
    faceDetected?: boolean;
    faceConfidence?: number;
    faceLandmarks?: Layer["faceLandmarks"];
    headTiltAngle?: number;
    faceSize?: number;
  }>;
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  smoothing: 0,
};

export const HANDLE_CURSORS: Record<string, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};
