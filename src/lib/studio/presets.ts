import type { PaperId, PresetId } from "./types";

export interface SizePreset {
  id: PresetId;
  name: string;
  short: string;
  w: number;
  h: number;
  cmW: number;
  cmH: number;
  note: string;
  kbLimit?: number;
  category?: "id" | "portal" | "visa" | "doc";
}

export interface PaperSpec {
  id: PaperId;
  name: string;
  short: string;
  wMm: number;
  hMm: number;
  hint: string;
}

export const DPI = 300;

export const PRESETS: Record<Exclude<PresetId, "custom" | "original_largest">, SizePreset> = {
  passport_in: {
    id: "passport_in",
    name: "Indian Passport",
    short: "3.5 × 4.5 cm",
    w: 413,
    h: 531,
    cmW: 3.5,
    cmH: 4.5,
    note: "MEA / ICAO 35 × 45 mm at 300 DPI",
    category: "id",
  },
  ssc_upsc: {
    id: "ssc_upsc",
    name: "SSC / UPSC / Railway",
    short: "3.5 × 4.5 cm",
    w: 413,
    h: 531,
    cmW: 3.5,
    cmH: 4.5,
    note: "Govt portal upload (under 50 KB JPEG)",
    kbLimit: 50,
    category: "portal",
  },
  nsdl_pan_photo: {
    id: "nsdl_pan_photo",
    name: "NSDL / UTI PAN Photo",
    short: "2.5 × 3.5 cm",
    w: 295,
    h: 413,
    cmW: 2.5,
    cmH: 3.5,
    note: "PAN form upload (under 50 KB JPEG)",
    kbLimit: 50,
    category: "portal",
  },
  signature: {
    id: "signature",
    name: "Signature (Portal)",
    short: "3.5 × 1.5 cm",
    w: 413,
    h: 177,
    cmW: 3.5,
    cmH: 1.5,
    note: "SSC / PAN / Bank signature (<20 KB)",
    kbLimit: 20,
    category: "portal",
  },
  driving_licence: {
    id: "driving_licence",
    name: "Driving Licence / Parivahan",
    short: "3.5 × 4.5 cm",
    w: 413,
    h: 531,
    cmW: 3.5,
    cmH: 4.5,
    note: "Sarathi / Parivahan (<50 KB JPEG)",
    kbLimit: 50,
    category: "portal",
  },
  voter_ration: {
    id: "voter_ration",
    name: "Voter / Ration Card",
    short: "3.2 × 4.2 cm",
    w: 378,
    h: 496,
    cmW: 3.2,
    cmH: 4.2,
    note: "NVSP / state portal ID photo",
    kbLimit: 50,
    category: "portal",
  },
  passport_us: {
    id: "passport_us",
    name: "US Visa",
    short: '2 × 2"',
    w: 600,
    h: 600,
    cmW: 5.1,
    cmH: 5.1,
    note: "Square visa print, 51 × 51 mm",
    kbLimit: 240,
    category: "visa",
  },
  uk_schengen_visa: {
    id: "uk_schengen_visa",
    name: "UK / Schengen Visa",
    short: "3.5 × 4.5 cm",
    w: 413,
    h: 531,
    cmW: 3.5,
    cmH: 4.5,
    note: "Europe / UK standard (<100 KB)",
    kbLimit: 100,
    category: "visa",
  },
  canada_visa: {
    id: "canada_visa",
    name: "Canada Visa",
    short: "5.0 × 7.0 cm",
    w: 591,
    h: 827,
    cmW: 5.0,
    cmH: 7.0,
    note: "IRCC 50 × 70 mm print",
    category: "visa",
  },
  uae_visa: {
    id: "uae_visa",
    name: "UAE / Dubai Visa",
    short: "4.3 × 5.5 cm",
    w: 508,
    h: 650,
    cmW: 4.3,
    cmH: 5.5,
    note: "UAE entry photo standard",
    category: "visa",
  },
  pan_card: {
    id: "pan_card",
    name: "PAN Card",
    short: "2.5 × 3.5 cm",
    w: 295,
    h: 413,
    cmW: 2.5,
    cmH: 3.5,
    note: "Income-tax PAN print",
    category: "id",
  },
  pvc_id: {
    id: "pvc_id",
    name: "Aadhaar / PVC Card",
    short: "8.6 × 5.4 cm",
    w: 1012,
    h: 638,
    cmW: 8.6,
    cmH: 5.4,
    note: "CR80 smart card layout",
    category: "doc",
  },
  stamp_size: {
    id: "stamp_size",
    name: "Stamp Size",
    short: "2.0 × 2.5 cm",
    w: 236,
    h: 295,
    cmW: 2.0,
    cmH: 2.5,
    note: "Forms, affidavits, applications",
    category: "id",
  },
  a4_scan: {
    id: "a4_scan",
    name: "A4 Document",
    short: "21 × 29.7 cm",
    w: 1240,
    h: 1754,
    cmW: 21,
    cmH: 29.7,
    note: "Full-page scan / certificate",
    category: "doc",
  },
};

export const PRESET_LIST: SizePreset[] = Object.values(PRESETS);

export const PAPERS: Record<PaperId, PaperSpec> = {
  "4x6": { id: "4x6", name: '4 × 6" (4R)', short: "4R", wMm: 101.6, hMm: 152.4, hint: "Standard studio paper" },
  "6x4": { id: "6x4", name: '6 × 4" Landscape', short: "6×4", wMm: 152.4, hMm: 101.6, hint: "Tray-feed landscape" },
  "5x7": { id: "5x7", name: '5 × 7" Cabinet', short: "5×7", wMm: 127.0, hMm: 177.8, hint: "Portrait cabinet card" },
  a4: { id: "a4", name: "A4 Sheet", short: "A4", wMm: 210.0, hMm: 297.0, hint: "Bulk document sheet" },
  a5: { id: "a5", name: "A5 Sheet", short: "A5", wMm: 148.0, hMm: 210.0, hint: "Half A4 jobs" },
  "3x5": { id: "3x5", name: '3.5 × 5" (9×13)', short: "9×13", wMm: 89.0, hMm: 127.0, hint: "Compact photo paper" },
  custom: { id: "custom", name: "Custom Size", short: "Custom", wMm: 100.0, hMm: 150.0, hint: "Roll / thermal / custom mm" },
};

export const PAPER_LIST: PaperSpec[] = Object.values(PAPERS).filter((p) => p.id !== "custom");

export function resolvePaper(paperId: PaperId, customWMm = 100, customHMm = 150): PaperSpec {
  if (paperId === "custom") {
    const wMm = Math.max(25, Math.min(600, customWMm || 100));
    const hMm = Math.max(25, Math.min(900, customHMm || 150));
    return {
      id: "custom",
      name: `Custom (${wMm}×${hMm} mm)`,
      short: `${Math.round(wMm)}×${Math.round(hMm)}mm`,
      wMm,
      hMm,
      hint: "Custom dimensions",
    };
  }
  return PAPERS[paperId];
}

export const BACKDROPS = [
  { id: "transparent", hex: "transparent", label: "Transparent (No background)" },
  { id: "white", hex: "#ffffff", label: "Studio white" },
  { id: "india-blue", hex: "#c5daf0", label: "Passport blue" },
  { id: "royal", hex: "#1d4ed8", label: "Royal blue" },
  { id: "cream", hex: "#f4efe4", label: "Cream" },
  { id: "grey", hex: "#d6d3cd", label: "Light grey" },
  { id: "red", hex: "#b42318", label: "ID red" },
] as const;

/** One-click color correction presets */
export const COLOR_PRESETS = [
  { id: "brighten", label: "Brighten", adjustments: { brightness: 118, contrast: 108, saturation: 105, warmth: 4, smoothing: 0 } },
  { id: "high-contrast", label: "High Contrast", adjustments: { brightness: 105, contrast: 140, saturation: 100, warmth: 0, smoothing: 0 } },
  { id: "vintage", label: "Vintage", adjustments: { brightness: 102, contrast: 112, saturation: 72, warmth: 18, smoothing: 0 } },
  { id: "bw", label: "Black & White", adjustments: { brightness: 108, contrast: 120, saturation: 0, warmth: 0, smoothing: 0 } },
  { id: "warm", label: "Warm", adjustments: { brightness: 108, contrast: 105, saturation: 110, warmth: 22, smoothing: 0 } },
  { id: "cool", label: "Cool", adjustments: { brightness: 106, contrast: 108, saturation: 95, warmth: -18, smoothing: 0 } },
] as const;

/** Crop aspect ratio presets */
export const CROP_ASPECTS = [
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "3:2", label: "3:2", ratio: 3 / 2 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "passport", label: "3.5×4.5", ratio: 3.5 / 4.5 },
] as const;

/** Export DPI options */
export const EXPORT_DPI_OPTIONS = [150, 200, 300, 600] as const;
export type ExportDpi = (typeof EXPORT_DPI_OPTIONS)[number];

/** Minimum recommended DPI for print quality warning */
export const MIN_PRINT_DPI = 200;

export function mmToPx(mm: number, dpi = DPI): number {
  return (mm / 25.4) * dpi;
}

export function pxToMm(px: number, dpi = DPI): number {
  return (px / dpi) * 25.4;
}

export function pxToCm(px: number, dpi = DPI): number {
  return (px / dpi) * 2.54;
}

export function cmLabel(w: number, h: number): string {
  return `${pxToCm(w).toFixed(1)} × ${pxToCm(h).toFixed(1)} cm`;
}

export function pxToIn(px: number, dpi = DPI): number {
  return px / dpi;
}

export function cmToPx(cm: number, dpi = DPI): number {
  return (cm / 2.54) * dpi;
}

export function inToPx(inch: number, dpi = DPI): number {
  return inch * dpi;
}

/** Format a single px value according to unit mode */
export function formatPx(px: number, mode: string): string {
  const r = Math.round(px);
  switch (mode) {
    case "px":
      return `${r} px`;
    case "cm":
      return `${pxToCm(px).toFixed(2)} cm`;
    case "mm":
      return `${pxToMm(px).toFixed(1)} mm`;
    case "in":
      return `${pxToIn(px).toFixed(3)} in`;
    case "px_cm":
      return `${r} px · ${pxToCm(px).toFixed(2)} cm`;
    case "px_mm":
      return `${r} px · ${pxToMm(px).toFixed(1)} mm`;
    case "px_in":
      return `${r} px · ${pxToIn(px).toFixed(3)} in`;
    default:
      return `${r} px`;
  }
}

/** Format width × height according to unit mode */
export function formatSize(w: number, h: number, mode: string): string {
  const rw = Math.round(w);
  const rh = Math.round(h);
  switch (mode) {
    case "px":
      return `${rw} × ${rh} px`;
    case "cm":
      return `${pxToCm(w).toFixed(2)} × ${pxToCm(h).toFixed(2)} cm`;
    case "mm":
      return `${pxToMm(w).toFixed(1)} × ${pxToMm(h).toFixed(1)} mm`;
    case "in":
      return `${pxToIn(w).toFixed(3)} × ${pxToIn(h).toFixed(3)} in`;
    case "px_cm":
      return `${rw} × ${rh} px · ${pxToCm(w).toFixed(2)} × ${pxToCm(h).toFixed(2)} cm`;
    case "px_mm":
      return `${rw} × ${rh} px · ${pxToMm(w).toFixed(1)} × ${pxToMm(h).toFixed(1)} mm`;
    case "px_in":
      return `${rw} × ${rh} px · ${pxToIn(w).toFixed(3)} × ${pxToIn(h).toFixed(3)} in`;
    default:
      return `${rw} × ${rh} px`;
  }
}

export type InputUnit = "px" | "mm" | "cm" | "in";

export function toPx(value: number, unit: InputUnit, dpi = DPI): number {
  switch (unit) {
    case "px":
      return value;
    case "mm":
      return mmToPx(value, dpi);
    case "cm":
      return cmToPx(value, dpi);
    case "in":
      return inToPx(value, dpi);
    default:
      return value;
  }
}

export function fromPx(px: number, unit: InputUnit, dpi = DPI): number {
  switch (unit) {
    case "px":
      return px;
    case "mm":
      return pxToMm(px, dpi);
    case "cm":
      return pxToCm(px, dpi);
    case "in":
      return pxToIn(px, dpi);
    default:
      return px;
  }
}
