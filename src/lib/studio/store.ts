import { create } from "zustand";
import type {
  CaptionState,
  CustomPreset,
  FrameId,
  GuidePresetId,
  LayerMeta,
  PageId,
  PaperId,
  PresetId,
  PrintPackMode,
  PrintTile,
  ShopState,
  ToolId,
} from "./types";

export type SidebarTab = "adjust" | "layers";

/** Display unit preference for dimensions throughout the studio */
export type UnitMode = "px" | "cm" | "mm" | "in" | "px_cm" | "px_mm" | "px_in";

export interface StudioUI {
  page: PageId;
  tool: ToolId;
  theme: "light" | "dark";
  canvasW: number;
  canvasH: number;
  presetId: PresetId;
  zoom: number;
  selectedId: string | null;
  layers: LayerMeta[];
  printZoom: number;
  customPresetW: number;
  customPresetH: number;
  customPresets: CustomPreset[];
  customPaperWMm: number;
  customPaperHMm: number;
  frame: FrameId;
  cuttingBorder: number;
  caption: CaptionState;
  shop: ShopState;
  sidebar: SidebarTab;
  showGuide: boolean;
  guideOpacity: number;
  guidePreset: GuidePresetId;
  snapToGuide: boolean;
  faceDetectionEnabled: boolean;
  showGrid: boolean;
  gridOpacity: number;
  gridType: "basic" | "thirds" | "crosshair";
  gridSpacing: "fine" | "medium" | "coarse";
  showRulers: boolean;
  showMeasurementRulers: boolean;
  showPrintRulers: boolean;
  lockAspect: boolean;
  brushMode: "paint" | "eraser" | "blur" | "sharpen" | "dodge" | "burn";
  brushSize: number;
  brushOpacity: number;
  brushHardness: number;
  brushShape: "round" | "square" | "soft";
  brushColor: string;
  brushFlow: number;
  pressureSensitivity: boolean;
  bgTolerance: number;
  paperId: PaperId;
  packMode: PrintPackMode;
  copies: number;
  gapMm: number;
  marginMm: number;
  cutGuides: boolean;
  cornerMarks: boolean;
  trimmerLines: boolean;
  autoReflowPrint: boolean;
  tiles: PrintTile[];
  selectedTileId: string | null;
  selectedTileIds: string[]; // Multi-selection
  tileCount: number;
  utilization: number;
  bill: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undoHistory: Array<{ index: number; label: string }>;
  resetOpen: boolean;
  shortcutsOpen: boolean;
  settingsOpen: boolean;
  repackConfirmOpen: boolean;
  pendingRepackAction: (() => void) | null;
  deleteConfirmOpen: boolean;
  pendingDeleteCount: number;
  pendingDeleteIsAll: boolean;
  marqueeActive: boolean;
  cropActive: boolean;
  cropW: number;
  cropH: number;
  mobilePanel: "none" | "tools" | "side";
  /** Preferred unit for showing sizes (px / cm / mm / in / combinations) */
  unitMode: UnitMode;
  /** Export DPI for HD / print downloads */
  exportDpi: 150 | 200 | 300 | 600;
  /** Maximum dimension (px) for imported working thumbnails */
  maxImportSize: number;
  /** Print preview modal */
  printPreviewOpen: boolean;
  /** Quality warning for low-res photos */
  qualityWarning: string | null;
  /** Processing indicator */
  processing: boolean;
  processingLabel: string;
  /** Watermark settings */
  watermark: {
    enabled: boolean;
    text: string;
    opacity: number;
    size: number;
    position: "br" | "bl" | "tr" | "tl" | "center";
  };
  /** Recent backdrop colors */
  recentColors: string[];
  /** Crop aspect ratio preset id */
  cropAspectId: string;
  /** True when canvas/print sheet is panned off-center so UI shows Re-center pill */
  editorOffCenter: boolean;
  printOffCenter: boolean;
  /** Before/After original comparison toggle */
  compareOriginal: boolean;
  /** Split wipe divider ratio (0..1) when compareOriginal is active */
  compareSplit: number;
  /** BG mask refinement brush mode inside Backdrop tool */
  bgMaskBrushMode: "none" | "keep" | "erase";
}

export interface StudioActions {
  patch: (partial: Partial<StudioUI>) => void;
}

const today = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
};

function loadShop(): ShopState {
  try {
    const raw = localStorage.getItem("csc-studio-shop");
    if (raw) return { ...{ name: "", phone: "", rate: 5, footerOnSheet: false }, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { name: "", phone: "", rate: 5, footerOnSheet: false };
}

function loadUnitMode(): UnitMode {
  try {
    const v = localStorage.getItem("csc-studio-unit") as UnitMode | null;
    if (v && ["px", "cm", "mm", "in", "px_cm", "px_mm", "px_in"].includes(v)) return v;
  } catch {
    /* ignore */
  }
  return "px_cm";
}

const PREFS_STORAGE_KEY = "csc-studio-prefs";

const PERSISTED_PREF_KEYS = [
  "page",
  "tool",
  "sidebar",
  "presetId",
  "customPresetW",
  "customPresetH",
  "canvasW",
  "canvasH",
  "watermark",
  "exportDpi",
  "maxImportSize",
  "cutGuides",
  "cornerMarks",
  "trimmerLines",
  "autoReflowPrint",
  "brushSize",
  "brushFlow",
  "brushOpacity",
  "brushHardness",
  "brushShape",
  "brushColor",
  "pressureSensitivity",
  "bgTolerance",
  "lockAspect",
  "showRulers",
  "showMeasurementRulers",
  "showPrintRulers",
  "showGuide",
  "guideOpacity",
  "guidePreset",
  "snapToGuide",
  "faceDetectionEnabled",
  "showGrid",
  "gridOpacity",
  "gridType",
  "gridSpacing",
  "paperId",
  "customPaperWMm",
  "customPaperHMm",
  "customPresets",
  "gapMm",
  "marginMm",
] as const satisfies ReadonlyArray<keyof StudioUI>;

type PersistedPrefs = Partial<Pick<StudioUI, (typeof PERSISTED_PREF_KEYS)[number]>>;

function loadPrefs(): PersistedPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as PersistedPrefs;
  } catch {
    /* ignore */
  }
  return {};
}

function savePrefs(state: StudioUI) {
  if (typeof window === "undefined") return;
  try {
    const data: Record<string, unknown> = {};
    for (const key of PERSISTED_PREF_KEYS) {
      data[key] = state[key];
    }
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

const INITIAL_PREFS = loadPrefs();

export function clearPersistedPrefs() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(PREFS_STORAGE_KEY);
    localStorage.removeItem("csc-studio-theme");
    localStorage.removeItem("csc-studio-shop");
    localStorage.removeItem("csc-studio-unit");
    localStorage.removeItem("csc-studio-recent-colors");
  } catch {
    /* ignore */
  }
}

export const useStudio = create<StudioUI & StudioActions>((set) => ({
  page: "editor",
  tool: "select",
  theme: "light",
  canvasW: 413,
  canvasH: 531,
  presetId: "passport_in",
  zoom: 1.00,
  selectedId: null,
  layers: [],
  printZoom: 0.2,
  customPresetW: 0,
  customPresetH: 0,
  customPresets: INITIAL_PREFS.customPresets ?? [],
  customPaperWMm: INITIAL_PREFS.customPaperWMm ?? 100,
  customPaperHMm: INITIAL_PREFS.customPaperHMm ?? 150,
  frame: "none",
  cuttingBorder: 0,
  caption: { enabled: false, name: "", date: today(), exam: "" },
  shop: loadShop(),
  sidebar: "adjust",
  showGuide: INITIAL_PREFS.showGuide ?? false,
  guideOpacity: INITIAL_PREFS.guideOpacity ?? 80,
  guidePreset: INITIAL_PREFS.guidePreset ?? "icao",
  snapToGuide: INITIAL_PREFS.snapToGuide ?? true,
  faceDetectionEnabled: false,
  showGrid: INITIAL_PREFS.showGrid ?? false,
  gridOpacity: INITIAL_PREFS.gridOpacity ?? 18,
  gridType: INITIAL_PREFS.gridType ?? "basic",
  gridSpacing: INITIAL_PREFS.gridSpacing ?? "medium",
  showRulers: INITIAL_PREFS.showRulers ?? true,
  showMeasurementRulers: INITIAL_PREFS.showMeasurementRulers ?? false,
  showPrintRulers: INITIAL_PREFS.showPrintRulers ?? false,
  lockAspect: INITIAL_PREFS.lockAspect ?? false,
  brushMode: "paint",
  brushSize: INITIAL_PREFS.brushSize ?? 18,
  brushOpacity: INITIAL_PREFS.brushOpacity ?? 100,
  brushHardness: INITIAL_PREFS.brushHardness ?? 80,
  brushShape: INITIAL_PREFS.brushShape ?? "soft",
  brushColor: INITIAL_PREFS.brushColor ?? "#ffffff",
  brushFlow: INITIAL_PREFS.brushFlow ?? 100,
  pressureSensitivity: INITIAL_PREFS.pressureSensitivity ?? false,
  bgTolerance: INITIAL_PREFS.bgTolerance ?? 38,
  paperId: INITIAL_PREFS.paperId ?? "4x6",
  packMode: "copies",
  copies: 4,
  gapMm: INITIAL_PREFS.gapMm ?? 4,
  marginMm: INITIAL_PREFS.marginMm ?? 3,
  cutGuides: INITIAL_PREFS.cutGuides ?? true,
  cornerMarks: INITIAL_PREFS.cornerMarks ?? true,
  trimmerLines: INITIAL_PREFS.trimmerLines ?? true,
  autoReflowPrint: INITIAL_PREFS.autoReflowPrint ?? true,
  tiles: [],
  selectedTileId: null,
  selectedTileIds: [],
  tileCount: 0,
  utilization: 0,
  bill: 0,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  undoHistory: [],
  resetOpen: false,
  shortcutsOpen: false,
  settingsOpen: false,
  repackConfirmOpen: false,
  pendingRepackAction: null,
  deleteConfirmOpen: false,
  pendingDeleteCount: 0,
  pendingDeleteIsAll: false,
  marqueeActive: false,
  cropActive: false,
  cropW: 0,
  cropH: 0,
  mobilePanel: "none",
  unitMode: loadUnitMode(),
  exportDpi: INITIAL_PREFS.exportDpi ?? 300,
  maxImportSize: INITIAL_PREFS.maxImportSize ?? 2048,
  printPreviewOpen: false,
  qualityWarning: null,
  processing: false,
  processingLabel: "",
  watermark: INITIAL_PREFS.watermark ?? {
    enabled: false,
    text: "CSC Studio",
    opacity: 0.35,
    size: 14,
    position: "br",
  },
  recentColors: loadRecentColors(),
  cropAspectId: "free",
  editorOffCenter: false,
  printOffCenter: false,
  compareOriginal: false,
  compareSplit: 0.5,
  bgMaskBrushMode: "none",
  patch: (partial) =>
    set((state) => {
      const next = { ...state, ...partial };
      if (PERSISTED_PREF_KEYS.some((k) => k in partial)) {
        savePrefs(next);
      }
      return partial;
    }),
}));

function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem("csc-studio-recent-colors");
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter((c) => typeof c === "string").slice(0, 8);
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function persistRecentColors(colors: string[]) {
  try {
    localStorage.setItem("csc-studio-recent-colors", JSON.stringify(colors.slice(0, 8)));
  } catch {
    /* ignore */
  }
}

export function persistShop(shop: ShopState) {
  try {
    localStorage.setItem("csc-studio-shop", JSON.stringify(shop));
  } catch {
    /* ignore */
  }
}

export function persistTheme(theme: "light" | "dark") {
  try {
    localStorage.setItem("csc-studio-theme", theme);
  } catch {
    /* ignore */
  }
}

export function persistUnitMode(mode: UnitMode) {
  useStudio.getState().patch({ unitMode: mode });
  try {
    localStorage.setItem("csc-studio-unit", mode);
  } catch {
    /* ignore */
  }
}
