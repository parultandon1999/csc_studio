import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, GripHorizontal, Maximize2, Minimize2, SplitSquareHorizontal } from "lucide-react";
import { studio } from "@/lib/studio/engine";
import { PRESETS, mmToPx, resolvePaper } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

interface LivePreviewPipProps {
  mode: "editor" | "print";
  /** Approximate vertical space reserved by the open bottom sheet (ratio 0..1 of viewport height) */
  sheetReserveRatio?: number;
}

/**
 * Compact, draggable real-time floating preview shown above mobile bottom sheets
 * so users see preset/photo adjustments and print sheet changes live as they edit.
 */
export function LivePreviewPip({ mode, sheetReserveRatio = 0.56 }: LivePreviewPipProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const presetId = useStudio((s) => s.presetId);
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);
  const tileCount = useStudio((s) => s.tileCount);
  const utilization = useStudio((s) => s.utilization);
  const selectedLayer = useStudio((s) => s.layers.find((l) => l.id === s.selectedId));
  const compareOriginal = useStudio((s) => s.compareOriginal);

  const logicalW =
    mode === "editor"
      ? Math.max(1, canvasW)
      : Math.max(1, Math.round(mmToPx(resolvePaper(paperId, customPaperWMm, customPaperHMm).wMm)));
  const logicalH =
    mode === "editor"
      ? Math.max(1, canvasH)
      : Math.max(1, Math.round(mmToPx(resolvePaper(paperId, customPaperWMm, customPaperHMm).hMm)));

  const aspect = logicalW / logicalH;

  // Compute crisp responsive card dimensions that always fit comfortably above the open sheet
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const vw = typeof window !== "undefined" ? window.innerWidth : 390;
  const maxAvailH = Math.max(96, Math.round(vh * (1 - sheetReserveRatio) - 58));
  const targetMaxW = Math.min(vw - 24, expanded ? 248 : 164);
  const targetMaxH = Math.min(maxAvailH, expanded ? 260 : 178);

  let dispW = targetMaxW;
  let dispH = Math.round(dispW / aspect);
  if (dispH > targetMaxH) {
    dispH = targetMaxH;
    dispW = Math.max(76, Math.round(dispH * aspect));
  }
  const cardW = Math.max(138, dispW + 12);
  const headerH = 26;
  const cardH = dispH + headerH + 12;

  const clampPos = useCallback(
    (x: number, y: number) => {
      const w = typeof window !== "undefined" ? window.innerWidth : 390;
      const h = typeof window !== "undefined" ? window.innerHeight : 720;
      const minX = 8;
      const minY = 54;
      const maxX = Math.max(minX, w - cardW - 8);
      const sheetTop = Math.round(h * (1 - sheetReserveRatio));
      const maxY = Math.max(minY, sheetTop - cardH - 8);
      return {
        x: Math.round(Math.max(minX, Math.min(maxX, x))),
        y: Math.round(Math.max(minY, Math.min(maxY, y))),
      };
    },
    [cardW, cardH, sheetReserveRatio],
  );

  // Initialize centered above the sheet; re-clamp on viewport or size changes
  useEffect(() => {
    const syncPos = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const sheetTop = Math.round(h * (1 - sheetReserveRatio));
      setPos((prev) => {
        if (!prev) {
          return clampPos((w - cardW) / 2, Math.max(54, 54 + (sheetTop - 54 - cardH) / 2));
        }
        return clampPos(prev.x, prev.y);
      });
    };
    syncPos();
    window.addEventListener("resize", syncPos);
    return () => window.removeEventListener("resize", syncPos);
  }, [cardW, cardH, sheetReserveRatio, clampPos]);

  // Mirror the live engine canvas at DPR resolution whenever the engine renders
  const paint = useCallback(() => {
    const dst = previewCanvasRef.current;
    if (!dst) return;
    const srcId = mode === "editor" ? "main-canvas" : "print-canvas";
    const src = document.getElementById(srcId) as HTMLCanvasElement | null;
    if (!src || src.width === 0 || src.height === 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(dispW * dpr));
    const ph = Math.max(1, Math.round(dispH * dpr));
    if (dst.width !== pw || dst.height !== ph) {
      dst.width = pw;
      dst.height = ph;
    }
    const ctx = dst.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, pw, ph);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, pw, ph);
  }, [mode, dispW, dispH]);

  useEffect(() => {
    if (collapsed) return;
    let raf: number | null = null;
    const schedule = () => {
      if (raf !== null) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        paint();
      });
    };
    schedule();
    // Follow up once more after mount in case engine just switched page/canvas
    const t = window.setTimeout(schedule, 60);
    const unsub = studio.onPreviewRender((kind) => {
      if (kind === mode) schedule();
    });
    return () => {
      unsub();
      window.clearTimeout(t);
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [mode, collapsed, paint, canvasW, canvasH, paperId, tileCount]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (!cardRef.current) return;
    const current = pos ?? clampPos((window.innerWidth - cardW) / 2, 16);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: current.x,
      origY: current.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const next = clampPos(d.origX + (e.clientX - d.startX), d.origY + (e.clientY - d.startY));
    setPos(next);
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const presetLabel =
    presetId === "custom"
      ? `${canvasW}×${canvasH}`
      : PRESETS[presetId]?.short ?? `${canvasW}×${canvasH}`;
  const paperLabel = resolvePaper(paperId, customPaperWMm, customPaperHMm).short;
  const effectiveDpi = selectedLayer?.effectiveDpi;

  if (collapsed) {
    return (
      <button
        type="button"
        data-live-preview-pip="true"
        onClick={(e) => {
          e.stopPropagation();
          setCollapsed(false);
        }}
        className="pt-safe pointer-events-auto fixed top-14 right-3 z-[60] flex items-center gap-1.5 rounded-full border border-border/80 bg-card/95 px-3 py-1.5 text-2xs font-medium text-foreground shadow-[var(--shadow-floating)] backdrop-blur-md active:scale-95 md:hidden"
      >
        <span className="size-1.5 animate-pulse rounded-full bg-success" />
        <Eye className="size-3.5" />
        Live preview
      </button>
    );
  }

  const left = pos ? pos.x : Math.max(8, Math.round((vw - cardW) / 2));
  const top = pos ? pos.y : 12;

  return (
    <div
      ref={cardRef}
      data-live-preview-pip="true"
      style={{ left: `${left}px`, top: `${top}px`, width: `${cardW}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className="pointer-events-auto fixed z-[60] touch-none select-none overflow-hidden rounded-xl border border-border/90 bg-card/95 shadow-[var(--shadow-floating)] backdrop-blur-md md:hidden"
    >
      {/* Draggable header bar */}
      <div className="flex h-[26px] cursor-grab items-center justify-between gap-1 border-b border-border/70 bg-muted/60 px-2 active:cursor-grabbing">
        <div className="flex min-w-0 items-center gap-1">
          <GripHorizontal className="size-3 shrink-0 text-muted-foreground" />
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-success" />
          <span className="truncate text-[10px] font-semibold tracking-tight text-foreground">
            {mode === "editor"
              ? compareOriginal
                ? "Original"
                : presetLabel
              : `${paperLabel} · ${tileCount}`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {mode === "editor" && selectedLayer && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                studio.setCompareOriginal(!compareOriginal);
              }}
              aria-label="Compare original"
              title="Before / After"
              className={cn(
                "flex size-5 items-center justify-center rounded transition-colors",
                compareOriginal
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-background hover:text-foreground",
              )}
            >
              <SplitSquareHorizontal className="size-3" />
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            aria-label={expanded ? "Shrink preview" : "Expand preview"}
            title={expanded ? "Smaller" : "Larger"}
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
          >
            {expanded ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed(true);
            }}
            aria-label="Hide live preview"
            title="Hide preview"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
          >
            <EyeOff className="size-3" />
          </button>
        </div>
      </div>

      {/* Live mirrored canvas */}
      <div className="relative flex items-center justify-center p-1.5">
        <div
          style={{ width: `${dispW}px`, height: `${dispH}px` }}
          className={cn(
            "relative overflow-hidden rounded-sm shadow-[var(--shadow-border)]",
            mode === "editor" ? "bg-checker" : "bg-paper",
          )}
        >
          <canvas ref={previewCanvasRef} className="block h-full w-full" />
        </div>

        {/* Tiny live metric badge */}
        {mode === "editor" && effectiveDpi !== undefined && (
          <span
            className={cn(
              "pointer-events-none absolute right-2.5 bottom-2.5 rounded-full border bg-card/90 px-1.5 py-px font-mono text-[9px] font-semibold backdrop-blur-sm",
              effectiveDpi >= 300 && "border-success/40 text-success",
              effectiveDpi >= 200 && effectiveDpi < 300 && "border-warning/40 text-warning",
              effectiveDpi < 200 && "border-destructive/40 text-destructive",
            )}
          >
            {effectiveDpi} DPI
          </span>
        )}
        {mode === "print" && tileCount > 0 && (
          <span className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-full border border-border/80 bg-card/90 px-1.5 py-px font-mono text-[9px] font-semibold text-foreground backdrop-blur-sm">
            ~{utilization}%
          </span>
        )}
      </div>
    </div>
  );
}
