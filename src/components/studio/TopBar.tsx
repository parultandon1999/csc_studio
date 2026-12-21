import {
  Download,
  FileDown,
  FileText,
  Frame,
  Keyboard,
  Moon,
  PanelRight,
  Printer,
  Redo2,
  RotateCcw,
  Ruler,
  Scissors,
  Settings,
  Share2,
  Sun,
  Undo2,
  Upload,
  Droplet,
  Plus,
  RotateCw,
  Copy,
  Trash2,
  Grid2x2,
} from "lucide-react";
import { useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import type { FrameId } from "@/lib/studio/types";
import { cn } from "@/lib/utils";
import { SettingsPopover } from "./SettingsPopover";
import { ICAOComplianceCheck } from "./ICAOComplianceCheck";
import { PresetSelector } from "./PresetSelector";
import { PaperSizeSelector } from "./PaperSizeSelector";
import { PackingSelector } from "./PackingSelector";
import { TileSourceSelector } from "./TileSourceSelector";
import { AlignSelector } from "./AlignSelector";

const FRAMES: Array<{ id: FrameId; label: string; hint: string }> = [
  { id: "none", label: "Clean edge", hint: "No frame" },
  { id: "thin-black", label: "Cut line", hint: "1px black stroke" },
  { id: "double-line", label: "Formal", hint: "Double-line border" },
  { id: "studio-navy", label: "Studio navy", hint: "ID card frame" },
  { id: "warm-wood", label: "Walnut", hint: "Studio wood" },
  { id: "polaroid", label: "Polaroid", hint: "White footer" },
];

function ddMmYyyyToIso(val: string): string {
  const m = val.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

export function TopBar() {
  const inputRef = useRef<HTMLInputElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null!);
  const [framesOpen, setFramesOpen] = useState(false);
  const [cuttingOpen, setCuttingOpen] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);
  const [watermarkOpen, setWatermarkOpen] = useState(false);
  const [dpiOpen, setDpiOpen] = useState(false);
  const page = useStudio((s) => s.page);
  const theme = useStudio((s) => s.theme);
  const canUndo = useStudio((s) => s.canUndo);
  const canRedo = useStudio((s) => s.canRedo);
  const tileCount = useStudio((s) => s.tileCount);
  const utilization = useStudio((s) => s.utilization);
  const exportDpi = useStudio((s) => s.exportDpi);
  const showMeasurementRulers = useStudio((s) => s.showMeasurementRulers);
  const showPrintRulers = useStudio((s) => s.showPrintRulers);
  const settingsOpen = useStudio((s) => s.settingsOpen);
  const frame = useStudio((s) => s.frame);
  const cuttingBorder = useStudio((s) => s.cuttingBorder);
  const caption = useStudio((s) => s.caption);
  const watermark = useStudio((s) => s.watermark);
  
  const rulersActive = showMeasurementRulers || showPrintRulers;

  const toggleRulers = () => {
    const next = !rulersActive;
    useStudio.getState().patch({
      showRulers: next,
      showMeasurementRulers: next,
      showPrintRulers: next,
    });
  };

  return (
    <header className="pt-safe shrink-0 border-b border-border bg-card">
      <div className="flex h-12 items-center justify-between gap-2 px-2.5 md:h-13 md:gap-3 md:px-3.5">
        <div className="thin-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto md:gap-2.5">
          <img
            src="/__pwa/icon-180.png"
            alt="CSC Studio Pro"
            className={cn(
              "size-7 shrink-0 rounded-lg object-cover transition-all md:size-8",
              theme === "dark" ? "brightness-90" : "brightness-100"
            )}
          />
          <div className="flex shrink-0 rounded-lg border border-border/70 bg-muted/70 p-0.5">
            <button
              type="button"
              onClick={() => studio.setPage("editor")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-all md:px-3",
                page === "editor" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Studio
            </button>
            <button
              type="button"
              onClick={() => studio.setPage("print")}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all md:px-3",
                page === "print" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Print
              <span className="hidden xl:inline">sheet</span>
              <span className="rounded-full bg-success/15 px-1.5 font-mono text-2xs text-success">{tileCount}</span>
            </button>
          </div>

          {/* Paper Size Selector & print controls - tablet/desktop only (mobile uses bottom sheets) */}
          {page === "print" && (
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              <div className="mx-1.5 h-5 w-px bg-border" />
              <PaperSizeSelector />
              <PackingSelector />

              <div className="mx-1.5 h-5 w-px bg-border" />
              <Button size="icon-sm" variant="ghost" title="Add photo" onClick={() => studio.addTile()}>
                <Plus className="size-4" />
              </Button>
              <Button size="icon-sm" variant="ghost" title="Re-pack grid" onClick={() => studio.repackPrint()}>
                <Grid2x2 className="size-4" />
              </Button>
              <Button size="icon-sm" variant="ghost" title="Rotate 90°" onClick={() => studio.rotateTile()}>
                <RotateCw className="size-4" />
              </Button>
              <Button size="icon-sm" variant="ghost" title="Duplicate tile" onClick={() => studio.duplicateTile()}>
                <Copy className="size-4" />
              </Button>
              <Button size="icon-sm" variant="ghost" title="Remove selected" onClick={() => studio.deleteTile()}>
                <Trash2 className="size-4 text-destructive" />
              </Button>

              <TileSourceSelector />
              <AlignSelector />

              <div className="mx-1.5 hidden h-5 w-px bg-border 2xl:block" />
              <div className="hidden items-center gap-3 rounded-lg bg-muted/60 px-3 py-1.5 text-xs 2xl:flex">
                <span className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">Photos</span>
                  <span className="font-mono font-semibold text-primary">{tileCount}</span>
                </span>
                <div className="h-4 w-px bg-border" />
                <span className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">Paper</span>
                  <span className="font-mono font-semibold text-success">~{utilization}%</span>
                </span>
              </div>
            </div>
          )}

          {/* Standard Presets & ICAO - tablet/desktop only (mobile uses bottom sheets) */}
          {page === "editor" && (
            <div className="hidden shrink-0 items-center gap-2 md:flex">
              <div className="mx-1 h-5 w-px bg-border" />
              <PresetSelector />
              <div className="mx-1 h-5 w-px bg-border" />
              <ICAOComplianceCheck />
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
          {page === "editor" && (
            <>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void studio.importFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <Button size="sm" variant="ghost" className="hidden md:inline-flex" onClick={() => inputRef.current?.click()} title="Upload photos">
                <Upload className="size-3.5" />
              </Button>
              <div className="mx-0.5 hidden h-5 w-px bg-border md:block" />
            </>
          )}
          <Button size="icon-sm" variant="ghost" disabled={!canUndo} title="Undo (Ctrl+Z)" onClick={() => void studio.undoAction()}>
            <Undo2 className="size-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled={!canRedo} title="Redo (Ctrl+Y)" onClick={() => void studio.redoAction()}>
            <Redo2 className="size-4" />
          </Button>

          {/* Desktop/Tablet secondary actions */}
          <div className="hidden items-center gap-1 lg:flex">
            <Button
              size="icon-sm"
              variant="ghost"
              title="Reset workspace"
              onClick={() => useStudio.getState().patch({ resetOpen: true })}
            >
              <RotateCcw className="size-4 text-destructive" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              title="Shortcuts"
              onClick={() => useStudio.getState().patch({ shortcutsOpen: true })}
            >
              <Keyboard className="size-4" />
            </Button>
          </div>
          {page === "editor" && (
            <div className="hidden items-center gap-1 lg:flex">
              <Popover.Root open={framesOpen} onOpenChange={setFramesOpen}>
              <Popover.Trigger asChild>
                <Button 
                  size="icon-sm" 
                  variant="ghost" 
                  title="Frames"
                  className={cn(frame !== "none" && "bg-accent text-accent-foreground")}
                >
                  <Frame className="size-4" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="z-50 w-72 rounded-xl border border-border bg-card p-4 shadow-xl"
                >
                  <div className="space-y-3">
                    {/* Header */}
                    <div className="flex items-center gap-2 border-b border-border pb-3">
                      <Frame className="size-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">Studio Frames</h3>
                    </div>
                    
                    {/* Frame Options */}
                    <div className="grid grid-cols-2 gap-2">
                      {FRAMES.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            studio.setFrame(f.id);
                            setFramesOpen(false);
                          }}
                          className={cn(
                            "rounded-lg border p-3 text-left transition-all",
                            frame === f.id 
                              ? "border-primary bg-accent shadow-sm ring-2 ring-primary/20" 
                              : "border-border hover:border-primary/40 hover:bg-muted"
                          )}
                        >
                          <div className="text-xs font-medium text-foreground">{f.label}</div>
                          <div className="mt-0.5 text-2xs text-muted-foreground">{f.hint}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Cutting Stroke */}
            <Popover.Root open={cuttingOpen} onOpenChange={setCuttingOpen}>
              <Popover.Trigger asChild>
                <Button 
                  size="icon-sm" 
                  variant="ghost" 
                  title="Cutting stroke"
                  className={cn(cuttingBorder > 0 && "bg-accent text-accent-foreground")}
                >
                  <Scissors className="size-4" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="z-50 w-64 rounded-xl border border-border bg-card p-4 shadow-xl"
                >
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border pb-3">
                      <Scissors className="size-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">Cutting Stroke</h3>
                    </div>
                    
                    <p className="text-xs text-muted-foreground">
                      Add a border line to mark cutting edges
                    </p>
                    
                    <div className="flex gap-2">
                      {[0, 1, 2].map((px) => (
                        <button
                          key={px}
                          type="button"
                          onClick={() => {
                            studio.setCutting(px);
                            setCuttingOpen(false);
                          }}
                          className={cn(
                            "flex-1 rounded-lg border p-3 text-center transition-all",
                            cuttingBorder === px 
                              ? "border-primary bg-accent shadow-sm ring-2 ring-primary/20" 
                              : "border-border hover:border-primary/40 hover:bg-muted"
                          )}
                        >
                          <div className="text-sm font-semibold text-foreground">
                            {px === 0 ? "None" : `${px}px`}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Candidate Banner */}
            <Popover.Root open={bannerOpen} onOpenChange={setBannerOpen}>
              <Popover.Trigger asChild>
                <Button 
                  size="icon-sm" 
                  variant="ghost" 
                  title="Candidate banner"
                  className={cn(caption.enabled && "bg-accent text-accent-foreground")}
                >
                  <FileText className="size-4" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="z-50 w-80 rounded-xl border border-border bg-card p-4 shadow-xl"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <FileText className="size-4 text-primary" />
                        <h3 className="text-sm font-semibold text-foreground">Candidate Banner</h3>
                      </div>
                      <label className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Enable</span>
                        <input
                          type="checkbox"
                          checked={caption.enabled}
                          onChange={(e) => studio.setCaption({ enabled: e.target.checked })}
                          className="size-4 accent-primary"
                        />
                      </label>
                    </div>
                    
                    {caption.enabled && (
                      <div className="space-y-3">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground">Full Name</label>
                          <input
                            value={caption.name}
                            placeholder="CANDIDATE FULL NAME"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs uppercase"
                            onChange={(e) => studio.setCaption({ name: e.target.value })}
                          />
                        </div>
                        
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground">Date</label>
                          <input
                            type="date"
                            value={ddMmYyyyToIso(caption.date)}
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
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
                        </div>
                        
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground">Exam/Purpose</label>
                          <input
                            value={caption.exam}
                            placeholder="SSC CGL / POLICE BHARTI"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                            onChange={(e) => studio.setCaption({ exam: e.target.value })}
                          />
                        </div>
                      </div>
                    )}
                    
                    {!caption.enabled && (
                      <p className="text-xs text-muted-foreground">
                        Add candidate information banner at the bottom of the photo
                      </p>
                    )}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Export Watermark */}
            <Popover.Root open={watermarkOpen} onOpenChange={setWatermarkOpen}>
              <Popover.Trigger asChild>
                <Button 
                  size="icon-sm" 
                  variant="ghost" 
                  title="Export watermark"
                  className={cn(watermark.enabled && "bg-accent text-accent-foreground")}
                >
                  <Droplet className="size-4" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="z-50 w-80 rounded-xl border border-border bg-card p-4 shadow-xl"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <Droplet className="size-4 text-primary" />
                        <h3 className="text-sm font-semibold text-foreground">Export Watermark</h3>
                      </div>
                      <label className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Enable</span>
                        <input
                          type="checkbox"
                          checked={watermark.enabled}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            useStudio.getState().patch({
                              watermark: { ...watermark, enabled }
                            });
                          }}
                          className="size-4 accent-primary"
                        />
                      </label>
                    </div>
                    
                    {watermark.enabled && (
                      <div className="space-y-3">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground">Watermark Text</label>
                          <input
                            value={watermark.text}
                            placeholder="Your shop name"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                            onChange={(e) => {
                              useStudio.getState().patch({
                                watermark: { ...watermark, text: e.target.value }
                              });
                            }}
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground">Position</label>
                          <select
                            value={watermark.position}
                            onChange={(e) => {
                              useStudio.getState().patch({
                                watermark: { ...watermark, position: e.target.value as typeof watermark.position }
                              });
                            }}
                            className="studio-select w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                          >
                            <option value="br">Bottom Right</option>
                            <option value="bl">Bottom Left</option>
                            <option value="tr">Top Right</option>
                            <option value="tl">Top Left</option>
                            <option value="center">Center</option>
                          </select>
                        </div>

                        <div>
                          <div className="mb-1.5 flex justify-between text-xs">
                            <span className="font-medium text-foreground">Opacity</span>
                            <span className="font-mono font-semibold text-primary">{Math.round(watermark.opacity * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={100}
                            value={watermark.opacity * 100}
                            className="studio-range w-full"
                            onChange={(e) => {
                              useStudio.getState().patch({
                                watermark: { ...watermark, opacity: Number(e.target.value) / 100 }
                              });
                            }}
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 flex justify-between text-xs">
                            <span className="font-medium text-foreground">Size</span>
                            <span className="font-mono font-semibold text-primary">{watermark.size}px</span>
                          </div>
                          <input
                            type="range"
                            min={8}
                            max={32}
                            value={watermark.size}
                            className="studio-range w-full"
                            onChange={(e) => {
                              useStudio.getState().patch({
                                watermark: { ...watermark, size: Number(e.target.value) }
                              });
                            }}
                          />
                        </div>
                      </div>
                    )}
                    
                    {!watermark.enabled && (
                      <p className="text-xs text-muted-foreground">
                        Add shop branding to exported images (HD & print downloads)
                      </p>
                    )}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
        )}
        <div className="hidden items-center gap-1 md:flex">
          <Button size="icon-sm" variant="ghost" title="Theme" onClick={() => studio.toggleTheme()}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="Toggle Rulers"
            onClick={toggleRulers}
            className={cn(rulersActive && "bg-accent text-accent-foreground")}
          >
            <Ruler className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="Settings"
            ref={settingsButtonRef}
            onClick={() => useStudio.getState().patch({ settingsOpen: !settingsOpen })}
            className={cn(settingsOpen && "bg-accent text-accent-foreground")}
          >
            <Settings className="size-4" />
          </Button>
        </div>

        {/* Always-accessible HD Export on mobile AND desktop/tablet */}
        {page === "editor" && (
          <>
            <Button
              size="sm"
              className="h-8 gap-1 px-2.5 md:hidden"
              onClick={() => studio.exportHd()}
              title={`Export HD ${exportDpi} DPI PNG`}
            >
              <Download className="size-3.5" />
              Export
            </Button>
            <div className="hidden items-center gap-1.5 md:flex">
              <Popover.Root open={dpiOpen} onOpenChange={setDpiOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    title="Export DPI"
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 font-mono text-2xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    {exportDpi} DPI
                    <svg className="size-3 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    side="bottom"
                    align="end"
                    sideOffset={6}
                    className="z-50 w-36 rounded-xl border border-border bg-card p-1.5 shadow-[var(--shadow-floating)]"
                  >
                    {([150, 200, 300, 600] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          useStudio.getState().patch({ exportDpi: d });
                          setDpiOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-xs transition-colors",
                          exportDpi === d
                            ? "bg-accent font-semibold text-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <span>{d} DPI</span>
                        {d === 300 && (
                          <span className="font-sans text-[10px] font-medium text-muted-foreground">Std</span>
                        )}
                      </button>
                    ))}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <Popover.Root>
                <Popover.Trigger asChild>
                  <Button size="icon-sm" variant="default" title="Export PNG / PDF / Share">
                    <Download className="size-3.5" />
                  </Button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    side="bottom"
                    align="end"
                    sideOffset={8}
                    className="z-50 w-60 rounded-xl border border-border bg-card p-2 shadow-xl"
                  >
                    <button
                      type="button"
                      onClick={() => studio.exportHd()}
                      className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-xs hover:bg-muted"
                    >
                      <Download className="size-4 text-primary" />
                      <div>
                        <div className="font-semibold">Save PNG ({exportDpi} DPI)</div>
                        <div className="text-2xs text-muted-foreground">High quality image</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void studio.exportHdPdf()}
                      className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-xs hover:bg-muted"
                    >
                      <FileDown className="size-4 text-primary" />
                      <div>
                        <div className="font-semibold">Save PDF (Exact mm)</div>
                        <div className="text-2xs text-muted-foreground">True physical print size</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void studio.shareHd()}
                      className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-xs hover:bg-muted"
                    >
                      <Share2 className="size-4 text-primary" />
                      <div>
                        <div className="font-semibold">Share Photo</div>
                        <div className="text-2xs text-muted-foreground">WhatsApp, print, or files</div>
                      </div>
                    </button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            </div>
          </>
        )}

        {/* Tablet slide-over drawer toggle (strictly matches hidden lg:flex docked panels) */}
        <Button
          size="icon-sm"
          variant="ghost"
          className="hidden md:inline-flex lg:hidden"
          title="Panels"
          onClick={() =>
            useStudio.getState().patch({
              mobilePanel: useStudio.getState().mobilePanel === "side" ? "none" : "side",
            })
          }
        >
          <PanelRight className="size-4" />
        </Button>

        {page === "print" && (
          <Button size="sm" variant="success" className="h-8 gap-1 px-2.5" onClick={() => studio.printSheet()} title="Print preview">
            <Printer className="size-3.5" />
            <span className="hidden sm:inline">Print</span>
          </Button>
        )}
      </div>
      </div>

      {settingsOpen && (
        <SettingsPopover
          anchorRef={settingsButtonRef}
          onClose={() => useStudio.getState().patch({ settingsOpen: false })}
        />
      )}
    </header>
  );
}
