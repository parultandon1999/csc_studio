import {
  Circle,
  Crop,
  Eraser,
  Eye,
  Grid3x3,
  Maximize2,
  MousePointer2,
  Paintbrush,
  Sliders,
  SquareDashed,
  WandSparkles,
} from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import type { ToolId } from "@/lib/studio/types";
import { cn } from "@/lib/utils";

const TOOLS: Array<{ id: ToolId | "guide" | "grid"; label: string; hint: string; icon: typeof Crop }> = [
  { id: "select", label: "Select", hint: "Move & resize (V)", icon: MousePointer2 },
  { id: "crop", label: "Crop", hint: "Crop canvas (C)", icon: Crop },
  { id: "marquee-rect", label: "Marquee", hint: "Rectangular selection (M)", icon: SquareDashed },
  { id: "marquee-ellipse", label: "Ellipse", hint: "Elliptical selection", icon: Circle },
  { id: "brush", label: "Retouch", hint: "Blemish removal brush (B)", icon: Paintbrush },
  { id: "bg", label: "Backdrop", hint: "Replace background (W)", icon: WandSparkles },
  { id: "canvas", label: "Canvas", hint: "Resize preset boundary (R)", icon: Maximize2 },
];

export function ToolRail() {
  const tool = useStudio((s) => s.tool);
  const showGuide = useStudio((s) => s.showGuide);
  const showGrid = useStudio((s) => s.showGrid);
  const gridOpacity = useStudio((s) => s.gridOpacity);
  const gridType = useStudio((s) => s.gridType);
  const gridSpacing = useStudio((s) => s.gridSpacing);
  const brushMode = useStudio((s) => s.brushMode);

  return (
    <aside className="hidden shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border bg-card py-2.5 md:flex md:w-13">
      {TOOLS.map((t) => {
        const Icon = t.icon;
        const active = tool === t.id;
        return (
          <button
            key={t.id}
            type="button"
            title={t.hint}
            onClick={() => studio.setTool(t.id as ToolId)}
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg transition-all lg:size-8.5",
              active
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
      <div className="my-1.5 h-px w-6 bg-border" />
      <button
        type="button"
        title="ICAO face guide (G)"
        onClick={() => studio.toggleGuide()}
        className={cn(
          "flex size-9 items-center justify-center rounded-lg transition-all lg:size-8.5",
          showGuide ? "bg-accent text-foreground ring-1 ring-border" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Eye className="size-4" />
      </button>
      <button
        type="button"
        title="Stage grid"
        onClick={() => studio.toggleGrid()}
        className={cn(
          "flex size-9 items-center justify-center rounded-lg transition-all lg:size-8.5",
          showGrid ? "bg-accent text-foreground ring-1 ring-border" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Grid3x3 className="size-4" />
      </button>
      
      {/* Grid Controls Popover */}
      {showGrid && (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              title="Grid settings"
              className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Sliders className="size-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="right"
              align="start"
              sideOffset={8}
              className="z-50 w-64 rounded-xl border border-border bg-card p-3 shadow-lg"
            >
              <div className="space-y-3">
                <div className="text-xs font-semibold">Grid Settings</div>
                
                {/* Grid Type */}
                <div>
                  <label className="text-2xs font-medium text-muted-foreground">Type</label>
                  <div className="mt-1 grid grid-cols-3 gap-1">
                    <button
                      onClick={() => {
                        studio.gridType = "basic";
                        studio.drawOverlay();
                        useStudio.getState().patch({ gridType: "basic" });
                      }}
                      className={cn(
                        "rounded px-2 py-1 text-2xs font-medium transition-colors",
                        gridType === "basic" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                      )}
                    >
                      Basic
                    </button>
                    <button
                      onClick={() => {
                        studio.gridType = "thirds";
                        studio.drawOverlay();
                        useStudio.getState().patch({ gridType: "thirds" });
                      }}
                      className={cn(
                        "rounded px-2 py-1 text-2xs font-medium transition-colors",
                        gridType === "thirds" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                      )}
                    >
                      Thirds
                    </button>
                    <button
                      onClick={() => {
                        studio.gridType = "crosshair";
                        studio.drawOverlay();
                        useStudio.getState().patch({ gridType: "crosshair" });
                      }}
                      className={cn(
                        "rounded px-2 py-1 text-2xs font-medium transition-colors",
                        gridType === "crosshair" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                      )}
                    >
                      Cross
                    </button>
                  </div>
                </div>
                
                {/* Grid Spacing (only for basic type) */}
                {gridType === "basic" && (
                  <div>
                    <label className="text-2xs font-medium text-muted-foreground">Spacing</label>
                    <div className="mt-1 grid grid-cols-3 gap-1">
                      <button
                        onClick={() => {
                          studio.gridSpacing = "fine";
                          studio.drawOverlay();
                          useStudio.getState().patch({ gridSpacing: "fine" });
                        }}
                        className={cn(
                          "rounded px-2 py-1 text-2xs font-medium transition-colors",
                          gridSpacing === "fine" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                        )}
                      >
                        Fine
                      </button>
                      <button
                        onClick={() => {
                          studio.gridSpacing = "medium";
                          studio.drawOverlay();
                          useStudio.getState().patch({ gridSpacing: "medium" });
                        }}
                        className={cn(
                          "rounded px-2 py-1 text-2xs font-medium transition-colors",
                          gridSpacing === "medium" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                        )}
                      >
                        Medium
                      </button>
                      <button
                        onClick={() => {
                          studio.gridSpacing = "coarse";
                          studio.drawOverlay();
                          useStudio.getState().patch({ gridSpacing: "coarse" });
                        }}
                        className={cn(
                          "rounded px-2 py-1 text-2xs font-medium transition-colors",
                          gridSpacing === "coarse" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                        )}
                      >
                        Coarse
                      </button>
                    </div>
                  </div>
                )}
                
                {/* Grid Opacity */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-2xs font-medium text-muted-foreground">Opacity</label>
                    <span className="font-mono text-2xs text-primary">{gridOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={50}
                    value={gridOpacity}
                    className="studio-range mt-1 w-full"
                    onChange={(e) => {
                      studio.gridOpacity = Number(e.target.value);
                      studio.drawOverlay();
                      useStudio.getState().patch({ gridOpacity: Number(e.target.value) });
                    }}
                  />
                </div>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      
      {tool === "brush" && (
        <button
          type="button"
          title="Toggle eraser"
          onClick={() => studio.setBrush(brushMode === "paint" ? "eraser" : "paint")}
          className={cn(
            "flex size-9 items-center justify-center rounded-lg transition-colors",
            brushMode === "eraser" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-muted",
          )}
        >
          <Eraser className="size-4" />
        </button>
      )}
    </aside>
  );
}
