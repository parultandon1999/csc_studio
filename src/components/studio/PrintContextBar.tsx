import { CreditCard, Grid2x2, RectangleHorizontal, Ruler, Sparkles } from "lucide-react";
import { openCalibrationSheet } from "@/lib/studio/billing";
import { studio } from "@/lib/studio/engine";
import { formatSize, resolvePaper } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * Slim 36px contextual toolbar above the Print Sheet matching Studio's ContextBar.
 */
export function PrintContextBar() {
  const tiles = useStudio((s) => s.tiles);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);
  const gapMm = useStudio((s) => s.gapMm);
  const marginMm = useStudio((s) => s.marginMm);
  const unitMode = useStudio((s) => s.unitMode);

  const paper = resolvePaper(paperId, customPaperWMm, customPaperHMm);
  const selected = tiles.find((t) => selectedTileIds.includes(t.id));

  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-border bg-card/95 px-2 text-[11px] backdrop-blur-sm md:px-3">
      <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden">
        <span className="hidden shrink-0 whitespace-nowrap rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:inline">
          {paper.short} · {paper.wMm.toFixed(0)}×{paper.hMm.toFixed(0)}mm
        </span>

        <button
          type="button"
          onClick={() => studio.maxYield()}
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground shadow-xs hover:opacity-90"
        >
          <Sparkles className="size-3" /> Auto-fill
        </button>

        <button
          type="button"
          onClick={() => studio.printIdCardPair()}
          title="Place Front + Back at exact CR80 85.6 × 54 mm"
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          <CreditCard className="size-3" /> ID Pair
        </button>

        <div className="h-4 w-px shrink-0 bg-border" />

        <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
          {[
            { label: "Tight", fn: () => studio.smartLayout("tight") },
            { label: "Smart", fn: () => studio.smartLayout("smart") },
            { label: "Spread", fn: () => studio.smartLayout("spread") },
            { label: "Center", fn: () => studio.smartLayout("center") },
          ].map((b) => (
            <button
              key={b.label}
              type="button"
              disabled={!tiles.length}
              onClick={b.fn}
              className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs disabled:opacity-40"
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="h-4 w-px shrink-0 bg-border" />

        <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
          {[
            { label: "0mm", m: 0, g: 0 },
            { label: "2mm", m: 2, g: 2 },
            { label: "Std", m: 3, g: 4 },
            { label: "Wide", m: 6, g: 8 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => studio.setSpacingPreset(p.m, p.g)}
              className={cn(
                "h-5 rounded px-1.5 font-mono text-[10px] font-medium transition-colors",
                marginMm === p.m && gapMm === p.g
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => studio.swapPaperOrientation()}
          title="Flip sheet portrait ↔ landscape"
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          <RectangleHorizontal className="size-3" /> Flip
        </button>

        <button
          type="button"
          onClick={() => studio.repackPrint()}
          title="Re-pack grid"
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          <Grid2x2 className="size-3" /> Re-pack
        </button>

        <button
          type="button"
          onClick={() => {
            if (!openCalibrationSheet()) toast.warning("Allow pop-ups to print calibration sheet");
          }}
          title="Print true-scale 50 mm / 35×45 mm / CR80 calibration sheet"
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Ruler className="size-3" /> Test Scale
        </button>

        {selected && (
          <>
            <div className="h-4 w-px shrink-0 bg-border" />
            <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted-foreground">
              {selectedTileIds.length > 1 ? `${selectedTileIds.length} sel · ` : ""}
              {formatSize(selected.w, selected.h, unitMode)} · {selected.rotation}°
            </span>
          </>
        )}
      </div>
    </div>
  );
}
