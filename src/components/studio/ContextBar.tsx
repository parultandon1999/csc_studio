import { useEffect, useState } from "react";
import { Lock, Unlock, Settings, Paintbrush, SlidersHorizontal, Sparkles } from "lucide-react";
import { studio } from "@/lib/studio/engine";
import { BACKDROPS, CROP_ASPECTS, formatSize, fromPx, toPx, type InputUnit } from "@/lib/studio/presets";
import { GUIDE_PRESET_LIST } from "@/lib/studio/guide-presets";
import { useStudio } from "@/lib/studio/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";

export function ContextBar() {
  const tool = useStudio((s) => s.tool);
  const lockAspect = useStudio((s) => s.lockAspect);
  const brushMode = useStudio((s) => s.brushMode);
  const brushSize = useStudio((s) => s.brushSize);
  const showGuide = useStudio((s) => s.showGuide);
  const guideOpacity = useStudio((s) => s.guideOpacity);
  const guidePreset = useStudio((s) => s.guidePreset);
  const snapToGuide = useStudio((s) => s.snapToGuide);
  const faceDetectionEnabled = useStudio((s) => s.faceDetectionEnabled);
  const layers = useStudio((s) => s.layers);
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const selected = useStudio((s) => s.layers.find((l) => l.id === s.selectedId));
  const bgTolerance = useStudio((s) => s.bgTolerance);
  const bgMaskBrushMode = useStudio((s) => s.bgMaskBrushMode);
  const marqueeActive = useStudio((s) => s.marqueeActive);
  const unitMode = useStudio((s) => s.unitMode);
  const selectedId = useStudio((s) => s.selectedId);
  const recentColors = useStudio((s) => s.recentColors);
  const [brushSizePopoverOpen, setBrushSizePopoverOpen] = useState(false);
  const [marqueeFillColor, setMarqueeFillColor] = useState("#ffffff");

  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-border bg-card/95 px-2 text-[11px] backdrop-blur-sm md:px-3">
      <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden">
        <span className="hidden shrink-0 whitespace-nowrap rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:inline">
          {titleFor(tool)}
        </span>
        {tool === "select" && (
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {layers.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void studio.magicAutoProcess()}
                  title="Magic: auto-detects portraits & documents and optimizes everything"
                  className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 active:scale-[0.98]"
                >
                  <Sparkles className="size-3" /> Magic
                </button>
                <div className="h-4 w-px shrink-0 bg-border" />
              </>
            )}
            <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
              <button
                type="button"
                onClick={() => studio.centerActive()}
                className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
              >
                Center
              </button>
              <button
                type="button"
                onClick={() => studio.fitActive("contain")}
                className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={() => studio.fitActive("cover")}
                className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
              >
                Fill
              </button>
            </div>
            {showGuide && selected && (
              <>
                <div className="h-4 w-px shrink-0 bg-border" />
                <button
                  type="button"
                  onClick={() => studio.autoPositionInGuide()}
                  className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Align
                </button>
                <select
                  value={guidePreset}
                  onChange={(e) => {
                    studio.guidePreset = e.target.value as any;
                    studio.drawOverlay();
                    studio.sync();
                  }}
                  title="Guide standard"
                  className="studio-select h-6 shrink-0 rounded-md border border-input bg-background px-1.5 text-[11px] font-medium"
                >
                  {GUIDE_PRESET_LIST.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
                <div className="flex shrink-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5">
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={guideOpacity}
                    title={`Guide opacity: ${guideOpacity}%`}
                    className="studio-range w-14"
                    onChange={(e) => {
                      studio.guideOpacity = Number(e.target.value);
                      studio.drawOverlay();
                      studio.sync();
                    }}
                  />
                  <span className="w-7 shrink-0 whitespace-nowrap text-right font-mono text-[10px] text-muted-foreground">{guideOpacity}%</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const newValue = !snapToGuide;
                    studio.snapToGuide = newValue;
                    useStudio.getState().patch({ snapToGuide: newValue });
                  }}
                  title="Snap to guide when dragging layers"
                  className={cn(
                    "h-6 shrink-0 whitespace-nowrap rounded-md border px-2 text-[11px] font-medium transition-colors",
                    snapToGuide
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  Snap
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const newValue = !faceDetectionEnabled;
                    studio.faceDetectionEnabled = newValue;
                    useStudio.getState().patch({ faceDetectionEnabled: newValue });
                  }}
                  title="Toggle AI face detection"
                  className={cn(
                    "h-6 shrink-0 whitespace-nowrap rounded-md border px-2 text-[11px] font-medium transition-colors",
                    faceDetectionEnabled
                      ? "border-success/50 bg-success/15 text-success"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  AI
                </button>
                {faceDetectionEnabled && layers.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => await studio.detectFaceInAllLayers()}
                    title="Run face detection on all visible layers"
                    className="h-6 shrink-0 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    Scan all
                  </button>
                )}
              </>
            )}
            <div className="h-4 w-px shrink-0 bg-border" />
            <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
              <button
                type="button"
                onClick={() => void studio.flipActive("h")}
                className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
              >
                Flip
              </button>
              <button
                type="button"
                onClick={() => void studio.rotateActive90()}
                className="h-5 rounded px-1.5 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
              >
                90°
              </button>
            </div>
            {selected && (
              <>
                <div className="h-4 w-px shrink-0 bg-border" />
                <span className="hidden shrink-0 whitespace-nowrap font-mono text-[10px] text-muted-foreground xl:inline">
                  {formatSize(selected.w, selected.h, unitMode)}
                </span>
                <SizeInputs
                  w={selected.w}
                  h={selected.h}
                  lockAspect={lockAspect}
                  onCommit={(nw, nh) => studio.setLayerSize(nw, nh, lockAspect)}
                />
              </>
            )}
            <button
              type="button"
              onClick={() => studio.setLockAspect(!lockAspect)}
              title={lockAspect ? "Aspect ratio locked" : "Free aspect"}
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors",
                lockAspect
                  ? "border-primary/40 bg-accent text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {lockAspect ? <Lock className="size-3" /> : <Unlock className="size-3" />}
            </button>
            <div className="hidden h-4 w-px shrink-0 bg-border 2xl:block" />
            <div className="hidden shrink-0 items-center rounded-md bg-muted/60 p-0.5 2xl:flex" title="Quick preset favorites">
              {(
                [
                  ["passport_in", "Passport"],
                  ["ssc_upsc", "SSC"],
                  ["signature", "Sign"],
                  ["pvc_id", "PVC"],
                ] as const
              ).map(([pid, label]) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => studio.setPreset(pid)}
                  className="h-5 rounded px-1.5 text-[10.5px] font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground hover:shadow-xs"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {tool === "crop" && (
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            <Button size="sm" variant="success" onClick={() => studio.applyCrop()}>
              Apply crop
            </Button>
            <Button size="sm" variant="secondary" onClick={() => studio.resetCrop()}>
              Reset box
            </Button>
            <div className="flex shrink-0 items-center gap-1">
              {CROP_ASPECTS.map((a) => (
                <Button
                  key={a.id}
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    useStudio.getState().patch({ cropAspectId: a.id });
                    studio.setCropAspect(a.ratio);
                  }}
                >
                  {a.label}
                </Button>
              ))}
            </div>
            <CropSizeInputs lockAspect={lockAspect} />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => studio.setLockAspect(!lockAspect)}
            >
              {lockAspect ? <Lock className="size-3" /> : <Unlock className="size-3" />}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => studio.setTool("select")}>
              Cancel
            </Button>
            {showGuide && (
              <>
                <div className="h-5 w-px shrink-0 bg-border" />
                <select
                  value={guidePreset}
                  onChange={(e) => {
                    studio.guidePreset = e.target.value as typeof guidePreset;
                    studio.drawOverlay();
                    useStudio.getState().patch({ guidePreset: studio.guidePreset });
                  }}
                  title="Guide standard"
                  className="studio-select h-7 rounded-md border border-input bg-background px-2 text-2xs font-medium"
                >
                  {GUIDE_PRESET_LIST.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={guideOpacity}
                  title={`Guide opacity: ${guideOpacity}%`}
                  className="studio-range w-16"
                  onChange={(e) => {
                    studio.guideOpacity = Number(e.target.value);
                    studio.drawOverlay();
                    useStudio.getState().patch({ guideOpacity: Number(e.target.value) });
                  }}
                />
              </>
            )}
          </div>
        )}
        {tool === "canvas" && (
          <div className="flex shrink-0 flex-nowrap items-center gap-2">
            <SizeInputs
              w={canvasW}
              h={canvasH}
              lockAspect={lockAspect}
              onCommit={(nw, nh) => studio.setCanvasSize(nw, nh)}
              label
            />
            <span className="shrink-0 whitespace-nowrap font-mono text-2xs text-muted-foreground">{formatSize(canvasW, canvasH, unitMode)}</span>
            <Button size="sm" variant="secondary" onClick={() => studio.centerAll()}>
              Center photos
            </Button>
            <Button size="sm" variant="secondary" onClick={() => studio.setPreset("passport_in")}>
              Passport 3.5×4.5
            </Button>
            <Button size="sm" variant="secondary" onClick={() => studio.setPreset("passport_us")}>
              Visa 2×2
            </Button>
            <Button size="sm" variant="success" onClick={() => studio.setTool("select")} title="Press Enter to finish">
              Done
            </Button>
            <Button size="sm" variant="ghost" onClick={() => studio.setTool("select")}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => studio.setLockAspect(!lockAspect)}
              title={lockAspect ? "Aspect ratio locked" : "Free aspect"}
            >
              {lockAspect ? <Lock className="size-3" /> : <Unlock className="size-3" />}
            </Button>
          </div>
        )}
        {tool === "brush" && (
          <div className="flex shrink-0 flex-nowrap items-center gap-2">
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant={brushMode === "paint" ? "default" : "secondary"}
                onClick={() => studio.setBrush("paint")}
                title="Paint mode"
              >
                Paint
              </Button>
              <Button
                size="sm"
                variant={brushMode === "eraser" ? "default" : "secondary"}
                onClick={() => studio.setBrush("eraser")}
                title="Eraser mode"
              >
                Erase
              </Button>
              <Button
                size="sm"
                variant={brushMode === "blur" ? "default" : "secondary"}
                onClick={() => studio.setBrush("blur")}
                title="Blur mode"
              >
                Blur
              </Button>
              <Button
                size="sm"
                variant={brushMode === "sharpen" ? "default" : "secondary"}
                onClick={() => studio.setBrush("sharpen")}
                title="Sharpen mode"
              >
                Sharpen
              </Button>
              <Button
                size="sm"
                variant={brushMode === "dodge" ? "default" : "secondary"}
                onClick={() => studio.setBrush("dodge")}
                title="Dodge (lighten)"
              >
                Dodge
              </Button>
              <Button
                size="sm"
                variant={brushMode === "burn" ? "default" : "secondary"}
                onClick={() => studio.setBrush("burn")}
                title="Burn (darken)"
              >
                Burn
              </Button>
            </div>
            <div className="h-5 w-px shrink-0 bg-border" />
            <Popover.Root open={brushSizePopoverOpen} onOpenChange={setBrushSizePopoverOpen}>
              <Popover.Trigger asChild>
                <Button
                  size="sm"
                  variant="secondary"
                  title={`Brush size: ${brushSize}px`}
                >
                  <SlidersHorizontal className="mr-1.5 size-3.5" />
                  {brushSize}px
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  className="z-50 w-60 rounded-xl border border-border bg-card p-3.5 shadow-xl"
                  sideOffset={6}
                  align="start"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">Brush size</span>
                      <span className="font-mono font-semibold text-primary">{brushSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={120}
                      value={brushSize}
                      className="studio-range w-full"
                      onChange={(e) => studio.setBrush(undefined, Number(e.target.value))}
                    />
                    <div className="grid grid-cols-6 gap-1">
                      {[6, 12, 20, 36, 60, 90].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => studio.setBrush(undefined, sz)}
                          className={cn(
                            "rounded border py-1 font-mono text-2xs transition-colors",
                            brushSize === sz
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-muted hover:bg-muted/80",
                          )}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <BrushAdvancedSettings />
            <Button size="sm" variant="ghost" onClick={() => studio.clearStrokes()}>
              Clear strokes
            </Button>
            {showGuide && (
              <>
                <div className="h-5 w-px shrink-0 bg-border" />
                <select
                  value={guidePreset}
                  onChange={(e) => {
                    studio.guidePreset = e.target.value as typeof guidePreset;
                    studio.drawOverlay();
                    useStudio.getState().patch({ guidePreset: studio.guidePreset });
                  }}
                  title="Guide standard"
                  className="studio-select h-7 rounded-md border border-input bg-background px-2 text-2xs font-medium"
                >
                  {GUIDE_PRESET_LIST.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}
        {(tool === "marquee-rect" || tool === "marquee-ellipse") && (
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            <Button size="sm" disabled={!marqueeActive} onClick={() => void studio.cropLayerToMarquee()}>
              Crop photo
            </Button>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="secondary"
                disabled={!marqueeActive}
                onClick={() => studio.fillMarquee(marqueeFillColor)}
              >
                <span
                  className="size-3 rounded-full border border-border"
                  style={{ background: marqueeFillColor }}
                />
                Fill
              </Button>
              <input
                type="color"
                value={marqueeFillColor}
                onChange={(e) => setMarqueeFillColor(e.target.value)}
                title="Marquee fill color"
                aria-label="Marquee fill color"
                className="size-7 cursor-pointer rounded-md border border-input bg-background p-0.5"
              />
            </div>
            <Button size="sm" variant="ghost" onClick={() => studio.clearMarquee()}>
              Deselect
            </Button>
          </div>
        )}
        {tool === "bg" && (
          <div className="flex shrink-0 flex-nowrap items-center gap-2">
            <span className="max-w-36 shrink-0 truncate whitespace-nowrap text-2xs text-muted-foreground sm:max-w-52">
              {selected ? `Active: ${selected.filename}` : "Select a photo first"}
            </span>
            <Button size="sm" disabled={!selectedId} onClick={() => void studio.removeBackground()}>
              Remove background
            </Button>
            <div className="flex shrink-0 items-center gap-1">
              {BACKDROPS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  title={b.label}
                  disabled={!selectedId}
                  onClick={() => studio.setBackdrop(b.hex)}
                  className="size-5 rounded-full border border-border disabled:opacity-40"
                  style={{ 
                    background: b.hex === "transparent" 
                      ? "linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)"
                      : b.hex,
                    backgroundSize: b.hex === "transparent" ? "8px 8px" : "auto",
                    backgroundPosition: b.hex === "transparent" ? "0 0, 0 4px, 4px -4px, -4px 0px" : "0 0"
                  }}
                />
              ))}
            </div>
            <label className="flex items-center gap-1 text-2xs text-muted-foreground" title="Custom color">
              <input
                type="color"
                disabled={!selectedId}
                className="size-6 cursor-pointer rounded border border-border disabled:opacity-40"
                onChange={(e) => studio.setBackdrop(e.target.value)}
              />
            </label>
            {recentColors.length > 0 && (
              <div className="flex shrink-0 items-center gap-1">
                <span className="shrink-0 whitespace-nowrap text-2xs text-muted-foreground">Recent</span>
                {recentColors.slice(0, 5).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    disabled={!selectedId}
                    onClick={() => studio.setBackdrop(hex)}
                    className="size-5 rounded-full border border-border disabled:opacity-40"
                    style={{ background: hex }}
                  />
                ))}
              </div>
            )}
            <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-muted-foreground">
              Tolerance
              <input
                type="range"
                min={10}
                max={80}
                value={bgTolerance}
                className="studio-range w-20"
                onChange={(e) => studio.setTolerance(Number(e.target.value))}
              />
            </label>
            <div className="h-4 w-px shrink-0 bg-border" />
            <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5" title="Refine background cutout mask directly with brush">
              {(
                [
                  ["none", "Move"],
                  ["keep", "Keep"],
                  ["erase", "Erase"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  disabled={!selectedId}
                  onClick={() => studio.setBgMaskBrushMode(m)}
                  className={cn(
                    "h-5 rounded px-1.5 text-[10.5px] font-medium transition-colors disabled:opacity-40",
                    bgMaskBrushMode === m
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" disabled={!selectedId} onClick={() => void studio.restoreBg()}>
              Restore
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function titleFor(tool: string) {
  switch (tool) {
    case "select":
      return "Select / transform";
    case "crop":
      return "Crop canvas";
    case "canvas":
      return "Preset boundary";
    case "brush":
      return "Retouch";
    case "marquee-rect":
      return "Rectangular marquee";
    case "marquee-ellipse":
      return "Elliptical marquee";
    case "bg":
      return "Background studio";
    default:
      return "Ready";
  }
}

const UNIT_OPTIONS: Array<{ id: InputUnit; label: string }> = [
  { id: "px", label: "px" },
  { id: "mm", label: "mm" },
  { id: "cm", label: "cm" },
  { id: "in", label: "in" },
];

function resolveInputUnit(unitMode: string): InputUnit {
  const part = unitMode.includes("_") ? unitMode.split("_")[1] : unitMode;
  if (part === "mm" || part === "cm" || part === "in" || part === "px") return part;
  return "px";
}

function SizeInputs({
  w,
  h,
  lockAspect,
  onCommit,
  label,
}: {
  w: number;
  h: number;
  lockAspect: boolean;
  onCommit: (w: number, h: number) => void;
  label?: boolean;
}) {
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const unitMode = useStudio((s) => s.unitMode);
  const globalUnit = resolveInputUnit(unitMode);
  const [unit, setUnit] = useState<InputUnit>(globalUnit);
  const [editing, setEditing] = useState<"w" | "h" | null>(null);
  const [wVal, setWVal] = useState(formatInput(fromPx(w, globalUnit)));
  const [hVal, setHVal] = useState(formatInput(fromPx(h, globalUnit)));

  useEffect(() => {
    setUnit(globalUnit);
  }, [globalUnit]);

  useEffect(() => {
    if (editing !== "w") setWVal(formatInput(fromPx(w, unit)));
    if (editing !== "h") setHVal(formatInput(fromPx(h, unit)));
  }, [w, h, unit, editing]);

  const minPxW = Math.max(12, Math.ceil(canvasW * 0.01));
  const minPxH = Math.max(12, Math.ceil(canvasH * 0.01));
  const maxPxW = canvasW * 5;
  const maxPxH = canvasH * 5;
  const aspect = h > 0 ? w / h : 1;

  const commitDimension = (dim: "w" | "h", raw: string) => {
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val <= 0) {
      setWVal(formatInput(fromPx(w, unit)));
      setHVal(formatInput(fromPx(h, unit)));
      return;
    }
    if (dim === "w") {
      const nextW = Math.round(Math.max(minPxW, Math.min(maxPxW, toPx(val, unit))));
      const nextH = lockAspect ? Math.round(Math.max(minPxH, Math.min(maxPxH, nextW / aspect))) : Math.round(h);
      onCommit(nextW, nextH);
      setWVal(formatInput(fromPx(nextW, unit)));
      setHVal(formatInput(fromPx(nextH, unit)));
    } else {
      const nextH = Math.round(Math.max(minPxH, Math.min(maxPxH, toPx(val, unit))));
      const nextW = lockAspect ? Math.round(Math.max(minPxW, Math.min(maxPxW, nextH * aspect))) : Math.round(w);
      onCommit(nextW, nextH);
      setWVal(formatInput(fromPx(nextW, unit)));
      setHVal(formatInput(fromPx(nextH, unit)));
    }
  };

  const handleChange = (dim: "w" | "h", value: string) => {
    if (dim === "w") setWVal(value);
    else setHVal(value);

    const parsed = parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    if (dim === "w") {
      const px = toPx(parsed, unit);
      if (px >= minPxW && px <= maxPxW) {
        const nextW = Math.round(px);
        const nextH = lockAspect ? Math.round(Math.max(minPxH, Math.min(maxPxH, nextW / aspect))) : Math.round(h);
        setHVal(formatInput(fromPx(nextH, unit)));
        onCommit(nextW, nextH);
      }
    } else {
      const px = toPx(parsed, unit);
      if (px >= minPxH && px <= maxPxH) {
        const nextH = Math.round(px);
        const nextW = lockAspect ? Math.round(Math.max(minPxW, Math.min(maxPxW, nextH * aspect))) : Math.round(w);
        setWVal(formatInput(fromPx(nextW, unit)));
        onCommit(nextW, nextH);
      }
    }
  };

  const minW = fromPx(minPxW, unit);
  const minH = fromPx(minPxH, unit);
  const maxW = fromPx(maxPxW, unit);
  const maxH = fromPx(maxPxH, unit);

  return (
    <div className="flex shrink-0 items-center gap-1">
      {label && <span className="text-muted-foreground">Size</span>}
      <input
        type="number"
        inputMode="decimal"
        step={unit === "px" ? 1 : 0.1}
        min={minW}
        max={maxW}
        className="h-6 w-14 rounded-md border border-input bg-background px-1.5 py-0 font-mono text-[11px]"
        value={wVal}
        onFocus={() => setEditing("w")}
        onBlur={(e) => {
          setEditing(null);
          commitDimension("w", e.target.value);
        }}
        onChange={(e) => handleChange("w", e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setWVal(formatInput(fromPx(w, unit)));
            e.currentTarget.blur();
          }
        }}
        title={`Width: ${Math.round(minW)} - ${Math.round(maxW)} ${unit}`}
        aria-label="Width"
      />
      <span className="text-muted-foreground">×</span>
      <input
        type="number"
        inputMode="decimal"
        step={unit === "px" ? 1 : 0.1}
        min={minH}
        max={maxH}
        className="h-6 w-14 rounded-md border border-input bg-background px-1.5 py-0 font-mono text-[11px]"
        value={hVal}
        onFocus={() => setEditing("h")}
        onBlur={(e) => {
          setEditing(null);
          commitDimension("h", e.target.value);
        }}
        onChange={(e) => handleChange("h", e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setHVal(formatInput(fromPx(h, unit)));
            e.currentTarget.blur();
          }
        }}
        title={`Height: ${Math.round(minH)} - ${Math.round(maxH)} ${unit}${lockAspect ? " (aspect locked)" : ""}`}
        aria-label="Height"
      />
      <select
        value={unit}
        onChange={(e) => setUnit(e.target.value as InputUnit)}
        className="studio-select h-6 rounded-md border border-input bg-background px-1 text-[10px] font-medium"
        aria-label="Unit"
      >
        {UNIT_OPTIONS.map((u) => (
          <option key={u.id} value={u.id}>
            {u.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function CropSizeInputs({ lockAspect }: { lockAspect: boolean }) {
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const cropW = useStudio((s) => s.cropW);
  const cropH = useStudio((s) => s.cropH);
  const unitMode = useStudio((s) => s.unitMode);
  const globalUnit = resolveInputUnit(unitMode);
  const [unit, setUnit] = useState<InputUnit>(globalUnit);
  const [editing, setEditing] = useState<"w" | "h" | null>(null);
  const effectiveW = cropW > 0 ? cropW : canvasW;
  const effectiveH = cropH > 0 ? cropH : canvasH;
  const [wVal, setWVal] = useState(formatInput(fromPx(effectiveW, globalUnit)));
  const [hVal, setHVal] = useState(formatInput(fromPx(effectiveH, globalUnit)));

  useEffect(() => {
    setUnit(globalUnit);
  }, [globalUnit]);

  useEffect(() => {
    if (editing !== "w") setWVal(formatInput(fromPx(effectiveW, unit)));
    if (editing !== "h") setHVal(formatInput(fromPx(effectiveH, unit)));
  }, [effectiveW, effectiveH, unit, editing]);

  const minPxW = Math.max(12, Math.ceil(canvasW * 0.01));
  const minPxH = Math.max(12, Math.ceil(canvasH * 0.01));
  const aspect = effectiveH > 0 ? effectiveW / effectiveH : 1;

  const commitCrop = (dim: "w" | "h", raw: string) => {
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val <= 0) {
      setWVal(formatInput(fromPx(effectiveW, unit)));
      setHVal(formatInput(fromPx(effectiveH, unit)));
      return;
    }
    if (dim === "w") {
      const nextW = Math.round(Math.max(minPxW, Math.min(canvasW, toPx(val, unit))));
      const nextH = lockAspect ? Math.round(Math.max(minPxH, Math.min(canvasH, nextW / aspect))) : Math.round(effectiveH);
      studio.setCropSize(nextW, nextH, lockAspect);
    } else {
      const nextH = Math.round(Math.max(minPxH, Math.min(canvasH, toPx(val, unit))));
      const nextW = lockAspect ? Math.round(Math.max(minPxW, Math.min(canvasW, nextH * aspect))) : Math.round(effectiveW);
      studio.setCropSize(nextW, nextH, false);
    }
  };

  const handleChange = (dim: "w" | "h", value: string) => {
    if (dim === "w") setWVal(value);
    else setHVal(value);

    const parsed = parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    if (dim === "w") {
      const px = toPx(parsed, unit);
      if (px >= minPxW && px <= canvasW) {
        const nextW = Math.round(px);
        const nextH = lockAspect ? Math.round(Math.max(minPxH, Math.min(canvasH, nextW / aspect))) : Math.round(effectiveH);
        setHVal(formatInput(fromPx(nextH, unit)));
        studio.setCropSize(nextW, nextH, lockAspect);
      }
    } else {
      const px = toPx(parsed, unit);
      if (px >= minPxH && px <= canvasH) {
        const nextH = Math.round(px);
        const nextW = lockAspect ? Math.round(Math.max(minPxW, Math.min(canvasW, nextH * aspect))) : Math.round(effectiveW);
        setWVal(formatInput(fromPx(nextW, unit)));
        studio.setCropSize(nextW, nextH, false);
      }
    }
  };

  const maxW = fromPx(canvasW, unit);
  const maxH = fromPx(canvasH, unit);
  const minW = fromPx(minPxW, unit);
  const minH = fromPx(minPxH, unit);

  return (
    <div className="flex shrink-0 items-center gap-1">
      <input
        type="number"
        inputMode="decimal"
        step={unit === "px" ? 1 : 0.1}
        min={minW}
        max={maxW}
        className="h-6 w-14 rounded-md border border-input bg-background px-1.5 py-0 font-mono text-[11px]"
        value={wVal}
        onFocus={() => setEditing("w")}
        onBlur={(e) => {
          setEditing(null);
          commitCrop("w", e.target.value);
        }}
        onChange={(e) => handleChange("w", e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setWVal(formatInput(fromPx(effectiveW, unit)));
            e.currentTarget.blur();
          }
        }}
        title={`Width: ${Math.round(minW)} - ${Math.round(maxW)} ${unit}`}
        aria-label="Crop width"
      />
      <span className="text-muted-foreground">×</span>
      <input
        type="number"
        inputMode="decimal"
        step={unit === "px" ? 1 : 0.1}
        min={minH}
        max={maxH}
        className="h-6 w-14 rounded-md border border-input bg-background px-1.5 py-0 font-mono text-[11px]"
        value={hVal}
        onFocus={() => setEditing("h")}
        onBlur={(e) => {
          setEditing(null);
          commitCrop("h", e.target.value);
        }}
        onChange={(e) => handleChange("h", e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setHVal(formatInput(fromPx(effectiveH, unit)));
            e.currentTarget.blur();
          }
        }}
        title={`Height: ${Math.round(minH)} - ${Math.round(maxH)} ${unit}${lockAspect ? " (aspect locked)" : ""}`}
        aria-label="Crop height"
      />
      <select
        value={unit}
        onChange={(e) => setUnit(e.target.value as InputUnit)}
        className="studio-select h-6 rounded-md border border-input bg-background px-1 text-[10px] font-medium"
        aria-label="Crop unit"
      >
        {UNIT_OPTIONS.map((u) => (
          <option key={u.id} value={u.id}>
            {u.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function formatInput(n: number): string {
  if (Number.isInteger(n) || Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n));
  return n.toFixed(2);
}


function BrushAdvancedSettings() {
  const brushOpacity = useStudio((s) => s.brushOpacity);
  const brushHardness = useStudio((s) => s.brushHardness);
  const brushShape = useStudio((s) => s.brushShape);
  const brushColor = useStudio((s) => s.brushColor);
  const brushFlow = useStudio((s) => s.brushFlow);
  const pressureSensitivity = useStudio((s) => s.pressureSensitivity);
  const brushMode = useStudio((s) => s.brushMode);

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="secondary" title="Advanced brush settings">
          <Settings className="size-3.5" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="z-50 w-80 rounded-lg border border-border bg-card p-4 shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2"
          sideOffset={5}
          align="start"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-border pb-2">
              <Paintbrush className="size-4 text-primary" />
              <h3 className="font-semibold text-sm">Brush Settings</h3>
            </div>

            {brushMode === "paint" && (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-muted-foreground">
                  Brush Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={brushColor}
                    onChange={(e) => studio.setBrush(undefined, undefined, undefined, undefined, undefined, e.target.value)}
                    className="size-10 cursor-pointer rounded border border-border"
                  />
                  <input
                    type="text"
                    value={brushColor}
                    onChange={(e) => studio.setBrush(undefined, undefined, undefined, undefined, undefined, e.target.value)}
                    className="flex-1 rounded-md border border-input bg-background px-2 py-1 font-mono text-xs"
                    placeholder="#ffffff"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Opacity</span>
                <span className="font-mono">{brushOpacity}%</span>
              </label>
              <input
                type="range"
                min={10}
                max={100}
                value={brushOpacity}
                onChange={(e) => studio.setBrush(undefined, undefined, Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Hardness</span>
                <span className="font-mono">{brushHardness}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={brushHardness}
                onChange={(e) => studio.setBrush(undefined, undefined, undefined, Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Flow</span>
                <span className="font-mono">{brushFlow}%</span>
              </label>
              <input
                type="range"
                min={10}
                max={100}
                value={brushFlow}
                onChange={(e) => studio.setBrush(undefined, undefined, undefined, undefined, undefined, undefined, Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-muted-foreground">
                Brush Shape
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => studio.setBrush(undefined, undefined, undefined, undefined, "soft")}
                  className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                    brushShape === "soft"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  Soft
                </button>
                <button
                  onClick={() => studio.setBrush(undefined, undefined, undefined, undefined, "round")}
                  className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                    brushShape === "round"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  Round
                </button>
                <button
                  onClick={() => studio.setBrush(undefined, undefined, undefined, undefined, "square")}
                  className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                    brushShape === "square"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  Square
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between rounded-md border border-border bg-card p-2 transition-colors hover:bg-muted">
                <span className="text-xs font-medium">Pressure Sensitivity</span>
                <input
                  type="checkbox"
                  checked={pressureSensitivity}
                  onChange={(e) => {
                    studio.pressureSensitivity = e.target.checked;
                    useStudio.getState().patch({ pressureSensitivity: e.target.checked });
                  }}
                  className="size-4 accent-primary"
                />
              </label>
            </div>
          </div>
          <Popover.Arrow className="fill-border" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
