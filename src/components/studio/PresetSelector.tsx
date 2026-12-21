import { Check, Plus, Ruler, Trash2 } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { toast } from "sonner";
import { useStudio } from "@/lib/studio/store";
import { PRESET_LIST } from "@/lib/studio/presets";
import { studio } from "@/lib/studio/engine";
import type { CustomPreset, PresetId } from "@/lib/studio/types";
import { cn } from "@/lib/utils";

const cmToInches = (cm: number): string => (cm / 2.54).toFixed(2);

const formatSizeInches = (w: number, h: number): string => {
  const wIn = (w / 300).toFixed(2);
  const hIn = (h / 300).toFixed(2);
  return `${wIn}×${hIn}"`;
};

export function PresetSelector() {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [category, setCategory] = useState<"all" | "id" | "portal" | "visa" | "doc">("all");
  const presetId = useStudio((s) => s.presetId);
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const customPresetW = useStudio((s) => s.customPresetW);
  const customPresetH = useStudio((s) => s.customPresetH);
  const customPresets = useStudio((s) => s.customPresets);

  const hasCustom = customPresetW > 0 && customPresetH > 0;
  const currentPreset = PRESET_LIST.find((p) => p.id === presetId);
  const displaySize = formatSizeInches(canvasW, canvasH);
  const buttonLabel = currentPreset?.short || (presetId === "custom" ? "Custom" : "Size");

  const applyCustomSize = (w: number, h: number) => {
    studio.pushUndo();
    studio.presetId = "custom";
    studio.canvasW = w;
    studio.canvasH = h;
    studio.applyCanvasSize(w, h, false);
    studio.resetCrop();
    studio.renderAll();
    studio.sync();
    setOpen(false);
  };

  const handlePresetSelect = (id: PresetId | "custom") => {
    if (id !== "custom") {
      studio.setPreset(id as PresetId);
      setOpen(false);
    } else if (hasCustom) {
      applyCustomSize(customPresetW, customPresetH);
    }
  };

  const handleSaveCustom = () => {
    const trimmed = newName.trim() || `${Math.round(canvasW)}×${Math.round(canvasH)} px`;
    const entry: CustomPreset = {
      id: `cp_${Date.now().toString(36)}`,
      name: trimmed,
      w: Math.round(canvasW),
      h: Math.round(canvasH),
    };
    const next = [entry, ...customPresets].slice(0, 12);
    useStudio.getState().patch({ customPresets: next });
    setNewName("");
    toast.success(`Saved preset "${trimmed}"`);
  };

  const handleDeleteCustom = (id: string) => {
    const next = customPresets.filter((c) => c.id !== id);
    useStudio.getState().patch({ customPresets: next });
    toast.message("Preset removed");
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          title="Standard & Saved Presets"
          className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted"
        >
          <Ruler className="size-3 text-muted-foreground" />
          <span className="hidden sm:inline">{buttonLabel}</span>
          <span className="hidden font-mono text-[10px] text-muted-foreground lg:inline">
            {displaySize}
          </span>
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="z-50 w-[320px] rounded-xl border border-border bg-card shadow-[var(--shadow-floating)]"
        >
          <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2.5">
            <Ruler className="size-3.5 text-foreground" />
            <div className="flex-1">
              <h3 className="text-xs font-semibold text-foreground">Photo Presets</h3>
              <p className="text-2xs text-muted-foreground">Select or save custom dimensions</p>
            </div>
          </div>

          <div className="flex gap-1 border-b border-border px-2 py-1.5">
            {(
              [
                ["all", "All"],
                ["id", "ID"],
                ["portal", "Portal"],
                ["visa", "Visa"],
                ["doc", "Doc"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors",
                  category === id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="thin-scroll max-h-[320px] overflow-y-auto p-2">
            {PRESET_LIST.filter((p) => category === "all" || p.category === category).map((preset) => {
              const wInches = cmToInches(preset.cmW);
              const hInches = cmToInches(preset.cmH);

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetSelect(preset.id)}
                  className={cn(
                    "w-full rounded-lg p-2 text-left transition-colors",
                    presetId === preset.id ? "bg-accent" : "hover:bg-muted",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="text-xs font-semibold text-foreground">{preset.name}</div>
                        {preset.kbLimit && (
                          <span className="rounded bg-primary/10 px-1 py-px font-mono text-[9px] font-semibold text-primary">
                            &lt;{preset.kbLimit}KB
                          </span>
                        )}
                        {presetId === preset.id && <Check className="size-3.5 shrink-0 text-ring" />}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">{preset.note}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[11px] font-medium text-foreground">
                        {wInches}×{hInches}"
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {preset.w}×{preset.h}px
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            {hasCustom && (
              <button
                type="button"
                onClick={() => handlePresetSelect("custom")}
                className={cn(
                  "mt-1 w-full rounded-lg border border-dashed border-border p-2.5 text-left transition-colors",
                  presetId === "custom" ? "bg-accent" : "hover:bg-muted",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">Last Resized Canvas</div>
                    <div className="text-2xs text-muted-foreground">Quick recall</div>
                  </div>
                  <div className="font-mono text-2xs text-muted-foreground">
                    {customPresetW}×{customPresetH}px
                  </div>
                </div>
              </button>
            )}

            {customPresets.length > 0 && (
              <>
                <div className="my-2 border-t border-border" />
                <div className="px-2 pb-1 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Saved Presets
                </div>
                <div className="space-y-1">
                  {customPresets.map((cp) => (
                    <div
                      key={cp.id}
                      className="group flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-muted"
                    >
                      <button
                        type="button"
                        onClick={() => applyCustomSize(cp.w, cp.h)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate text-xs font-medium text-foreground">{cp.name}</span>
                        <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                          {cp.w}×{cp.h}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustom(cp.id)}
                        title="Delete saved preset"
                        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Save current size as named custom preset */}
          <div className="border-t border-border bg-muted/30 p-2.5">
            <div className="flex gap-1.5">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveCustom();
                }}
                placeholder="Save current size as..."
                className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-xs focus:border-ring focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveCustom}
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                <Plus className="size-3.5" />
                Save
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between text-2xs">
              <span className="text-muted-foreground">Current:</span>
              <span className="font-mono font-semibold text-foreground">
                {canvasW}×{canvasH}px · {displaySize}
              </span>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
