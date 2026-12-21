import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Grid3x3, Circle, Download, FileDown, Share2, Sparkles, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { resolvePaper, mmToPx } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";
import { StageRulers } from "./Ruler";
import * as Popover from "@radix-ui/react-popover";

export function PrintWorkspace() {
  const stageRef = useRef<HTMLElement>(null);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);
  const showPrintRulers = useStudio((s) => s.showPrintRulers);
  const tiles = useStudio((s) => s.tiles);
  const mobilePanel = useStudio((s) => s.mobilePanel);
  const utilization = useStudio((s) => s.utilization);
  const bill = useStudio((s) => s.bill);
  const printZoom = useStudio((s) => s.printZoom);
  const paper = resolvePaper(paperId, customPaperWMm, customPaperHMm);
  const paperW = Math.round(mmToPx(paper.wMm));
  const paperH = Math.round(mmToPx(paper.hMm));

  // Memoize zoom display to reduce re-render cost
  const zoomDisplay = Math.round(printZoom * 100);
  const hasTiles = tiles.length > 0;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let prevW = 0;
    let prevH = 0;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w < 10 || h < 10) return;
      if (w === prevW && h === prevH) return;
      studio.handleStageResize("print", prevW, prevH, w, h);
      prevW = w;
      prevH = h;
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
      {/* Desktop docked PrintSidebar */}
      <div className="hidden lg:flex lg:shrink-0">
        <PrintSidebar />
      </div>

      {/* Tablet slide-over PrintSidebar drawer */}
      {mobilePanel === "side" && (
        <div className="hidden md:block lg:hidden">
          <div
            className="fixed inset-0 z-30 bg-foreground/30 backdrop-blur-[1px]"
            onClick={() => useStudio.getState().patch({ mobilePanel: "none" })}
          />
          <div className="fixed inset-y-0 left-0 z-40 flex w-80 max-w-[85vw] flex-col border-r border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <span className="text-xs font-semibold">Sheet Settings</span>
              <button
                type="button"
                onClick={() => useStudio.getState().patch({ mobilePanel: "none" })}
                className="rounded-md px-2 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted"
              >
                Close
              </button>
            </div>
            <div className="thin-scroll flex-1 overflow-y-auto">
              <PrintSidebar />
            </div>
          </div>
        </div>
      )}

      <main
        ref={stageRef}
        id="print-stage"
        className="relative flex h-full min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-hidden bg-stage p-3 touch-none sm:p-6 lg:p-8"
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) studio.fitPrintView();
        }}
        onWheel={(e) => studio.onPrintWheel(e.nativeEvent)}
      >
        <div
          id="print-paper-wrap"
          className="relative shrink-0 origin-center will-change-transform"
        >
          <div
            id="print-paper"
            className="relative bg-paper shadow-[var(--shadow-border)]"
            style={{
              width: `${paperW}px`,
              height: `${paperH}px`,
            }}
          >
            <canvas id="print-canvas" className="block h-full w-full" />
            <canvas id="print-overlay" className="absolute inset-0 h-full w-full cursor-grab touch-none" />
            
            {/* Empty State */}
            {!hasTiles && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center">
                  <div className="mb-2 text-4xl opacity-20">📄</div>
                  <p className="text-sm font-medium text-muted-foreground">No tiles on print sheet</p>
                  <p className="mt-1 text-xs text-muted-foreground/70">Click "Add photo" to get started</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {showPrintRulers && (
          <StageRulers
            hostRef={stageRef}
            targetId="print-paper"
            logicalWidth={paperW}
            logicalHeight={paperH}
          />
        )}

        {/* Smart Print Summary + One-Click Max-Fill Pill */}
        <div
          className={cn(
            "absolute right-2.5 z-20 flex items-center gap-1.5 rounded-full border border-border/80 bg-card/90 px-2.5 py-0.5 text-2xs shadow-[var(--shadow-floating)] backdrop-blur-md md:right-3 md:gap-2 md:px-3 md:py-1",
            showPrintRulers ? "top-7 md:top-8" : "top-2.5 md:top-3",
          )}
        >
          <span className="font-semibold text-foreground">{paper.short}</span>
          <span className="text-muted-foreground">·</span>
          <span className="font-mono text-muted-foreground">{tiles.length}</span>
          <span className="hidden text-muted-foreground sm:inline">· ~{utilization}%</span>
          <span className="font-mono font-semibold text-success">₹{bill.toFixed(0)}</span>
          <div className="h-3.5 w-px bg-border" />
          <button
            type="button"
            onClick={() => studio.maxYield()}
            title="Automatically pack the maximum photos onto this sheet"
            className="flex items-center gap-1 font-semibold text-primary transition-colors hover:text-primary/80"
          >
            <Sparkles className="size-3" />
            Max-fill
          </button>
        </div>

        {/* Zoom Controls */}
        <div
          className={cn(
            "absolute bottom-2 z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-card/90 px-1.5 py-0.5 text-xs shadow-[var(--shadow-floating)] backdrop-blur-md md:bottom-3 md:gap-1.5 md:px-2.5 md:py-1",
            showPrintRulers ? "left-7 md:left-8" : "left-2.5 md:left-4",
          )}
        >
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-md hover:bg-muted md:size-6"
            onClick={() => studio.nudgePrintZoom(-0.1)}
            aria-label="Zoom out"
          >
            <Minus className="size-3.5" />
          </button>
          <span className="w-10 text-center font-mono font-medium tabular-nums">{zoomDisplay}%</span>
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-md hover:bg-muted md:size-6"
            onClick={() => studio.nudgePrintZoom(0.1)}
            aria-label="Zoom in"
          >
            <Plus className="size-3.5" />
          </button>
          <Button size="sm" variant="secondary" className="h-7 px-2" onClick={() => studio.fitPrintView()}>
            Fit
          </Button>
          <Button size="sm" variant="ghost" className="hidden h-7 px-2 sm:inline-flex" onClick={() => studio.resetPrintView()}>
            100%
          </Button>
        </div>
      </main>
    </div>
  );
}

// Memoize PrintSidebar to prevent re-renders on printZoom changes
export const PrintSidebar = memo(function PrintSidebar() {
  const gapMm = useStudio((s) => s.gapMm);
  const marginMm = useStudio((s) => s.marginMm);
  const cutGuides = useStudio((s) => s.cutGuides);
  const cornerMarks = useStudio((s) => s.cornerMarks);
  const trimmerLines = useStudio((s) => s.trimmerLines);
  const bill = useStudio((s) => s.bill);
  const shop = useStudio((s) => s.shop);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const tiles = useStudio((s) => s.tiles);
  const exportDpi = useStudio((s) => s.exportDpi);
  
  const [billExpanded, setBillExpanded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  
  const hasSelection = selectedTileIds.length > 0;
  const hasTiles = tiles.length > 0;
  const canCircle = hasSelection ? selectedTileIds.length >= 3 : tiles.length >= 3;

  return (
    <aside className="thin-scroll flex w-full shrink-0 flex-col gap-4 overflow-y-auto bg-card p-4 lg:w-80 lg:border-r lg:border-border">
      
      {/* Selection Counter */}
      {hasSelection && (
        <div className="rounded-lg bg-primary/10 px-3 py-2 text-center">
          <span className="text-sm font-semibold text-primary">
            {selectedTileIds.length} tile{selectedTileIds.length !== 1 ? 's' : ''} selected
          </span>
        </div>
      )}
      
      {/* Smart Arrange Section */}
      <div>
        <Label>Smart Arrange</Label>
        {!hasSelection && hasTiles && (
          <p className="mb-2 text-2xs text-muted-foreground">
            Arranges all {tiles.length} tiles (or select a subset)
          </p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => studio.arrangeGrid()}
            disabled={!hasTiles}
            title={hasTiles ? "Arrange tiles in grid" : "Add tiles first"}
          >
            <Grid3x3 className="size-3.5" /> Grid
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => studio.arrangeCircle()}
            disabled={!canCircle}
            title={canCircle ? "Arrange tiles in circle" : "Need at least 3 tiles"}
          >
            <Circle className="size-3.5" /> Circle
          </Button>
        </div>
      </div>

      {/* Divider */}
      <div className="h-px bg-border" />

      {/* Cut Guides Section */}
      <div className="space-y-2 text-xs">
        <Label>Cut Guides</Label>
        <Check label="1px scissor cut box" checked={cutGuides} onChange={(v) => studio.setPrintFlags({ cutGuides: v })} />
        <Check label="Corner crossmarks" checked={cornerMarks} onChange={(v) => studio.setPrintFlags({ cornerMarks: v })} />
        <Check label="Trimmer lines" checked={trimmerLines} onChange={(v) => studio.setPrintFlags({ trimmerLines: v })} />
        <Slider label="Grid gap" value={gapMm} suffix=" mm" max={15} onChange={(v) => studio.setGap(v)} />
        <Slider label="Sheet margin" value={marginMm} suffix=" mm" max={12} onChange={(v) => studio.setMargin(v)} />
      </div>

      {/* Divider */}
      <div className="h-px bg-border" />

      {/* Collapsible CSC Bill Section */}
      <div className="rounded-xl border border-border bg-muted/40">
        <button
          type="button"
          onClick={() => setBillExpanded(!billExpanded)}
          className={cn(
            "flex w-full items-center justify-between p-3 text-left hover:bg-muted/60",
            billExpanded ? "rounded-t-xl" : "rounded-xl"
          )}
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium">CSC Bill</span>
            <span className="font-mono text-sm font-semibold text-success tabular-nums">₹{bill.toFixed(2)}</span>
          </div>
          {billExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        
        {billExpanded && (
          <div className="space-y-2 border-t border-border p-3">
            <label className="flex items-center justify-between text-2xs text-muted-foreground">
              Rate per photo
              <span className="flex items-center gap-1">
                ₹
                <input
                  type="number"
                  min={1}
                  max={80}
                  value={shop.rate}
                  className="w-14 rounded border border-input bg-background px-1 py-0.5 text-center font-mono"
                  onChange={(e) => studio.setShop("rate", Number(e.target.value))}
                />
              </span>
            </label>
            <input
              value={shop.name}
              placeholder="Shop name on sheet"
              className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
              onChange={(e) => studio.setShop("name", e.target.value)}
            />
            <input
              value={shop.phone}
              placeholder="Phone"
              className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
              onChange={(e) => studio.setShop("phone", e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={shop.footerOnSheet}
                onChange={(e) => studio.setShop("footerOnSheet", e.target.checked)}
                className="size-4 accent-primary"
              />
              Print shop footer on sheet
            </label>
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="h-px bg-border" />

      {/* Export Dropdown */}
      <Popover.Root open={exportOpen} onOpenChange={setExportOpen}>
        <Popover.Trigger asChild>
          <Button className="w-full" variant="outline">
            <Download className="size-3.5" /> Export
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="center"
            sideOffset={8}
            className="z-50 w-64 rounded-xl border border-border bg-card p-3 shadow-xl"
          >
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  void studio.exportPrintPdf();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-left hover:border-primary hover:bg-primary/10"
              >
                <FileDown className="size-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold">PDF ({exportDpi} DPI · Exact mm)</div>
                  <div className="text-2xs text-muted-foreground">True physical mm sizing</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  studio.exportPrint("png");
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-border p-2.5 text-left hover:border-primary/40 hover:bg-muted"
              >
                <Download className="size-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold">PNG ({exportDpi} DPI)</div>
                  <div className="text-2xs text-muted-foreground">High quality, lossless</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  studio.exportPrint("jpeg");
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-border p-2.5 text-left hover:border-primary/40 hover:bg-muted"
              >
                <Download className="size-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold">JPEG ({exportDpi} DPI)</div>
                  <div className="text-2xs text-muted-foreground">Smaller file size</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  void studio.sharePrint();
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-border p-2.5 text-left hover:border-primary/40 hover:bg-muted"
              >
                <Share2 className="size-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold">Share</div>
                  <div className="text-2xs text-muted-foreground">WhatsApp, print app, or save</div>
                </div>
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </aside>
  );
});

function Label({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">{children}</div>;
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-primary" />
      {label}
    </label>
  );
}

function Slider({
  label,
  value,
  suffix,
  max,
  onChange,
}: {
  label: string;
  value: number;
  suffix: string;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span>{label}</span>
        <span className="font-mono text-primary">
          {value}
          {suffix}
        </span>
      </div>
      <input type="range" min={0} max={max} value={value} className="studio-range" onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function HiddenPrintCanvases() {
  return (
    <div className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <canvas id="print-canvas-fallback" />
    </div>
  );
}
