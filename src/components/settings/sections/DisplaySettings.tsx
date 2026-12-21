import { Monitor, Ruler, Grid, Eye } from "lucide-react";
import { useStudio, type UnitMode } from "@/lib/studio/store";
import { studio } from "@/lib/studio/engine";
import { SettingCard } from "../SettingCard";

const unitModes: Array<{ value: UnitMode; label: string; description: string }> = [
  { value: "px", label: "Pixels (px)", description: "Display dimensions in pixels only" },
  { value: "cm", label: "Centimeters (cm)", description: "Display dimensions in centimeters only" },
  { value: "mm", label: "Millimeters (mm)", description: "Display dimensions in millimeters only" },
  { value: "in", label: "Inches (in)", description: "Display dimensions in inches only" },
  { value: "px_cm", label: "Pixels & Centimeters", description: "Show both pixels and centimeters" },
  { value: "px_mm", label: "Pixels & Millimeters", description: "Show both pixels and millimeters" },
  { value: "px_in", label: "Pixels & Inches", description: "Show both pixels and inches" },
];

export function DisplaySettings() {
  const unitMode = useStudio((s) => s.unitMode);
  const showMeasurementRulers = useStudio((s) => s.showMeasurementRulers);
  const showPrintRulers = useStudio((s) => s.showPrintRulers);
  const showGrid = useStudio((s) => s.showGrid);
  const showGuide = useStudio((s) => s.showGuide);

  const handleUnitModeChange = (value: UnitMode) => {
    useStudio.getState().patch({ unitMode: value });
    try {
      localStorage.setItem("csc-studio-unit", value);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-1 text-xl font-semibold">Display Settings</h2>
        <p className="text-sm text-muted-foreground">
          Customize how dimensions and guides are displayed in the studio
        </p>
      </div>

      <SettingCard
        icon={Ruler}
        title="Display Units"
        description="Choose how measurements are displayed throughout the studio"
      >
        <div className="space-y-2">
          {unitModes.map((mode) => (
            <label
              key={mode.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted"
            >
              <input
                type="radio"
                name="unitMode"
                value={mode.value}
                checked={unitMode === mode.value}
                onChange={(e) => handleUnitModeChange(e.target.value as UnitMode)}
                className="mt-1 size-4 cursor-pointer accent-primary"
              />
              <div className="flex-1">
                <div className="font-medium text-sm">{mode.label}</div>
                <div className="text-2xs text-muted-foreground">{mode.description}</div>
              </div>
            </label>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        icon={Monitor}
        title="Canvas Guides"
        description="Show or hide visual guides on the canvas"
      >
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div className="flex items-center gap-3">
              <Eye className="size-4 text-muted-foreground" />
              <div>
                <div className="font-medium text-sm">Studio Rulers</div>
                <div className="text-2xs text-muted-foreground">Display measurement rulers on the Studio editor</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showMeasurementRulers}
              onChange={(e) => {
                useStudio.getState().patch({ showMeasurementRulers: e.target.checked });
              }}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div className="flex items-center gap-3">
              <Ruler className="size-4 text-muted-foreground" />
              <div>
                <div className="font-medium text-sm">Print Sheet Rulers</div>
                <div className="text-2xs text-muted-foreground">Display measurement rulers on the Print sheet</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showPrintRulers}
              onChange={(e) => {
                useStudio.getState().patch({ showPrintRulers: e.target.checked });
              }}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div className="flex items-center gap-3">
              <Grid className="size-4 text-muted-foreground" />
              <div>
                <div className="font-medium text-sm">Show Grid</div>
                <div className="text-2xs text-muted-foreground">Display alignment grid on canvas</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => {
                const checked = e.target.checked;
                studio.showGrid = checked;
                studio.drawOverlay();
                useStudio.getState().patch({ showGrid: checked });
              }}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div className="flex items-center gap-3">
              <Ruler className="size-4 text-muted-foreground" />
              <div>
                <div className="font-medium text-sm">Show Guide Lines</div>
                <div className="text-2xs text-muted-foreground">Display alignment guides when moving layers</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showGuide}
              onChange={(e) => {
                const checked = e.target.checked;
                studio.showGuide = checked;
                useStudio.getState().patch({ showGuide: checked });
              }}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>
        </div>
      </SettingCard>
    </div>
  );
}
