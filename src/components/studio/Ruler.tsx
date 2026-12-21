import { memo, useEffect, useRef, useState, type RefObject } from "react";
import * as Popover from "@radix-ui/react-popover";
import { studio } from "@/lib/studio/engine";
import { DPI } from "@/lib/studio/presets";
import { persistUnitMode, useStudio, type UnitMode } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

const RULER_SIZE = 22;

type DisplayUnit = "px" | "mm" | "cm" | "in";

const QUICK_UNITS: Array<{ value: UnitMode; label: string; hint: string }> = [
  { value: "px", label: "PX", hint: "Pixels" },
  { value: "mm", label: "MM", hint: "Millimeters" },
  { value: "cm", label: "CM", hint: "Centimeters" },
  { value: "in", label: "IN", hint: "Inches" },
  { value: "px_mm", label: "PX+MM", hint: "Dual" },
  { value: "px_cm", label: "PX+CM", hint: "Dual" },
  { value: "px_in", label: "PX+IN", hint: "Dual" },
];

function resolveDisplayUnit(unitMode: string): DisplayUnit {
  const part = unitMode.includes("_") ? unitMode.split("_")[1] : unitMode;
  if (part === "mm" || part === "cm" || part === "in" || part === "px") return part;
  return "px";
}

function smartMinorDivs(unit: DisplayUnit, majorPx: number, majorStep: number): number {
  if (unit === "in") {
    if (majorPx >= 96) return 8; // 1/8 inch ticks
    if (majorPx >= 52) return 4; // 1/4 inch ticks
    return 2;
  }
  if (unit === "cm") {
    if (majorStep === 1 && majorPx >= 56) return 10; // exact 1mm sub-ticks!
    if (majorPx >= 48) return 5;
    return 2;
  }
  if (unit === "mm") {
    if (majorStep === 10 && majorPx >= 56) return 10;
    if (majorPx >= 48) return 5;
    return 2;
  }
  // px
  if (majorStep >= 100 && majorPx >= 64) return 10;
  if (majorStep >= 10 && majorPx >= 40) return 5;
  return 2;
}

function formatCoordValue(val: number, unit: DisplayUnit): string {
  switch (unit) {
    case "in":
      return val.toFixed(2);
    case "cm":
      return val.toFixed(2);
    case "mm":
      return val.toFixed(1);
    case "px":
    default:
      return String(Math.round(val));
  }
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
  const coordRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [unitOpen, setUnitOpen] = useState(false);

  const unitMode = useStudio((s) => s.unitMode);
  const theme = useStudio((s) => s.theme);
  const selectedLayer = useStudio((s) =>
    targetId === "main-canvas" ? s.layers.find((l) => l.id === s.selectedId) : undefined,
  );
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
        candidates.find((c) => c * unitToScreenX >= 58) ?? candidates[candidates.length - 1];
      const majorStepY =
        candidates.find((c) => c * unitToScreenY >= 58) ?? candidates[candidates.length - 1];
      const minorDivsX = smartMinorDivs(displayUnit, majorStepX * unitToScreenX, majorStepX);
      const minorDivsY = smartMinorDivs(displayUnit, majorStepY * unitToScreenY, majorStepY);
      const minorStepX = majorStepX / minorDivsX;
      const minorStepY = majorStepY / minorDivsY;

      const logicalSpanUnitX = logicalWidth / ppu;
      const logicalSpanUnitY = logicalHeight / ppu;
      const originX = targetRect.left - hostRect.left - RULER_SIZE;
      const originY = targetRect.top - hostRect.top - RULER_SIZE;

      // Update live coordinate readout pill directly (zero React re-renders)
      const coordEl = coordRef.current;
      if (coordEl) {
        if (cursorRef.current) {
          const ux = (cursorRef.current.x - RULER_SIZE - originX) / Math.max(0.0001, unitToScreenX);
          const uy = (cursorRef.current.y - RULER_SIZE - originY) / Math.max(0.0001, unitToScreenY);
          coordEl.textContent = `${formatCoordValue(ux, displayUnit)} , ${formatCoordValue(uy, displayUnit)} ${displayUnit}`;
          coordEl.style.opacity = "1";
        } else {
          coordEl.style.opacity = "0";
        }
      }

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

        // Highlight active selected photo span on ruler
        if (selectedLayer) {
          const lx0 = originX + selectedLayer.x * screenPxPerLogicalX;
          const lx1 = originX + (selectedLayer.x + selectedLayer.w) * screenPxPerLogicalX;
          const s0 = Math.max(0, lx0);
          const s1 = Math.min(hW, lx1);
          if (s1 > s0) {
            hctx.fillStyle = theme === "dark" ? "rgba(59, 130, 246, 0.24)" : "rgba(37, 99, 235, 0.16)";
            hctx.fillRect(s0, hH - 3, s1 - s0, 3);
          }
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
          const isMajor = Math.abs(idx % minorDivsX) === 0;
          const inCanvas = u >= -0.0001 && u <= logicalSpanUnitX + 0.0001;

          hctx.strokeStyle = isMajor
            ? inCanvas
              ? colors.textStrong
              : colors.text
            : colors.border;
          hctx.lineWidth = 1;
          const tickH = isMajor ? 10 : minorDivsX >= 8 && Math.abs(idx % (minorDivsX / 2)) === 0 ? 7.5 : idx % 2 === 0 ? 5.5 : 3.5;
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

        if (selectedLayer) {
          const ly0 = originY + selectedLayer.y * screenPxPerLogicalY;
          const ly1 = originY + (selectedLayer.y + selectedLayer.h) * screenPxPerLogicalY;
          const s0 = Math.max(0, ly0);
          const s1 = Math.min(vH, ly1);
          if (s1 > s0) {
            vctx.fillStyle = theme === "dark" ? "rgba(59, 130, 246, 0.24)" : "rgba(37, 99, 235, 0.16)";
            vctx.fillRect(vW - 3, s0, 3, s1 - s0);
          }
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
          const isMajor = Math.abs(idx % minorDivsY) === 0;
          const inCanvas = u >= -0.0001 && u <= logicalSpanUnitY + 0.0001;

          vctx.strokeStyle = isMajor
            ? inCanvas
              ? colors.textStrong
              : colors.text
            : colors.border;
          vctx.lineWidth = 1;
          const tickW = isMajor ? 10 : minorDivsY >= 8 && Math.abs(idx % (minorDivsY / 2)) === 0 ? 7.5 : idx % 2 === 0 ? 5.5 : 3.5;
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
  }, [hostRef, targetId, logicalWidth, logicalHeight, displayUnit, theme, selectedLayer]);

  const selectUnit = (mode: UnitMode) => {
    persistUnitMode(mode);
    setUnitOpen(false);
  };

  const physicalLabel = `${formatCoordValue(logicalWidth / pxPerUnit(displayUnit), displayUnit)} × ${formatCoordValue(logicalHeight / pxPerUnit(displayUnit), displayUnit)} ${displayUnit}`;

  return (
    <div className="ruler-overlay pointer-events-none absolute inset-0 z-10 select-none">
      {/* Interactive corner unit switcher badge */}
      <Popover.Root open={unitOpen} onOpenChange={setUnitOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            title={`Unit: ${unitMode.replace("_", "+").toUpperCase()} (${physicalLabel} @ ${DPI} DPI) — Click to switch`}
            aria-label="Switch ruler units"
            className="pointer-events-auto absolute top-0 left-0 flex items-center justify-center border-r border-b border-border bg-card font-mono text-[9px] font-semibold uppercase tracking-tight text-foreground transition-colors hover:bg-accent hover:text-primary"
            style={{ width: RULER_SIZE, height: RULER_SIZE }}
          >
            {displayUnit}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={4}
            className="z-50 w-44 rounded-xl border border-border bg-card p-1.5 shadow-[var(--shadow-floating)]"
          >
            <div className="px-2 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Scale Unit · {DPI} DPI
            </div>
            <div className="grid grid-cols-2 gap-1">
              {QUICK_UNITS.map((u) => (
                <button
                  key={u.value}
                  type="button"
                  onClick={() => selectUnit(u.value)}
                  className={cn(
                    "flex flex-col items-start rounded-lg px-2 py-1.5 text-left transition-colors",
                    unitMode === u.value
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted",
                    u.value === "px_in" && "col-span-2",
                  )}
                >
                  <span className="font-mono text-[10px] font-semibold">{u.label}</span>
                  <span
                    className={cn(
                      "text-[9px]",
                      unitMode === u.value ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {u.hint}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-1.5 border-t border-border px-2 pt-1.5 pb-0.5 font-mono text-[9.5px] text-muted-foreground">
              {physicalLabel}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* Live cursor coordinate readout */}
      <div
        ref={coordRef}
        style={{ opacity: 0, left: RULER_SIZE + 6, top: RULER_SIZE + 6 }}
        className="pointer-events-none absolute hidden rounded-md border border-border/80 bg-card/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground shadow-xs backdrop-blur-sm transition-opacity duration-100 sm:block"
      />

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
