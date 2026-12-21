import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { RotateCcw, ScanLine, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { detectDocumentCorners } from "@/lib/studio/edge-detect";
import { warpPerspective } from "@/lib/studio/perspective";
import type { Point } from "@/lib/studio/types";

interface PerspectiveModalProps {
  open: boolean;
  onClose: () => void;
}

const CORNER_LABELS = ["TL", "TR", "BR", "BL"] as const;

export function PerspectiveModal({ open, onClose }: PerspectiveModalProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [imgSrc, setImgSrc] = useState<string>("");
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  // Normalized corners [0..1] in [TL, TR, BR, BL] order
  const [corners, setCorners] = useState<[Point, Point, Point, Point]>([
    { x: 0.08, y: 0.08 },
    { x: 0.92, y: 0.08 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 },
  ]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [applying, setApplying] = useState(false);

  const resetCorners = () => {
    setCorners([
      { x: 0.08, y: 0.08 },
      { x: 0.92, y: 0.08 },
      { x: 0.92, y: 0.92 },
      { x: 0.08, y: 0.92 },
    ]);
  };

  useEffect(() => {
    if (!open) return;
    const layer = studio.active();
    if (!layer) {
      onClose();
      return;
    }
    setImgSrc(layer.current.src);
    setImgSize({ w: layer.current.width || 1, h: layer.current.height || 1 });
    setCorners(detectDocumentCorners(layer.current));
  }, [open, onClose]);

  const handleAutoDetect = () => {
    const layer = studio.active();
    if (!layer) return;
    setCorners(detectDocumentCorners(layer.current));
    toast.message("Auto-detected document edges");
  };

  const updateCorner = (idx: number, clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    setCorners((prev) => {
      const next = [...prev] as [Point, Point, Point, Point];
      next[idx] = { x, y };
      return next;
    });
  };

  const handleApply = async () => {
    const layer = studio.active();
    if (!layer) return;
    setApplying(true);
    try {
      const pixelCorners = corners.map((c) => ({
        x: c.x * layer.current.width,
        y: c.y * layer.current.height,
      })) as [Point, Point, Point, Point];
      const warped = warpPerspective(layer.current, pixelCorners);
      await studio.replaceActiveImage(warped, "Perspective deskew");
      toast.success(`Flattened to ${warped.width} × ${warped.height} px`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not straighten corners");
    } finally {
      setApplying(false);
    }
  };

  const polygonPoints = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(" ");

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(640px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <ScanLine className="size-4 text-primary" />
              <div>
                <Dialog.Title className="text-sm font-semibold">4-Corner Perspective Deskew</Dialog.Title>
                <Dialog.Description className="text-[11px] text-muted-foreground">
                  Drag the 4 corners onto the edges of your document or ID card.
                </Dialog.Description>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="secondary" onClick={handleAutoDetect} className="gap-1">
                <Sparkles className="size-3" /> Auto-detect
              </Button>
              <Button size="sm" variant="ghost" onClick={resetCorners} className="gap-1">
                <RotateCcw className="size-3" /> Reset
              </Button>
            </div>
          </div>

          <div className="flex min-h-64 flex-1 items-center justify-center overflow-hidden bg-stage p-4">
            <div
              ref={stageRef}
              onPointerMove={(e) => {
                if (dragIdx === null) return;
                updateCorner(dragIdx, e.clientX, e.clientY);
              }}
              onPointerUp={() => setDragIdx(null)}
              onPointerCancel={() => setDragIdx(null)}
              style={{
                aspectRatio: `${imgSize.w} / ${imgSize.h}`,
                maxHeight: "56dvh",
                maxWidth: "100%",
              }}
              className="relative w-full touch-none select-none overflow-visible rounded-md bg-paper shadow-[var(--shadow-border)]"
            >
              {imgSrc && (
                <img
                  src={imgSrc}
                  alt="Document preview"
                  draggable={false}
                  className="pointer-events-none block h-full w-full rounded-md object-fill"
                />
              )}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polygon
                  points={polygonPoints}
                  fill="rgba(37, 99, 235, 0.14)"
                  stroke="#2563eb"
                  strokeWidth="0.6"
                />
              </svg>
              {corners.map((c, idx) => (
                <button
                  key={CORNER_LABELS[idx]}
                  type="button"
                  aria-label={`Corner ${CORNER_LABELS[idx]}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setDragIdx(idx);
                  }}
                  style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                  className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing"
                >
                  <span className="flex size-5 items-center justify-center rounded-full border-2 border-white bg-[#2563eb] text-[8px] font-bold text-white shadow-md">
                    {idx + 1}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
            <span className="font-mono text-[10.5px] text-muted-foreground">
              Original: {imgSize.w} × {imgSize.h} px
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" disabled={applying} onClick={() => void handleApply()}>
                {applying ? "Flattening..." : "Flatten & Apply"}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
