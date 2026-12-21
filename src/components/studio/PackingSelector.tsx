import { Grid3x3, Copy } from "lucide-react";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";
import type { PrintPackMode } from "@/lib/studio/types";

const COPY_PRESETS = [2, 4, 6, 8, 10, 12, 15, 20, 24, 30, 40, 50];

const PACK_MODES: Array<{ id: PrintPackMode; label: string; hint: string }> = [
  { id: "copies", label: "Copies", hint: "Same photo repeated" },
  { id: "each-layer", label: "Each photo", hint: "One copy per photo" },
  { id: "mixed", label: "Mixed", hint: "All photos mixed" },
];

export function PackingSelector() {
  const [open, setOpen] = useState(false);
  const packMode = useStudio((s) => s.packMode);
  const copies = useStudio((s) => s.copies);
  const currentMode = PACK_MODES.find((m) => m.id === packMode);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2 text-[11px] font-medium"
          title="Packing mode"
        >
          <Grid3x3 className="size-3.5" />
          <span className="hidden sm:inline">{currentMode?.label}</span>
          {packMode === "copies" && (
            <span className="rounded-full bg-primary/15 px-1.5 font-mono text-2xs text-primary">
              {copies}×
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="z-50 w-80 rounded-xl border border-border bg-card p-4 shadow-xl"
        >
          <div className="space-y-3">
            {/* Header */}
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <Grid3x3 className="size-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">Packing Mode</h3>
            </div>

            {/* Packing Modes */}
            <div className="grid grid-cols-3 gap-2">
              {PACK_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => studio.setPackMode(mode.id)}
                  className={cn(
                    "rounded-lg border p-2.5 text-center transition-all",
                    packMode === mode.id
                      ? "border-primary bg-accent shadow-sm ring-2 ring-primary/20"
                      : "border-border hover:border-primary/40 hover:bg-muted"
                  )}
                >
                  <div className="text-xs font-semibold text-foreground">{mode.label}</div>
                  <div className="mt-0.5 text-2xs text-muted-foreground">{mode.hint}</div>
                </button>
              ))}
            </div>

            {/* Copy Count (only for copies mode) */}
            {packMode === "copies" && (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center gap-2">
                  <Copy className="size-3.5 text-primary" />
                  <label className="text-xs font-medium text-foreground">Copy count</label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COPY_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => studio.setCopies(n)}
                      className={cn(
                        "min-w-10 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-all",
                        copies === n
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-muted hover:border-primary/40 hover:bg-muted/80"
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <button 
                  type="button" 
                  className="mt-2 text-xs text-primary hover:underline" 
                  onClick={() => studio.maxYield()}
                >
                  Auto max-yield
                </button>
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
