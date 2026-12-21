import { Image } from "lucide-react";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";
import { formatSize, pxToMm } from "@/lib/studio/presets";

export function TileSourceSelector() {
  const [open, setOpen] = useState(false);
  const tiles = useStudio((s) => s.tiles);
  const selectedTileId = useStudio((s) => s.selectedTileId);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const layers = useStudio((s) => s.layers);
  
  const selected = tiles.find((t) => t.id === selectedTileId);
  const hasSelection = selectedTileIds.length > 0;
  
  const currentSource = selected?.source || "composite";
  const sourceLabel = currentSource === "composite" 
    ? "Composite" 
    : layers.find((l) => l.id === currentSource)?.filename || "Unknown";

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2 text-[11px] font-medium"
          title={hasSelection ? "Tile source" : "Select tiles to change source"}
          disabled={!hasSelection}
        >
          <Image className="size-3.5" />
          <span className="hidden max-w-24 truncate sm:inline">{sourceLabel}</span>
          {selectedTileIds.length > 1 && (
            <span className="rounded-full bg-primary/15 px-1.5 font-mono text-2xs text-primary">
              {selectedTileIds.length}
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
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Image className="size-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">
                  {selectedTileIds.length > 1 
                    ? `Tile Source (${selectedTileIds.length} selected)`
                    : "Tile Source"
                  }
                </h3>
              </div>
              {selectedTileIds.length > 1 && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-2xs font-medium text-primary">
                  Batch
                </span>
              )}
            </div>

            {/* Source Options */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  studio.setTileSource("composite");
                  setOpen(false);
                }}
                className={cn(
                  "w-full rounded-lg border p-2.5 text-left transition-all",
                  currentSource === "composite"
                    ? "border-primary bg-accent shadow-sm ring-2 ring-primary/20"
                    : "border-border hover:border-primary/40 hover:bg-muted"
                )}
              >
                <div className="text-xs font-semibold text-foreground">Edited Canvas (Composite)</div>
                <div className="mt-0.5 text-2xs text-muted-foreground">All layers and effects combined</div>
              </button>

              {layers.length > 0 && (
                <>
                  <div className="pt-2">
                    <p className="mb-2 text-2xs font-medium text-muted-foreground">Individual Layers</p>
                  </div>
                  <div className="space-y-1.5">
                    {layers.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          studio.setTileSource(l.id);
                          setOpen(false);
                        }}
                        className={cn(
                          "w-full rounded-lg border p-2 text-left transition-all",
                          currentSource === l.id
                            ? "border-primary bg-accent shadow-sm ring-2 ring-primary/20"
                            : "border-border hover:border-primary/40 hover:bg-muted"
                        )}
                      >
                        <div className="text-xs font-medium text-foreground">{l.filename}</div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Info */}
            {selected && selectedTileIds.length === 1 && (
              <div className="border-t border-border pt-3">
                <p className="font-mono text-2xs text-muted-foreground">
                  {formatSize(selected.w, selected.h, useStudio.getState().unitMode)} · {Math.round(pxToMm(selected.w))}×{Math.round(pxToMm(selected.h))} mm
                </p>
              </div>
            )}

            {selectedTileIds.length > 1 && (
              <div className="border-t border-border pt-3">
                <p className="text-2xs text-muted-foreground">
                  Changing source will update all {selectedTileIds.length} selected tiles
                </p>
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
