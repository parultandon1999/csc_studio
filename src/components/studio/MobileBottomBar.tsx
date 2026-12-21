import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Drawer } from "vaul";
import {
  Camera,
  Circle,
  Copy,
  Crop,
  Download,
  Droplet,
  Eye,
  FileBox,
  FileDown,
  FileText,
  FolderOpen,
  Frame,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Maximize2,
  Moon,
  MoreHorizontal,
  MousePointer2,
  Paintbrush,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  SquareDashed,
  Sun,
  Trash2,
  Upload,
  WandSparkles,
  Wrench,
} from "lucide-react";
import { studio } from "@/lib/studio/engine";
import { PAPER_LIST, PRESET_LIST } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";
import type { FrameId, PrintPackMode, ToolId } from "@/lib/studio/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { RightPanel } from "./RightPanel";
import { PrintSidebar } from "./PrintWorkspace";
import { ICAOComplianceCheck } from "./ICAOComplianceCheck";
import { LivePreviewPip } from "./LivePreviewPip";
import { ProjectsModal } from "./ProjectsModal";

type MobileSheet =
  | null
  | "photos"
  | "tools"
  | "adjust"
  | "layers"
  | "more"
  | "paper"
  | "pack"
  | "print-actions"
  | "print-sheet"
  | "print-export";

const TOOLS: Array<{ id: ToolId; label: string; icon: typeof Crop }> = [
  { id: "select", label: "Select", icon: MousePointer2 },
  { id: "crop", label: "Crop", icon: Crop },
  { id: "marquee-rect", label: "Marquee", icon: SquareDashed },
  { id: "marquee-ellipse", label: "Ellipse", icon: Circle },
  { id: "brush", label: "Retouch", icon: Paintbrush },
  { id: "bg", label: "Backdrop", icon: WandSparkles },
  { id: "canvas", label: "Canvas", icon: Maximize2 },
];

const FRAMES: Array<{ id: FrameId; label: string }> = [
  { id: "none", label: "None" },
  { id: "thin-black", label: "Cut line" },
  { id: "double-line", label: "Formal" },
  { id: "studio-navy", label: "Navy" },
  { id: "warm-wood", label: "Walnut" },
  { id: "polaroid", label: "Polaroid" },
];

const PACK_MODES: Array<{ id: PrintPackMode; label: string }> = [
  { id: "copies", label: "Copies" },
  { id: "each-layer", label: "Each photo" },
  { id: "mixed", label: "Mixed" },
];

const COPY_PRESETS = [2, 4, 6, 8, 10, 12, 16, 20, 24, 30];

export function MobileBottomBar() {
  const [sheet, setSheet] = useState<MobileSheet>(null);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const rearCamRef = useRef<HTMLInputElement>(null);
  const frontCamRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const page = useStudio((s) => s.page);
  const tool = useStudio((s) => s.tool);
  const showGuide = useStudio((s) => s.showGuide);
  const showGrid = useStudio((s) => s.showGrid);
  const showMeasurementRulers = useStudio((s) => s.showMeasurementRulers);
  const showPrintRulers = useStudio((s) => s.showPrintRulers);
  const theme = useStudio((s) => s.theme);
  const layers = useStudio((s) => s.layers);
  const presetId = useStudio((s) => s.presetId);
  const frame = useStudio((s) => s.frame);
  const cuttingBorder = useStudio((s) => s.cuttingBorder);
  const caption = useStudio((s) => s.caption);
  const watermark = useStudio((s) => s.watermark);
  const exportDpi = useStudio((s) => s.exportDpi);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);
  const [paperWInput, setPaperWInput] = useState(String(customPaperWMm));
  const [paperHInput, setPaperHInput] = useState(String(customPaperHMm));
  const packMode = useStudio((s) => s.packMode);
  const copies = useStudio((s) => s.copies);
  const tileCount = useStudio((s) => s.tileCount);
  const utilization = useStudio((s) => s.utilization);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const selectedId = useStudio((s) => s.selectedId);
  const cutGuides = useStudio((s) => s.cutGuides);
  const cornerMarks = useStudio((s) => s.cornerMarks);
  const trimmerLines = useStudio((s) => s.trimmerLines);

  const selectedLayer = layers.find((l) => l.id === selectedId);
  const hasEdits = Boolean(
    selectedLayer &&
      (selectedLayer.adjustments.brightness !== 100 ||
        selectedLayer.adjustments.contrast !== 100 ||
        selectedLayer.adjustments.saturation !== 100 ||
        selectedLayer.adjustments.warmth !== 0 ||
        selectedLayer.adjustments.smoothing > 0),
  );
  const hasMoreActive =
    frame !== "none" || cuttingBorder > 0 || caption.enabled || watermark.enabled;
  const hasGuidesActive = cutGuides || cornerMarks || trimmerLines;
  const canReset = layers.length > 0 || tileCount > 0;
  const showLivePreview =
    sheet === "tools" ||
    sheet === "adjust" ||
    sheet === "layers" ||
    sheet === "more" ||
    sheet === "paper" ||
    sheet === "pack" ||
    sheet === "print-actions" ||
    sheet === "print-sheet";
  const previewMode: "editor" | "print" = page === "print" ? "print" : "editor";
  const sheetReserveRatio = showLivePreview ? 0.56 : 0.8;

  const openPanel = (target: MobileSheet) => {
    if (target === "adjust") useStudio.getState().patch({ sidebar: "adjust" });
    if (target === "layers") useStudio.getState().patch({ sidebar: "layers" });
    setSheet((prev) => (prev === target ? null : target));
  };

  const sheetTitle = (() => {
    switch (sheet) {
      case "photos":
        return "Add Photo";
      case "tools":
        return "Tools & Guides";
      case "adjust":
        return "Adjustments";
      case "layers":
        return `Layers (${layers.length})`;
      case "more":
        return "Studio Options";
      case "paper":
        return "Paper Size";
      case "pack":
        return "Packing Mode";
      case "print-actions":
        return "Tile Actions";
      case "print-sheet":
        return "Sheet Settings & Bill";
      case "print-export":
        return "Export & Print";
      default:
        return "";
    }
  })();

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void studio.importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={rearCamRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void studio.importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={frontCamRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void studio.importFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <nav
        aria-label="Mobile navigation"
        className="pb-safe shrink-0 border-t border-border bg-card/95 backdrop-blur-md md:hidden"
      >
        {page === "editor" ? (
          <div className="grid grid-cols-5">
            <TabButton
              icon={Upload}
              label="Photos"
              active={sheet === "photos"}
              onClick={() => openPanel("photos")}
            />
            <TabButton
              icon={Wrench}
              label="Tools"
              dot={tool !== "select"}
              active={sheet === "tools"}
              onClick={() => openPanel("tools")}
            />
            <TabButton
              icon={SlidersHorizontal}
              label="Adjust"
              dot={hasEdits}
              active={sheet === "adjust"}
              onClick={() => openPanel("adjust")}
            />
            <TabButton
              icon={Layers}
              label="Layers"
              badge={layers.length || undefined}
              active={sheet === "layers"}
              onClick={() => openPanel("layers")}
            />
            <TabButton
              icon={MoreHorizontal}
              label="More"
              dot={hasMoreActive}
              active={sheet === "more"}
              onClick={() => openPanel("more")}
            />
          </div>
        ) : (
          <div className="grid grid-cols-5">
            <TabButton
              icon={FileBox}
              label="Paper"
              active={sheet === "paper"}
              onClick={() => openPanel("paper")}
            />
            <TabButton
              icon={Grid3x3}
              label="Pack"
              badge={tileCount || undefined}
              active={sheet === "pack"}
              onClick={() => openPanel("pack")}
            />
            <TabButton
              icon={Wrench}
              label="Tiles"
              active={sheet === "print-actions"}
              onClick={() => openPanel("print-actions")}
            />
            <TabButton
              icon={SlidersHorizontal}
              label="Sheet"
              dot={hasGuidesActive}
              active={sheet === "print-sheet"}
              onClick={() => openPanel("print-sheet")}
            />
            <TabButton
              icon={Download}
              label="Export"
              active={sheet === "print-export"}
              onClick={() => openPanel("print-export")}
            />
          </div>
        )}
      </nav>

      <Drawer.Root
        open={sheet !== null}
        modal={false}
        onOpenChange={(open) => !open && setSheet(null)}
      >
        <Drawer.Portal>
          {sheet !== null && (
            <div
              onClick={() => setSheet(null)}
              className={cn(
                "fixed inset-0 z-40 transition-colors md:hidden",
                showLivePreview ? "bg-foreground/30" : "bg-foreground/45 backdrop-blur-[2px]",
              )}
            />
          )}
          {showLivePreview && (
            <LivePreviewPip
              mode={previewMode}
              sheetReserveRatio={sheetReserveRatio}
            />
          )}
          <Drawer.Content
            onPointerDownOutside={(e) => {
              if ((e.target as HTMLElement | null)?.closest("[data-live-preview-pip]")) {
                e.preventDefault();
              }
            }}
            onInteractOutside={(e) => {
              if ((e.target as HTMLElement | null)?.closest("[data-live-preview-pip]")) {
                e.preventDefault();
              }
            }}
            onFocusOutside={(e) => {
              if ((e.target as HTMLElement | null)?.closest("[data-live-preview-pip]")) {
                e.preventDefault();
              }
            }}
            className={cn(
              "pb-safe fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl border-t border-border bg-card shadow-2xl focus:outline-none md:hidden",
              showLivePreview ? "max-h-[56dvh]" : "max-h-[80dvh]",
            )}
          >
            <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <Drawer.Title className="text-sm font-semibold">{sheetTitle}</Drawer.Title>
              <Drawer.Description className="sr-only">{sheetTitle}</Drawer.Description>
              <button
                type="button"
                onClick={() => setSheet(null)}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted"
              >
                Done
              </button>
            </div>

            <div className="thin-scroll flex-1 overflow-y-auto overscroll-contain">
              {sheet === "photos" && (
                <div className="space-y-2 p-4">
                  <button
                    type="button"
                    onClick={() => {
                      setSheet(null);
                      fileRef.current?.click();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-left transition-colors active:bg-muted"
                  >
                    <ImageIcon className="size-5 text-primary" />
                    <div>
                      <div className="text-sm font-semibold">Choose from Gallery</div>
                      <div className="text-2xs text-muted-foreground">Select one or more photos</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSheet(null);
                      rearCamRef.current?.click();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-left transition-colors active:bg-muted"
                  >
                    <Camera className="size-5 text-primary" />
                    <div>
                      <div className="text-sm font-semibold">Take Photo (Rear Camera)</div>
                      <div className="text-2xs text-muted-foreground">Capture customer photo or document</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSheet(null);
                      frontCamRef.current?.click();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-left transition-colors active:bg-muted"
                  >
                    <Camera className="size-5 text-primary" />
                    <div>
                      <div className="text-sm font-semibold">Selfie Camera (Front)</div>
                      <div className="text-2xs text-muted-foreground">Quick front-facing passport shot</div>
                    </div>
                  </button>
                </div>
              )}

              {sheet === "tools" && (
                <div className="space-y-4 p-4">
                  <Button
                    className="h-11 w-full gap-2 text-sm"
                    disabled={layers.length === 0}
                    onClick={() => {
                      setSheet(null);
                      void studio.magicAutoProcess();
                    }}
                  >
                    <Sparkles className="size-4" />
                    Magic Auto-Optimize ({layers.length > 0 ? `${layers.length} image${layers.length > 1 ? "s" : ""}` : "No image"})
                  </Button>
                  <div className="grid grid-cols-4 gap-2">
                    {TOOLS.map((t) => {
                      const Icon = t.icon;
                      const active = tool === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            studio.setTool(t.id);
                            setSheet(null);
                          }}
                          className={cn(
                            "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border text-2xs font-medium transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-muted/40 text-foreground hover:bg-muted",
                          )}
                        >
                          <Icon className="size-4.5" />
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-border pt-3">
                    <button
                      type="button"
                      onClick={() => studio.toggleGuide()}
                      className={cn(
                        "flex h-11 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium",
                        showGuide ? "border-primary bg-accent text-accent-foreground" : "border-border",
                      )}
                    >
                      <Eye className="size-3.5" /> Guide
                    </button>
                    <button
                      type="button"
                      onClick={() => studio.toggleGrid()}
                      className={cn(
                        "flex h-11 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium",
                        showGrid ? "border-primary bg-accent text-accent-foreground" : "border-border",
                      )}
                    >
                      <Grid3x3 className="size-3.5" /> Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        useStudio.getState().patch({
                          showMeasurementRulers: !showMeasurementRulers,
                        });
                      }}
                      className={cn(
                        "flex h-11 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium",
                        showMeasurementRulers
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border",
                      )}
                    >
                      <Ruler className="size-3.5" /> Rulers
                    </button>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-3">
                    <span className="text-xs font-medium text-muted-foreground">ICAO Check & AI Scan</span>
                    <ICAOComplianceCheck />
                  </div>
                </div>
              )}

              {(sheet === "adjust" || sheet === "layers") && (
                <div className="min-h-72">
                  <RightPanel />
                </div>
              )}

              {sheet === "more" && (
                <div className="space-y-4 p-4">
                  {/* Presets */}
                  <section>
                    <div className="mb-2 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      Photo Preset
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {PRESET_LIST.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => studio.setPreset(p.id)}
                          className={cn(
                            "rounded-lg border p-2.5 text-left",
                            presetId === p.id ? "border-primary bg-accent" : "border-border",
                          )}
                        >
                          <div className="text-xs font-semibold">{p.name}</div>
                          <div className="text-2xs text-muted-foreground">{p.short}</div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Export DPI */}
                  <section className="space-y-2 border-t border-border pt-3">
                    <div className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      HD Export & Share
                    </div>
                    <div className="flex gap-2">
                      <select
                        value={exportDpi}
                        onChange={(e) =>
                          useStudio.getState().patch({
                            exportDpi: Number(e.target.value) as 150 | 200 | 300 | 600,
                          })
                        }
                        className="studio-select h-10 flex-1 rounded-lg border border-input bg-background px-3 text-xs font-medium"
                      >
                        <option value={150}>150 DPI</option>
                        <option value={200}>200 DPI</option>
                        <option value={300}>300 DPI</option>
                        <option value={600}>600 DPI</option>
                      </select>
                      <Button
                        size="sm"
                        className="h-10 px-4"
                        onClick={() => {
                          studio.exportHd();
                          setSheet(null);
                        }}
                      >
                        <Download className="size-4" /> PNG
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        className="h-9 gap-2"
                        onClick={() => {
                          void studio.exportHdJpeg();
                          setSheet(null);
                        }}
                      >
                        <Download className="size-4" /> JPEG
                      </Button>
                      <Button
                        variant="outline"
                        className="h-9 gap-2"
                        onClick={() => {
                          void studio.copyHdToClipboard();
                          setSheet(null);
                        }}
                      >
                        <Copy className="size-4" /> Copy
                      </Button>
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        Portal JPEG Cap
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[20, 50, 100, 200].map((kb) => (
                          <button
                            key={kb}
                            type="button"
                            onClick={() => {
                              void studio.exportHdJpeg(kb);
                              setSheet(null);
                            }}
                            className="h-8 rounded-lg border border-border bg-muted/40 font-mono text-[11px] font-semibold active:bg-accent"
                          >
                            &lt;{kb}KB
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        className="h-10 gap-2"
                        onClick={() => {
                          void studio.exportHdPdf();
                          setSheet(null);
                        }}
                      >
                        <FileDown className="size-4" /> Exact PDF
                      </Button>
                      <Button
                        variant="outline"
                        className="h-10 gap-2"
                        onClick={() => {
                          void studio.shareHd();
                          setSheet(null);
                        }}
                      >
                        <Share2 className="size-4" /> Share
                      </Button>
                    </div>
                  </section>

                  {/* Frames */}
                  <section className="border-t border-border pt-3">
                    <div className="mb-2 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      <Frame className="size-3.5" /> Frame
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {FRAMES.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => studio.setFrame(f.id)}
                          className={cn(
                            "rounded-lg border py-2 text-xs font-medium",
                            frame === f.id ? "border-primary bg-accent" : "border-border",
                          )}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Cutting stroke */}
                  <section className="border-t border-border pt-3">
                    <div className="mb-2 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      <Scissors className="size-3.5" /> Cutting Stroke
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[0, 1, 2].map((px) => (
                        <button
                          key={px}
                          type="button"
                          onClick={() => studio.setCutting(px)}
                          className={cn(
                            "rounded-lg border py-2 text-xs font-medium",
                            cuttingBorder === px ? "border-primary bg-accent" : "border-border",
                          )}
                        >
                          {px === 0 ? "None" : `${px}px`}
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Banner & Watermark toggles */}
                  <section className="space-y-2 border-t border-border pt-3">
                    <label className="flex items-center justify-between rounded-lg border border-border p-3 text-xs font-medium">
                      <span className="flex items-center gap-2">
                        <FileText className="size-4 text-primary" /> Candidate Banner
                      </span>
                      <input
                        type="checkbox"
                        checked={caption.enabled}
                        onChange={(e) => studio.setCaption({ enabled: e.target.checked })}
                        className="size-4 accent-primary"
                      />
                    </label>
                    {caption.enabled && (
                      <div className="space-y-2 rounded-lg bg-muted/40 p-2.5">
                        <input
                          value={caption.name}
                          placeholder="CANDIDATE FULL NAME"
                          className="w-full rounded-md border border-input bg-background px-2.5 py-2 font-mono text-xs uppercase"
                          onChange={(e) => studio.setCaption({ name: e.target.value })}
                        />
                        <input
                          type="date"
                          value={(() => {
                            const m = caption.date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
                            return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
                          })()}
                          className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                          onChange={(e) => {
                            const v = e.target.value;
                            if (!v) {
                              studio.setCaption({ date: "" });
                              return;
                            }
                            const [y, m, d] = v.split("-");
                            studio.setCaption({ date: `${d}/${m}/${y}` });
                          }}
                        />
                        <input
                          value={caption.exam}
                          placeholder="Exam / Purpose"
                          className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                          onChange={(e) => studio.setCaption({ exam: e.target.value })}
                        />
                      </div>
                    )}
                    <label className="flex items-center justify-between rounded-lg border border-border p-3 text-xs font-medium">
                      <span className="flex items-center gap-2">
                        <Droplet className="size-4 text-primary" /> Export Watermark
                      </span>
                      <input
                        type="checkbox"
                        checked={watermark.enabled}
                        onChange={(e) =>
                          useStudio.getState().patch({
                            watermark: { ...watermark, enabled: e.target.checked },
                          })
                        }
                        className="size-4 accent-primary"
                      />
                    </label>
                    {watermark.enabled && (
                      <div className="space-y-2 rounded-lg bg-muted/40 p-2.5 text-xs">
                        <input
                          value={watermark.text}
                          placeholder="Shop watermark text"
                          className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                          onChange={(e) =>
                            useStudio.getState().patch({
                              watermark: { ...watermark, text: e.target.value },
                            })
                          }
                        />
                        <div className="flex items-center gap-2">
                          <select
                            value={watermark.position}
                            onChange={(e) =>
                              useStudio.getState().patch({
                                watermark: {
                                  ...watermark,
                                  position: e.target.value as typeof watermark.position,
                                },
                              })
                            }
                            className="studio-select h-9 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="br">Bottom Right</option>
                            <option value="bl">Bottom Left</option>
                            <option value="tr">Top Right</option>
                            <option value="tl">Top Left</option>
                            <option value="center">Center</option>
                          </select>
                          <span className="w-10 text-right font-mono text-2xs text-primary">
                            {Math.round(watermark.opacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={100}
                          value={Math.round(watermark.opacity * 100)}
                          className="studio-range w-full"
                          onChange={(e) =>
                            useStudio.getState().patch({
                              watermark: { ...watermark, opacity: Number(e.target.value) / 100 },
                            })
                          }
                        />
                      </div>
                    )}
                  </section>

                  {/* Quick utilities */}
                  <section className="grid grid-cols-2 gap-2 border-t border-border pt-3">
                    <Button
                      variant="outline"
                      className="h-10 justify-start gap-2"
                      onClick={() => {
                        setSheet(null);
                        setProjectsOpen(true);
                      }}
                    >
                      <FolderOpen className="size-4" /> Saved jobs
                    </Button>
                    <Button variant="outline" className="h-10 justify-start gap-2" onClick={() => studio.toggleTheme()}>
                      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
                      {theme === "dark" ? "Light theme" : "Dark theme"}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 justify-start gap-2"
                      onClick={() => {
                        setSheet(null);
                        void navigate({ to: "/settings" });
                      }}
                    >
                      <Settings className="size-4" /> Full settings
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 justify-start gap-2"
                      onClick={() => {
                        setSheet(null);
                        useStudio.getState().patch({ shortcutsOpen: true });
                      }}
                    >
                      <Keyboard className="size-4" /> Shortcuts
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!canReset}
                      title={canReset ? "Reset workspace" : "No image imported to reset"}
                      className={cn("h-10 justify-start gap-2", canReset ? "text-destructive" : "text-muted-foreground")}
                      onClick={() => {
                        setSheet(null);
                        useStudio.getState().patch({ resetOpen: true });
                      }}
                    >
                      <RotateCcw className="size-4" /> Reset
                    </Button>
                  </section>
                </div>
              )}

              {sheet === "paper" && (
                <div className="space-y-4 p-4">
                  <div className="grid grid-cols-2 gap-2">
                    {PAPER_LIST.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          studio.setPaper(p.id);
                          setSheet(null);
                        }}
                        className={cn(
                          "rounded-xl border p-3 text-left",
                          paperId === p.id ? "border-foreground bg-accent" : "border-border",
                        )}
                      >
                        <div className="text-xs font-semibold">{p.name}</div>
                        <div className="mt-0.5 text-2xs text-muted-foreground">{p.hint}</div>
                      </button>
                    ))}
                  </div>
                  <div className="space-y-2 border-t border-border pt-3">
                    <div className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      Custom Paper (mm)
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min={25}
                        max={600}
                        value={paperWInput}
                        onChange={(e) => setPaperWInput(e.target.value)}
                        aria-label="Paper width mm"
                        className="h-10 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs"
                      />
                      <span className="text-xs text-muted-foreground">×</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={25}
                        max={900}
                        value={paperHInput}
                        onChange={(e) => setPaperHInput(e.target.value)}
                        aria-label="Paper height mm"
                        className="h-10 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs"
                      />
                      <Button
                        size="sm"
                        className="h-10 px-4"
                        onClick={() => {
                          const nw = parseFloat(paperWInput);
                          const nh = parseFloat(paperHInput);
                          if (Number.isFinite(nw) && Number.isFinite(nh) && nw > 0 && nh > 0) {
                            studio.setCustomPaper(nw, nh);
                            setSheet(null);
                          }
                        }}
                      >
                        Apply
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {sheet === "pack" && (
                <div className="space-y-4 p-4">
                  <div className="grid grid-cols-3 gap-2">
                    {PACK_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => studio.setPackMode(m.id)}
                        className={cn(
                          "rounded-xl border py-2.5 text-xs font-semibold",
                          packMode === m.id ? "border-primary bg-accent" : "border-border",
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {packMode === "copies" && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-5 gap-2">
                        {COPY_PRESETS.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => studio.setCopies(n)}
                            className={cn(
                              "h-10 rounded-lg border text-xs font-semibold",
                              copies === n
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-muted/40",
                            )}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <Button variant="secondary" className="w-full" onClick={() => studio.maxYield()}>
                        Auto max-yield
                      </Button>
                    </div>
                  )}
                  <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">Paper used</span>
                    <span className="font-mono font-semibold text-success">~{utilization}%</span>
                  </div>
                </div>
              )}

              {sheet === "print-actions" && (
                <div className="space-y-3 p-4">
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" className="h-11 gap-2" onClick={() => studio.addTile()}>
                      <Plus className="size-4" /> Add photo
                    </Button>
                    <Button variant="outline" className="h-11 gap-2" onClick={() => studio.repackPrint()}>
                      <Grid2x2 className="size-4" /> Re-pack grid
                    </Button>
                    <Button variant="outline" className="h-11 gap-2" onClick={() => studio.rotateTile()}>
                      <RotateCw className="size-4" /> Rotate 90°
                    </Button>
                    <Button variant="outline" className="h-11 gap-2" onClick={() => studio.duplicateTile()}>
                      <Copy className="size-4" /> Duplicate
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      className="h-10"
                      onClick={() => {
                        useStudio.getState().patch({
                          showPrintRulers: !showPrintRulers,
                        });
                      }}
                    >
                      <Ruler className="size-4" />{" "}
                      {showPrintRulers ? "Hide rulers" : "Show rulers"}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 text-destructive"
                      disabled={selectedTileIds.length === 0}
                      onClick={() => studio.deleteTile()}
                    >
                      <Trash2 className="size-4" /> Remove
                    </Button>
                  </div>
                </div>
              )}

              {sheet === "print-sheet" && <PrintSidebar />}

              {sheet === "print-export" && (
                <div className="space-y-2 p-4">
                  <Button
                    variant="success"
                    className="h-12 w-full gap-2 text-sm"
                    onClick={() => {
                      setSheet(null);
                      studio.printSheet();
                    }}
                  >
                    <Printer className="size-4" /> Print Sheet
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 w-full gap-2"
                    onClick={() => {
                      void studio.exportPrintPdf();
                      setSheet(null);
                    }}
                  >
                    <FileDown className="size-4" /> Download PDF (Exact Size)
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 w-full gap-2"
                    onClick={() => {
                      void studio.sharePrint();
                      setSheet(null);
                    }}
                  >
                    <Share2 className="size-4" /> Share Sheet (WhatsApp / Print)
                  </Button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      className="h-10 gap-2"
                      onClick={() => {
                        studio.exportPrint("png");
                        setSheet(null);
                      }}
                    >
                      <Download className="size-4" /> PNG
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 gap-2"
                      onClick={() => {
                        studio.exportPrint("jpeg");
                        setSheet(null);
                      }}
                    >
                      <Download className="size-4" /> JPEG
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <ProjectsModal open={projectsOpen} onClose={() => setProjectsOpen(false)} />
    </>
  );
}

function TabButton({
  icon: Icon,
  label,
  badge,
  dot,
  active,
  onClick,
}: {
  icon: typeof Crop;
  label: string;
  badge?: number;
  dot?: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-2xs font-medium transition-colors active:bg-muted",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <div className="relative">
        <Icon className="size-5" />
        {badge !== undefined && badge > 0 && (
          <span className="absolute -top-1.5 -right-2.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
            {badge}
          </span>
        )}
        {dot && !(badge !== undefined && badge > 0) && (
          <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-ring ring-2 ring-card" />
        )}
      </div>
      <span>{label}</span>
    </button>
  );
}
