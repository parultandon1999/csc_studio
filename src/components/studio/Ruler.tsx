import { memo, useEffect, useRef, type RefObject } from "react";
import { studio } from "@/lib/studio/engine";
import { DPI } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";

const RULER_SIZE = 22;

type DisplayUnit = "px" | "mm" | "cm" | "in";

function resolveDisplayUnit(unitMode: string): DisplayUnit {
  const part = unitMode.includes("_") ? unitMode.split("_")[1] : unitMode;
  if (part === "mm" || part === "cm" || part === "in" || part === "px") return part;
  return "px";
}

function pxPerUnit(unit: DisplayUnit): number {
  switch (unit) {
    case "in":
      return DPI;
    case "cm":
      return DPI / 2.54;
    case "mm":
      return DPI / 25.4;
    case "px":
    default:
      return 1;
  }
}

function stepCandidates(unit: DisplayUnit): number[] {
  switch (unit) {
    case "in":
      return [0.125, 0.25, 0.5, 1, 2, 4, 8, 12];
    case "cm":
      return [0.25, 0.5, 1, 2, 5, 10, 20, 50];
    case "mm":
      return [1, 2, 5, 10, 20, 50, 100, 200];
    case "px":
    default:
      return [5, 10, 25, 50, 100, 200, 500, 1000, 2000];
  }
}

function formatTick(val: number): string {
  const rounded = Math.round(val * 1000) / 1000;
  if (Object.is(rounded, -0)) return "0";
  return String(rounded);
}

interface StageRulersProps {
  hostRef: RefObject<HTMLElement | null>;
  targetId: string;
  logicalWidth: number;
  logicalHeight: number;
}

/**
 * Crisp screen-space rulers rendered on DPR-scaled canvases (Figma / Photoshop style).
 * Stays a constant 22px thick regardless of canvas zoom level, tracks live pointer
 * position, matches light/dark theme tokens, and never lags on wheel/pinch zoom.
 */
export const StageRulers = memo(function StageRulers({
  hostRef,
  targetId,
  logicalWidth,
  logicalHeight,
}: StageRulersProps) {
  const topCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const unitMode = useStudio((s) => s.unitMode);
  const theme = useStudio((s) => s.theme);
  const displayUnit = resolveDisplayUnit(unitMode);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      return {
        bg: cs.getPropertyValue("--card").trim() || "#ffffff",
        border: cs.getPropertyValue("--border").trim() || "#e4e4e7",
        text: cs.getPropertyValue("--muted-foreground").trim() || "#64748b",
        textStrong: cs.getPropertyValue("--foreground").trim() || "#0f172a",
        primary: cs.getPropertyValue("--ring").trim() || "#2563eb",
        activeBand:
          theme === "dark" ? "rgba(59, 130, 246, 0.14)" : "rgba(37, 99, 235, 0.08)",
      };
    };

    const draw = () => {
      rafRef.current = null;
      const topCanvas = topCanvasRef.current;
      const leftCanvas = leftCanvasRef.current;
      const targetEl = document.getElementById(targetId);
      if (!topCanvas || !leftCanvas || !targetEl) return;

      const hostRect = host.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      if (hostRect.width <= RULER_SIZE || hostRect.height <= RULER_SIZE) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const colors = readColors();

      // Convert screen pixels to logical units based on rendered target rect
      const safeTargetW = Math.max(1, targetRect.width);
      const safeTargetH = Math.max(1, targetRect.height);
      const screenPxPerLogicalX = safeTargetW / Math.max(1, logicalWidth);
      const screenPxPerLogicalY = safeTargetH / Math.max(1, logicalHeight);
      const ppu = pxPerUnit(displayUnit);

      const unitToScreenX = screenPxPerLogicalX * ppu;
      const unitToScreenY = screenPxPerLogicalY * ppu;
      const candidates = stepCandidates(displayUnit);
      const majorStepX =
        candidates.find((c) => c * unitToScreenX >= 60) ?? candidates[candidates.length - 1];
      const majorStepY =
        candidates.find((c) => c * unitToScreenY >= 60) ?? candidates[candidates.length - 1];
      const minorDivs = displayUnit === "in" ? 4 : displayUnit === "mm" ? 5 : 5;
      const minorStepX = majorStepX / minorDivs;
      const minorStepY = majorStepY / minorDivs;

      const logicalSpanUnitX = logicalWidth / ppu;
      const logicalSpanUnitY = logicalHeight / ppu;
      const originX = targetRect.left - hostRect.left - RULER_SIZE;
      const originY = targetRect.top - hostRect.top - RULER_SIZE;

      // ---- Horizontal ruler ----
      const hW = Math.max(1, Math.floor(hostRect.width - RULER_SIZE));
      const hH = RULER_SIZE;
      if (topCanvas.width !== Math.round(hW * dpr) || topCanvas.height !== Math.round(hH * dpr)) {
        topCanvas.width = Math.round(hW * dpr);
        topCanvas.height = Math.round(hH * dpr);
        topCanvas.style.width = `${hW}px`;
        topCanvas.style.height = `${hH}px`;
      }
      const hctx = topCanvas.getContext("2d");
      if (hctx) {
        hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        hctx.fillStyle = colors.bg;
        hctx.fillRect(0, 0, hW, hH);

        // Highlight active canvas span [0..size]
        const spanStart = Math.max(0, originX);
        const spanEnd = Math.min(hW, originX + safeTargetW);
        if (spanEnd > spanStart) {
          hctx.fillStyle = colors.activeBand;
          hctx.fillRect(spanStart, 0, spanEnd - spanStart, hH);
        }

        const startUnitX = Math.floor(-originX / Math.max(0.0001, unitToScreenX) / minorStepX) * minorStepX;
        const endUnitX = Math.ceil((hW - originX) / Math.max(0.0001, unitToScreenX) / minorStepX) * minorStepX;

        hctx.font = "500 9.5px 'JetBrains Mono', ui-monospace, monospace";
        hctx.textBaseline = "top";
        hctx.textAlign = "left";

        let guard = 0;
        for (let u = startUnitX; u <= endUnitX + minorStepX * 0.01 && guard < 1500; u += minorStepX, guard++) {
          const sx = Math.round(originX + u * unitToScreenX) + 0.5;
          if (sx < -2 || sx > hW + 2) continue;
          const idx = Math.round(u / minorStepX);
          const isMajor = Math.abs(idx % minorDivs) === 0;
          const inCanvas = u >= -0.0001 && u <= logicalSpanUnitX + 0.0001;

          hctx.strokeStyle = isMajor
            ? inCanvas
              ? colors.textStrong
              : colors.text
            : colors.border;
          hctx.lineWidth = 1;
          const tickH = isMajor ? 10 : idx % 2 === 0 ? 6 : 4;
          hctx.beginPath();
          hctx.moveTo(sx, hH - tickH);
          hctx.lineTo(sx, hH);
          hctx.stroke();

          if (isMajor) {
            hctx.fillStyle = inCanvas ? colors.textStrong : colors.text;
            hctx.fillText(formatTick(u), sx + 3, 2);
          }
        }

        // Canvas start/end accent edges
        if (originX >= 0 && originX <= hW) {
          hctx.fillStyle = colors.primary;
          hctx.fillRect(Math.round(originX), hH - 2, 1.5, 2);
        }
        const rightEdge = originX + safeTargetW;
        if (rightEdge >= 0 && rightEdge <= hW) {
          hctx.fillStyle = colors.primary;
          hctx.fillRect(Math.round(rightEdge), hH - 2, 1.5, 2);
        }

        // Live pointer hairline
        if (cursorRef.current) {
          const cx = cursorRef.current.x - RULER_SIZE;
          if (cx >= 0 && cx <= hW) {
            hctx.strokeStyle = colors.primary;
            hctx.lineWidth = 1;
            hctx.beginPath();
            hctx.moveTo(Math.round(cx) + 0.5, 0);
            hctx.lineTo(Math.round(cx) + 0.5, hH);
            hctx.stroke();
          }
        }

        // Bottom divider
        hctx.strokeStyle = colors.border;
        hctx.lineWidth = 1;
        hctx.beginPath();
        hctx.moveTo(0, hH - 0.5);
        hctx.lineTo(hW, hH - 0.5);
        hctx.stroke();
      }

      // ---- Vertical ruler ----
      const vW = RULER_SIZE;
      const vH = Math.max(1, Math.floor(hostRect.height - RULER_SIZE));
      if (leftCanvas.width !== Math.round(vW * dpr) || leftCanvas.height !== Math.round(vH * dpr)) {
        leftCanvas.width = Math.round(vW * dpr);
        leftCanvas.height = Math.round(vH * dpr);
        leftCanvas.style.width = `${vW}px`;
        leftCanvas.style.height = `${vH}px`;
      }
      const vctx = leftCanvas.getContext("2d");
      if (vctx) {
        vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        vctx.fillStyle = colors.bg;
        vctx.fillRect(0, 0, vW, vH);

        const spanStart = Math.max(0, originY);
        const spanEnd = Math.min(vH, originY + safeTargetH);
        if (spanEnd > spanStart) {
          vctx.fillStyle = colors.activeBand;
          vctx.fillRect(0, spanStart, vW, spanEnd - spanStart);
        }

        const startUnitY = Math.floor(-originY / Math.max(0.0001, unitToScreenY) / minorStepY) * minorStepY;
        const endUnitY = Math.ceil((vH - originY) / Math.max(0.0001, unitToScreenY) / minorStepY) * minorStepY;

        vctx.font = "500 9.5px 'JetBrains Mono', ui-monospace, monospace";
        vctx.textBaseline = "top";
        vctx.textAlign = "left";

        let guard = 0;
        for (let u = startUnitY; u <= endUnitY + minorStepY * 0.01 && guard < 1500; u += minorStepY, guard++) {
          const sy = Math.round(originY + u * unitToScreenY) + 0.5;
          if (sy < -2 || sy > vH + 2) continue;
          const idx = Math.round(u / minorStepY);
          const isMajor = Math.abs(idx % minorDivs) === 0;
          const inCanvas = u >= -0.0001 && u <= logicalSpanUnitY + 0.0001;

          vctx.strokeStyle = isMajor
            ? inCanvas
              ? colors.textStrong
              : colors.text
            : colors.border;
          vctx.lineWidth = 1;
          const tickW = isMajor ? 10 : idx % 2 === 0 ? 6 : 4;
          vctx.beginPath();
          vctx.moveTo(vW - tickW, sy);
          vctx.lineTo(vW, sy);
          vctx.stroke();

          if (isMajor) {
            vctx.save();
            vctx.textBaseline = "top";
            vctx.textAlign = "right";
            vctx.translate(2, sy + 3);
            vctx.rotate(-Math.PI / 2);
            vctx.fillStyle = inCanvas ? colors.textStrong : colors.text;
            vctx.fillText(formatTick(u), 0, 0);
            vctx.restore();
          }
        }

        if (originY >= 0 && originY <= vH) {
          vctx.fillStyle = colors.primary;
          vctx.fillRect(vW - 2, Math.round(originY), 2, 1.5);
        }
        const bottomEdge = originY + safeTargetH;
        if (bottomEdge >= 0 && bottomEdge <= vH) {
          vctx.fillStyle = colors.primary;
          vctx.fillRect(vW - 2, Math.round(bottomEdge), 2, 1.5);
        }

        if (cursorRef.current) {
          const cy = cursorRef.current.y - RULER_SIZE;
          if (cy >= 0 && cy <= vH) {
            vctx.strokeStyle = colors.primary;
            vctx.lineWidth = 1;
            vctx.beginPath();
            vctx.moveTo(0, Math.round(cy) + 0.5);
            vctx.lineTo(vW, Math.round(cy) + 0.5);
            vctx.stroke();
          }
        }

        vctx.strokeStyle = colors.border;
        vctx.lineWidth = 1;
        vctx.beginPath();
        vctx.moveTo(vW - 0.5, 0);
        vctx.lineTo(vW - 0.5, vH);
        vctx.stroke();
      }
    };

    const schedule = () => {
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(draw);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      cursorRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      schedule();
    };
    const onPointerLeave = () => {
      cursorRef.current = null;
      schedule();
    };

    const unsubViewport = studio.onViewportChange(schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerleave", onPointerLeave);
    schedule();

    return () => {
      unsubViewport();
      ro.disconnect();
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerleave", onPointerLeave);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [hostRef, targetId, logicalWidth, logicalHeight, displayUnit, theme]);

  return (
    <div className="ruler-overlay pointer-events-none absolute inset-0 z-10 select-none" aria-hidden="true">
      {/* Corner unit badge */}
      <div
        className="absolute top-0 left-0 flex items-center justify-center border-r border-b border-border bg-card font-mono text-[9px] font-semibold uppercase tracking-tight text-muted-foreground"
        style={{ width: RULER_SIZE, height: RULER_SIZE }}
      >
        {displayUnit}
      </div>
      {/* Horizontal ruler */}
      <canvas
        ref={topCanvasRef}
        className="absolute top-0"
        style={{ left: RULER_SIZE, height: RULER_SIZE }}
      />
      {/* Vertical ruler */}
      <canvas
        ref={leftCanvasRef}
        className="absolute left-0"
        style={{ top: RULER_SIZE, width: RULER_SIZE }}
      />
    </div>
  );
});
