import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ChevronDown,
  ChevronUp,
  Circle,
  CreditCard,
  Download,
  FileDown,
  Grid3x3,
  LayoutGrid,
  Maximize2,
  Minus,
  Plus,
  Receipt,
  RectangleHorizontal,
  Share2,
  Shrink,
  Sparkles,
  Trash2,
  UnfoldHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import {
  addPrintJob,
  clearPrintJobs,
  exportJobsCsv,
  isToday,
  loadPrintJobs,
  openReceiptWindow,
  removePrintJob,
  type PrintJobRecord,
} from "@/lib/studio/billing";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { PrintContextBar } from "./PrintContextBar";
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
  const layerCount = useStudio((s) => s.layers.length);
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
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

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
            className="fixed inset-0 z-30 bg-foreground/15 transition-opacity"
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

      <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
        <PrintContextBar />
        <main
          ref={stageRef}
          id="print-stage"
          className="relative flex h-full min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-hidden bg-stage p-3 touch-none sm:p-6 lg:p-8"
          onDoubleClick={(e) => {
            if (e.target === e.currentTarget) studio.fitPrintView();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY });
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
          </div>
        </div>

        {/* Crisp 1:1 Screen-Space Empty State */}
        {!hasTiles && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
            <div className="pointer-events-auto flex max-w-60 flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card/92 px-5 py-4 text-center shadow-[var(--shadow-floating)] backdrop-blur-sm">
              <p className="text-xs font-semibold text-foreground">No tiles on print sheet</p>
              <p className="text-2xs text-muted-foreground">
                {layerCount > 0
                  ? "Auto-pack your Studio photo across this sheet"
                  : "Import a photo in Studio first"}
              </p>
              <Button
                size="sm"
                className="mt-1 h-8 gap-1.5 px-3 text-xs"
                onClick={() => {
                  if (layerCount > 0) studio.maxYield();
                  else studio.setPage("editor");
                }}
              >
                {layerCount > 0 ? (
                  <>
                    <Sparkles className="size-3.5" /> Auto-fill Sheet
                  </>
                ) : (
                  "Go to Studio"
                )}
              </Button>
            </div>
          </div>
        )}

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
            "absolute bottom-2 z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-card/92 px-1 py-0.5 text-[11px] shadow-[var(--shadow-floating)] backdrop-blur-md md:bottom-3 md:gap-1 md:px-2",
            showPrintRulers ? "left-7 md:left-8" : "left-2.5 md:left-3",
          )}
        >
          <button
            type="button"
            className="flex size-6 items-center justify-center rounded-full hover:bg-muted"
            onClick={() => studio.nudgePrintZoom(-0.1)}
            aria-label="Zoom out"
          >
            <Minus className="size-3" />
          </button>
          <span className="w-9 text-center font-mono text-[11px] font-medium tabular-nums">{zoomDisplay}%</span>
          <button
            type="button"
            className="flex size-6 items-center justify-center rounded-full hover:bg-muted"
            onClick={() => studio.nudgePrintZoom(0.1)}
            aria-label="Zoom in"
          >
            <Plus className="size-3" />
          </button>
          <div className="h-3.5 w-px bg-border" />
          <Button size="sm" variant="secondary" className="h-6 rounded-full px-2 text-[10.5px]" onClick={() => studio.fitPrintView()}>
            Fit
          </Button>
          <Button size="sm" variant="ghost" className="hidden h-6 rounded-full px-2 text-[10.5px] sm:inline-flex" onClick={() => studio.resetPrintView()}>
            100%
          </Button>
        </div>
        {ctxMenu && (
          <CanvasContextMenu
            mode="print"
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
          />
        )}
      </main>
      </div>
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
  const autoReflowPrint = useStudio((s) => s.autoReflowPrint);
  const bill = useStudio((s) => s.bill);
  const shop = useStudio((s) => s.shop);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const tiles = useStudio((s) => s.tiles);
  const exportDpi = useStudio((s) => s.exportDpi);
  
  const [billExpanded, setBillExpanded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [jobs, setJobs] = useState<PrintJobRecord[]>([]);
  const [jobNote, setJobNote] = useState("");
  const [upiId, setUpiId] = useState("");
  const [gstPercent, setGstPercent] = useState(0);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);

  useEffect(() => {
    setJobs(loadPrintJobs());
  }, []);

  const todayJobs = jobs.filter((j) => isToday(j.timestamp));
  const todayTotal = todayJobs.reduce((sum, j) => sum + j.amount, 0);
  const paperLabel = resolvePaper(paperId, customPaperWMm, customPaperHMm).short;
  
  const hasSelection = selectedTileIds.length > 0;
  const hasTiles = tiles.length > 0;
  const targetCount = hasSelection ? selectedTileIds.length : tiles.length;
  const canCircle = targetCount >= 3;
  const canDistribute = targetCount >= 2;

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
      
      {/* Smart Layout & Auto-Imposition Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Smart Layout</Label>
          <button
            type="button"
            onClick={() => studio.swapPaperOrientation()}
            title="Flip sheet orientation (portrait ↔ landscape)"
            className="mb-1.5 flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <RectangleHorizontal className="size-3" /> Flip sheet
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            className="w-full gap-1"
            onClick={() => studio.maxYield()}
            title="Packs maximum possible photos using upright, rotated, or mixed-strip layout"
          >
            <Sparkles className="size-3" /> Auto-fill Max
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="w-full gap-1"
            onClick={() => studio.printIdCardPair()}
            title="Place Aadhaar / PAN Front & Back at exact CR80 (85.6 × 54 mm) scale"
          >
            <CreditCard className="size-3" /> ID Front+Back
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.smartLayout("smart")}
            disabled={!hasTiles}
            title="Intelligently optimize current photos across full sheet"
          >
            <LayoutGrid className="size-3" /> Smart
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.smartLayout("tight")}
            disabled={!hasTiles}
            title="Tight pack with zero gap for easy trimming"
          >
            <Shrink className="size-3" /> Tight
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.smartLayout("spread")}
            disabled={!hasTiles}
            title="Spread evenly across full printable sheet"
          >
            <UnfoldHorizontal className="size-3" /> Spread
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.smartLayout("center")}
            disabled={!hasTiles}
            title="Center symmetrical block on sheet"
          >
            <Maximize2 className="size-3" /> Center
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.arrangeGrid()}
            disabled={!hasTiles}
            title={hasTiles ? "Arrange tiles in grid" : "Add tiles first"}
          >
            <Grid3x3 className="size-3" /> Grid
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-1.5 text-2xs"
            onClick={() => studio.arrangeCircle()}
            disabled={!canCircle}
            title={canCircle ? "Arrange tiles in circle" : "Need at least 3 tiles"}
          >
            <Circle className="size-3" /> Circle
          </Button>
        </div>

        <label className="flex items-center gap-2 pt-0.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={autoReflowPrint}
            onChange={(e) => studio.setAutoReflowPrint(e.target.checked)}
            className="size-4 accent-primary"
          />
          Auto-reflow when adding photos
        </label>
      </div>

      {/* Align & Distribute */}
      <div className="space-y-1.5">
        <Label>Align & Distribute</Label>
        <div className="grid grid-cols-4 gap-1">
          {[
            { id: "left" as const, icon: AlignLeft, title: "Align left" },
            { id: "hcenter" as const, icon: AlignCenterHorizontal, title: "Center horizontally" },
            { id: "right" as const, icon: AlignRight, title: "Align right" },
            { id: "distribute-h" as const, icon: AlignHorizontalDistributeCenter, title: "Distribute horizontally", needMulti: true },
            { id: "top" as const, icon: AlignStartVertical, title: "Align top" },
            { id: "vcenter" as const, icon: AlignCenterVertical, title: "Center vertically" },
            { id: "bottom" as const, icon: AlignEndVertical, title: "Align bottom" },
            { id: "distribute-v" as const, icon: AlignVerticalDistributeCenter, title: "Distribute vertically", needMulti: true },
          ].map((btn) => {
            const Icon = btn.icon;
            const disabled = !hasTiles || (btn.needMulti && !canDistribute);
            return (
              <button
                key={btn.id}
                type="button"
                disabled={disabled}
                title={btn.title}
                onClick={() => studio.alignSelectedTiles(btn.id)}
                className="flex h-8 items-center justify-center rounded-md border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              >
                <Icon className="size-3.5" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Divider */}
      <div className="h-px bg-border" />

      {/* Cut Guides Section */}
      <div className="space-y-2 text-xs">
        <Label>Cut Guides & Spacing</Label>
        <Check label="1px scissor cut box" checked={cutGuides} onChange={(v) => studio.setPrintFlags({ cutGuides: v })} />
        <Check label="Corner crossmarks" checked={cornerMarks} onChange={(v) => studio.setPrintFlags({ cornerMarks: v })} />
        <Check label="Trimmer lines" checked={trimmerLines} onChange={(v) => studio.setPrintFlags({ trimmerLines: v })} />
        <div className="grid grid-cols-4 gap-1 pt-1">
          {[
            { label: "Zero", m: 0, g: 0 },
            { label: "Tight", m: 2, g: 2 },
            { label: "Std", m: 3, g: 4 },
            { label: "Wide", m: 6, g: 8 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => studio.setSpacingPreset(p.m, p.g)}
              className={cn(
                "rounded-md border py-1 text-[10px] font-medium transition-colors",
                marginMm === p.m && gapMm === p.g
                  ? "border-primary bg-accent text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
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

            {/* Job log & printable receipt */}
            <div className="space-y-2 border-t border-border pt-2.5">
              <input
                value={jobNote}
                placeholder="Customer / job note (optional)"
                className="w-full rounded-lg border border-input bg-background px-2 py-1 text-[11px]"
                onChange={(e) => setJobNote(e.target.value)}
              />
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  value={upiId}
                  placeholder="UPI ID (receipt)"
                  className="col-span-2 rounded-lg border border-input bg-background px-2 py-1 text-[11px]"
                  onChange={(e) => setUpiId(e.target.value)}
                />
                <input
                  type="number"
                  min={0}
                  max={28}
                  value={gstPercent || ""}
                  placeholder="GST%"
                  className="rounded-lg border border-input bg-background px-2 py-1 font-mono text-[11px]"
                  onChange={(e) => setGstPercent(Number(e.target.value) || 0)}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  size="sm"
                  disabled={!hasTiles}
                  onClick={() => {
                    const next = addPrintJob({
                      paper: paperLabel,
                      tiles: tiles.length,
                      rate: shop.rate,
                      amount: bill,
                      note: jobNote.trim() || undefined,
                    });
                    setJobs(next);
                    setJobNote("");
                    toast.success(`Logged ₹${bill.toFixed(2)}`);
                  }}
                >
                  Save to log
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!hasTiles && todayJobs.length === 0}
                  className="gap-1"
                  onClick={() => {
                    const list = hasTiles
                      ? [
                          {
                            id: "current",
                            timestamp: Date.now(),
                            paper: paperLabel,
                            tiles: tiles.length,
                            rate: shop.rate,
                            amount: bill,
                            note: jobNote.trim() || undefined,
                          },
                        ]
                      : todayJobs;
                    const ok = openReceiptWindow(
                      shop,
                      list,
                      hasTiles ? "Customer Receipt" : "Today's Summary",
                      { upiId: upiId.trim() || undefined, gstPercent },
                    );
                    if (!ok) toast.warning("Allow pop-ups to print receipt");
                  }}
                >
                  <Receipt className="size-3" /> Receipt
                </Button>
              </div>
              {jobs.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-medium text-muted-foreground">
                      Today: {todayJobs.length} job{todayJobs.length !== 1 ? "s" : ""} ·{" "}
                      <span className="font-mono font-semibold text-success">₹{todayTotal.toFixed(0)}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          exportJobsCsv(jobs);
                          toast.success("Exported job log CSV");
                        }}
                        className="text-primary hover:underline"
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearPrintJobs();
                          setJobs([]);
                          toast.message("Job log cleared");
                        }}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="thin-scroll max-h-32 space-y-1 overflow-y-auto">
                    {jobs.slice(0, 8).map((j) => (
                      <div
                        key={j.id}
                        className="flex items-center justify-between gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[10.5px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">
                            {j.paper} · {j.tiles}
                            {j.note ? ` · ${j.note}` : ""}
                          </div>
                          <div className="text-[9.5px] text-muted-foreground">
                            {new Date(j.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-success">₹{j.amount.toFixed(0)}</span>
                        <button
                          type="button"
                          onClick={() => setJobs(removePrintJob(j.id))}
                          title="Delete entry"
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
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
