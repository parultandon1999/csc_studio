import {
  AlignLeft,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
} from "lucide-react";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

const ALIGN_OPTIONS = [
  { id: "left", label: "Left", icon: AlignLeft, hint: "Align left edges" },
  { id: "hcenter", label: "Center X", icon: AlignCenterHorizontal, hint: "Center horizontally" },
  { id: "right", label: "Right", icon: AlignRight, hint: "Align right edges" },
  { id: "top", label: "Top", icon: AlignStartVertical, hint: "Align top edges" },
  { id: "vcenter", label: "Center Y", icon: AlignCenterVertical, hint: "Center vertically" },
  { id: "bottom", label: "Bottom", icon: AlignEndVertical, hint: "Align bottom edges" },
  { id: "distribute-h", label: "Distribute H", icon: AlignHorizontalDistributeCenter, hint: "Space evenly horizontal" },
  { id: "distribute-v", label: "Distribute V", icon: AlignVerticalDistributeCenter, hint: "Space evenly vertical" },
] as const;

export function AlignSelector() {
  const [open, setOpen] = useState(false);
  const selectedTileIds = useStudio((s) => s.selectedTileIds);
  const tileCount = useStudio((s) => s.tileCount);
  
  const hasTiles = tileCount > 0;
  const targetCount = selectedTileIds.length > 0 ? selectedTileIds.length : tileCount;
  const needsMultiple = targetCount < 2;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          title={hasTiles ? "Align tiles" : "Add tiles to align"}
          disabled={!hasTiles}
        >
          <AlignCenterHorizontal className="size-4" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={8}
          className="z-50 w-80 rounded-xl border border-border bg-card p-4 shadow-xl"
        >
          <div className="space-y-3">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <AlignCenterHorizontal className="size-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">
                  Align Tiles
                </h3>
              </div>
              {selectedTileIds.length > 0 && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-2xs font-medium text-primary">
                  {selectedTileIds.length} selected
                </span>
              )}
            </div>

            {/* Alignment Options */}
            <div className="grid grid-cols-2 gap-2">
              {ALIGN_OPTIONS.map((option) => {
                const Icon = option.icon;
                const isDistribute = option.id.startsWith("distribute");
                const isDisabled = isDistribute && needsMultiple;
                
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      if (!isDisabled) {
                        studio.alignSelectedTiles(option.id as any);
                        setOpen(false);
                      }
                    }}
                    disabled={isDisabled}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border p-2.5 text-left transition-all",
                      isDisabled
                        ? "cursor-not-allowed border-border bg-muted/50 opacity-50"
                        : "border-border hover:border-primary/40 hover:bg-muted"
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-foreground">{option.label}</div>
                      <div className="truncate text-2xs text-muted-foreground">{option.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Info */}
            {needsMultiple && (
              <div className="rounded-lg bg-muted/60 p-2">
                <p className="text-2xs text-muted-foreground">
                  💡 Distribute options require 2+ selected tiles
                </p>
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
