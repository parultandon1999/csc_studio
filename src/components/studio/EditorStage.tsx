import { useEffect, useRef, useState, type RefObject } from "react";
import { Minus, MoveHorizontal, Plus, SplitSquareHorizontal } from "lucide-react";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { StageRulers } from "./Ruler";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { PerspectiveModal } from "./PerspectiveModal";

export function EditorStage() {
  const hostRef = useRef<HTMLElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const zoom = useStudio((s) => s.zoom);
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const showMeasurementRulers = useStudio((s) => s.showMeasurementRulers);
  const layers = useStudio((s) => s.layers);
  const selectedId = useStudio((s) => s.selectedId);
  const tool = useStudio((s) => s.tool);
  const compareOriginal = useStudio((s) => s.compareOriginal);
  const compareSplit = useStudio((s) => s.compareSplit);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [deskewOpen, setDeskewOpen] = useState(false);
  const wipeDragRef = useRef(false);
  const selectedLayer = layers.find((l) => l.id === selectedId);
  const effectiveDpi = selectedLayer?.effectiveDpi;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (e: WheelEvent) => studio.onWheel(e);
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let prevW = 0;
    let prevH = 0;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w < 10 || h < 10) return;
      if (w === prevW && h === prevH) return;
      studio.handleStageResize("editor", prevW, prevH, w, h);
      prevW = w;
      prevH = h;
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <main
        ref={hostRef}
        className="relative flex h-full min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-hidden bg-stage p-2 touch-none sm:p-4"
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) studio.fitView();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length) void studio.importFiles(e.dataTransfer.files);
        }}
      >
        <div ref={wrapRef} id="canvas-wrap" className="relative shrink-0 origin-center will-change-transform">
          <canvas ref={mainRef} id="main-canvas" className="bg-checker block rounded-sm shadow-[var(--shadow-border)]" />
          <canvas
            ref={overlayRef}
            id="overlay-canvas"
            className="absolute inset-0 cursor-default touch-none select-none"
          />
          {compareOriginal && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                wipeDragRef.current = true;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!wipeDragRef.current || !wrapRef.current) return;
                e.stopPropagation();
                const rect = wrapRef.current.getBoundingClientRect();
                if (rect.width < 1) return;
                studio.setCompareSplit((e.clientX - rect.left) / rect.width);
              }}
              onPointerUp={(e) => {
                wipeDragRef.current = false;
                try {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                } catch {
                  /* ignore */
                }
              }}
              style={{ left: `${compareSplit * 100}%` }}
              className="absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 cursor-ew-resize touch-none bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
            >
              <div className="absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md">
                <MoveHorizontal className="size-3.5" />
              </div>
            </div>
          )}
        </div>
        {showMeasurementRulers && (
          <StageRulers
            hostRef={hostRef}
            targetId="main-canvas"
            logicalWidth={canvasW}
            logicalHeight={canvasH}
          />
        )}
        <div
          className={cn(
            "absolute bottom-2 z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-card/92 px-1 py-0.5 text-[11px] shadow-[var(--shadow-floating)] backdrop-blur-md md:bottom-3 md:gap-1 md:px-2",
            showMeasurementRulers ? "left-7 md:left-8" : "left-2.5 md:left-3",
          )}
        >
          <button
            type="button"
            className="flex size-6 items-center justify-center rounded-full hover:bg-muted"
            onClick={() => studio.nudgeZoom(-0.1)}
            aria-label="Zoom out"
          >
            <Minus className="size-3" />
          </button>
          <span className="w-9 text-center font-mono text-[11px] font-medium tabular-nums">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="flex size-6 items-center justify-center rounded-full hover:bg-muted"
            onClick={() => studio.nudgeZoom(0.1)}
            aria-label="Zoom in"
          >
            <Plus className="size-3" />
          </button>
          <div className="h-3.5 w-px bg-border" />
          <Button size="sm" variant="secondary" className="h-6 rounded-full px-2 text-[10.5px]" onClick={() => studio.fitView()}>
            Fit
          </Button>
          <Button size="sm" variant="ghost" className="hidden h-6 rounded-full px-2 text-[10.5px] sm:inline-flex" onClick={() => studio.resetView()}>
            100%
          </Button>
          {selectedLayer && (
            <>
              <div className="h-4 w-px bg-border" />
              <button
                type="button"
                onClick={() => studio.setCompareOriginal(!compareOriginal)}
                title="Compare before/after original (\)"
                className={cn(
                  "flex h-7 items-center gap-1 rounded-md px-2 text-2xs font-medium transition-colors",
                  compareOriginal
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <SplitSquareHorizontal className="size-3.5" />
                <span className="hidden sm:inline">{compareOriginal ? "Original" : "Compare"}</span>
              </button>
            </>
          )}
        </div>

        {/* Smart Original Comparison Banner */}
        {compareOriginal && (
          <div
            className={cn(
              "pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-foreground/85 px-3 py-1 text-2xs font-semibold tracking-wide text-background shadow-md",
              showMeasurementRulers ? "top-8" : "top-3",
            )}
          >
            <span>ORIGINAL</span>
            <span className="opacity-50">|</span>
            <span>EDITED</span>
          </div>
        )}

        {/* Smart Live Print Quality DPI Pill */}
        {effectiveDpi !== undefined && (
          <div
            title="Estimated print resolution of the active photo at current canvas size"
            className={cn(
              "pointer-events-none absolute right-2.5 z-20 flex items-center gap-1.5 rounded-full border bg-card/90 px-2 py-0.5 font-mono text-2xs font-medium shadow-sm backdrop-blur-sm md:right-3 md:px-2.5 md:py-1",
              showMeasurementRulers ? "top-7 md:top-8" : "top-2.5 md:top-3",
              effectiveDpi >= 300 && "border-success/40 text-success",
              effectiveDpi >= 200 && effectiveDpi < 300 && "border-warning/40 text-warning",
              effectiveDpi < 200 && "border-destructive/40 text-destructive",
            )}
          >
            <span className="size-1.5 rounded-full bg-current" />
            {effectiveDpi} DPI
            <span className="hidden font-sans sm:inline">
              {effectiveDpi >= 300 ? "· Print ready" : effectiveDpi >= 200 ? "· Fair" : "· Low res"}
            </span>
          </div>
        )}

        {tool === "canvas" && !compareOriginal && (
          <p
            className={cn(
              "absolute left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate rounded-full bg-card/95 px-3 py-1 text-2xs text-muted-foreground shadow-[var(--shadow-border)]",
              showMeasurementRulers ? "top-7 md:top-8" : "top-2.5 md:top-3",
            )}
          >
            Drag any edge or corner — the canvas resizes live, photos stay put
          </p>
        )}
        <StageBinder mainRef={mainRef} overlayRef={overlayRef} wrapRef={wrapRef} />
        {ctxMenu && (
          <CanvasContextMenu
            mode="editor"
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
            onOpenDeskew={() => setDeskewOpen(true)}
          />
        )}
        <PerspectiveModal open={deskewOpen} onClose={() => setDeskewOpen(false)} />
      </main>

      <div className="hidden h-15 shrink-0 items-center gap-2 overflow-x-auto border-t border-border bg-card px-3.5 md:flex">
        <span className="shrink-0 text-2xs font-medium uppercase tracking-wider text-muted-foreground">Photos</span>
        {layers.map((l, i) => (
          <button
            key={l.id}
            type="button"
            onClick={() => studio.selectLayer(l.id)}
            className={cn(
              "flex h-12 shrink-0 items-center gap-2 rounded-lg border px-1.5 pr-2 text-left transition-colors",
              l.id === selectedId ? "border-primary bg-accent" : "border-border hover:bg-muted",
              !l.visible && "opacity-40",
            )}
          >
            <img src={l.thumb} alt="" className="size-9 rounded object-cover" />
            <div className="min-w-0">
              <div className="max-w-28 truncate text-2xs font-medium">{l.filename}</div>
              <div className="font-mono text-2xs text-muted-foreground">
                {i + 1} · {Math.round(l.w)}×{Math.round(l.h)}
              </div>
            </div>
          </button>
        ))}
        {layers.length === 0 && (
          <div className="flex items-center gap-2 py-1">
            <span className="text-sm text-muted-foreground">No photos yet</span>
            <span className="text-xs text-muted-foreground/60">— Drop files or click upload</span>
          </div>
        )}
      </div>
    </div>
  );
}

function StageBinder({
  mainRef,
  overlayRef,
  wrapRef,
}: {
  mainRef: RefObject<HTMLCanvasElement | null>;
  overlayRef: RefObject<HTMLCanvasElement | null>;
  wrapRef: RefObject<HTMLDivElement | null>;
}) {
  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const attempt = () => {
      if (cancelled) return;
      const main = mainRef.current;
      const overlay = overlayRef.current;
      const wrap = wrapRef.current;
      const print = document.getElementById("print-canvas") as HTMLCanvasElement | null;
      const printOverlay = document.getElementById("print-overlay") as HTMLCanvasElement | null;
      if (!main || !overlay || !wrap || !print || !printOverlay) {
        if (tries++ < 40) requestAnimationFrame(attempt);
        return;
      }
      studio.attach({ main, overlay, print, printOverlay, container: wrap });
    };
    attempt();
    return () => {
      cancelled = true;
      studio.detach();
    };
  }, [mainRef, overlayRef, wrapRef]);
  return null;
}
