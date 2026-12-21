import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Sparkles, Trash2, Unlock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { COLOR_PRESETS, formatSize } from "@/lib/studio/presets";
import { useStudio, type SidebarTab } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

export function RightPanel() {
  const tab = useStudio((s) => s.sidebar);
  const layers = useStudio((s) => s.layers);
  const setTab = (t: SidebarTab) => useStudio.getState().patch({ sidebar: t });

  return (
    <aside className="flex h-full w-full shrink-0 flex-col bg-card lg:w-72 lg:border-l lg:border-border">
      <div className="grid grid-cols-2 border-b border-border text-xs font-medium">
        {(["adjust", "layers"] as SidebarTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              "py-2.5 capitalize transition-colors",
              tab === t
                ? "border-b-2 border-foreground text-foreground"
                : "border-b-2 border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t === "layers" ? `Layers (${layers.length})` : t}
          </button>
        ))}
      </div>
      <div className="thin-scroll flex-1 overflow-y-auto p-4">
        {tab === "adjust" && <AdjustPane />}
        {tab === "layers" && <LayersPane />}
      </div>
    </aside>
  );
}

function AdjustPane() {
  const selected = useStudio((s) => s.layers.find((l) => l.id === s.selectedId));
  const layers = useStudio((s) => s.layers);
  const a = selected?.adjustments;
  if (!a) return <p className="text-xs text-muted-foreground">Select a photo to adjust.</p>;

  const handleReset = () => {
    studio.resetAdjustments();
    toast.success("Adjustments reset", {
      action: {
        label: "Undo",
        onClick: () => void studio.undoAction(),
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">Per-photo</span>
        <button 
          type="button" 
          className="text-xs text-primary hover:text-primary/80" 
          onClick={handleReset}
          title="Reset all adjustments to default"
        >
          Reset
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <Button
          size="sm"
          className="w-full gap-1.5"
          onClick={() => void studio.magicAutoProcess()}
          title="Auto-detects portrait vs document and runs alignment, straightening & optimal enhancement"
        >
          <Sparkles className="size-3.5" />
          Magic Auto
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="w-full gap-1.5"
          onClick={() => studio.smartAutoEnhance()}
          title="Analyzes image brightness, dynamic range, and color cast to auto-correct exposure"
        >
          Auto Enhance
        </Button>
      </div>

      <Field label="Color presets">
        <div className="grid grid-cols-3 gap-1.5">
          {COLOR_PRESETS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant="outline"
              className="text-2xs"
              onClick={() => studio.applyColorPreset({ ...p.adjustments })}
              title={p.label}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Button 
          size="sm" 
          variant="outline" 
          onClick={() => studio.enhancePortrait()}
          title="Applies a balanced portrait preset (brightness, contrast, warmth, slight softening)"
        >
          Portrait lift
        </Button>
        <Button 
          size="sm" 
          variant="outline" 
          onClick={() => studio.cleanDocument()}
          title="Applies high-contrast grayscale adjustment for cleaner scanned documents"
        >
          Doc contrast
        </Button>
      </div>

      <SliderRow label="Brightness" value={a.brightness} min={40} max={180} suffix="%" onChange={(v) => studio.setAdjustment("brightness", v)} />
      <SliderRow label="Contrast" value={a.contrast} min={40} max={180} suffix="%" onChange={(v) => studio.setAdjustment("contrast", v)} />
      <SliderRow label="Saturation" value={a.saturation} min={0} max={200} suffix="%" onChange={(v) => studio.setAdjustment("saturation", v)} />
      <SliderRow label="Skin warmth" value={a.warmth} min={-50} max={50} onChange={(v) => studio.setAdjustment("warmth", v)} />
      <SliderRow label="Smoothing" value={a.smoothing} min={0} max={6} suffix=" px" onChange={(v) => studio.setAdjustment("smoothing", v)} />

      {layers.length > 1 && (
        <Button 
          size="sm" 
          variant="secondary" 
          className="w-full" 
          onClick={() => studio.applyAdjustmentsToAll()}
          title="Copy these adjustments to all other photos"
        >
          Apply to all layers ({layers.length})
        </Button>
      )}

      {selected && (
        <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-2xs text-muted-foreground">
          <div className="font-medium uppercase tracking-wider text-foreground">File info</div>
          <div className="truncate font-mono">{selected.filename}</div>
          <div className="font-mono">{Math.round(selected.w)} × {Math.round(selected.h)} px on canvas</div>
          {selected.effectiveDpi !== undefined && (
            <div
              className={cn(
                "font-medium",
                selected.effectiveDpi >= 300
                  ? "text-success"
                  : selected.effectiveDpi >= 200
                    ? "text-warning"
                    : "text-destructive",
              )}
            >
              {selected.effectiveDpi} DPI ·{" "}
              {selected.effectiveDpi >= 300
                ? "Sharp for print"
                : selected.effectiveDpi >= 200
                  ? "Acceptable quality"
                  : "Low resolution"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function LayersPane() {
  const layers = useStudio((s) => s.layers);
  const selectedId = useStudio((s) => s.selectedId);
  const unitMode = useStudio((s) => s.unitMode);
  if (layers.length === 0) {
    return <p className="text-xs text-muted-foreground">No layers yet.</p>;
  }
  return (
    <div className="space-y-2">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">Stack</span>
        <div className="flex gap-1">
          <Button size="icon-xs" variant="ghost" onClick={() => studio.reorder(1)} title="Move layer up">
            <ChevronUp className="size-3.5" />
          </Button>
          <Button size="icon-xs" variant="ghost" onClick={() => studio.reorder(-1)} title="Move layer down">
            <ChevronDown className="size-3.5" />
          </Button>
          <Button size="icon-xs" variant="ghost" onClick={() => studio.duplicateActive()} title="Duplicate layer (Ctrl+D)">
            +
          </Button>
          <Button size="icon-xs" variant="ghost" onClick={() => studio.deleteActive()} title="Delete layer (Delete)">
            <Trash2 className="size-3.5 text-destructive" />
          </Button>
        </div>
      </div>
      {layers
        .slice()
        .reverse()
        .map((l) => (
          <div
            key={l.id}
            role="button"
            tabIndex={0}
            onClick={() => studio.selectLayer(l.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                studio.selectLayer(l.id);
              }
            }}
            className={cn(
              "flex w-full cursor-pointer items-center gap-2 rounded-lg border p-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
              l.id === selectedId ? "border-primary bg-accent" : "border-border bg-muted/40",
            )}
          >
            <img src={l.thumb} alt="" className="size-9 rounded object-cover" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{l.filename}</div>
              <div className="font-mono text-2xs text-muted-foreground">{formatSize(l.w, l.h, unitMode)}</div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                studio.toggleVisibility(l.id);
              }}
              className="flex size-6 items-center justify-center rounded hover:bg-muted/60"
              title={l.visible ? "Hide layer" : "Show layer"}
            >
              {l.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5 text-muted-foreground" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                studio.toggleLock(l.id);
              }}
              className="flex size-6 items-center justify-center rounded hover:bg-muted/60"
              title={l.locked ? "Unlock layer" : "Lock layer"}
            >
              {l.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5 text-muted-foreground" />}
            </button>
          </div>
        ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  suffix = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span>{label}</span>
        <span className="font-mono font-medium text-primary tabular-nums">
          {value}
          {suffix}
        </span>
      </div>
      <input type="range" min={min} max={max} value={value} className="studio-range" onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}
