import { Droplet, Type, Contrast, MoveHorizontal } from "lucide-react";
import { useStudio } from "@/lib/studio/store";
import { SettingCard } from "../SettingCard";

const positions: Array<{ value: "br" | "bl" | "tr" | "tl" | "center"; label: string }> = [
  { value: "br", label: "Bottom Right" },
  { value: "bl", label: "Bottom Left" },
  { value: "tr", label: "Top Right" },
  { value: "tl", label: "Top Left" },
  { value: "center", label: "Center" },
];

export function WatermarkSettings() {
  const watermark = useStudio((s) => s.watermark);

  const updateWatermark = (updates: Partial<typeof watermark>) => {
    useStudio.getState().patch({ watermark: { ...watermark, ...updates } });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-1 text-xl font-semibold">Watermark Settings</h2>
        <p className="text-sm text-muted-foreground">
          Add your watermark to exported images for branding and protection
        </p>
      </div>

      <SettingCard
        icon={Droplet}
        title="Enable Watermark"
        description="Add watermark to HD exports and print sheets"
      >
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
          <div>
            <div className="font-medium text-sm">Show watermark on exports</div>
            <div className="text-2xs text-muted-foreground">Applies to HD downloads and print sheets</div>
          </div>
          <input
            type="checkbox"
            checked={watermark.enabled}
            onChange={(e) => updateWatermark({ enabled: e.target.checked })}
            className="size-4 cursor-pointer accent-primary"
          />
        </label>
      </SettingCard>

      {watermark.enabled && (
        <>
          <SettingCard
            icon={Type}
            title="Watermark Text"
            description="The text that will appear as your watermark"
          >
            <input
              type="text"
              value={watermark.text}
              onChange={(e) => updateWatermark({ text: e.target.value })}
              placeholder="Enter watermark text"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </SettingCard>

          <SettingCard
            icon={Contrast}
            title="Opacity"
            description={`Watermark transparency (${Math.round(watermark.opacity * 100)}%)`}
          >
            <div className="space-y-2">
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={watermark.opacity}
                onChange={(e) => updateWatermark({ opacity: parseFloat(e.target.value) })}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-2xs text-muted-foreground">
                <span>10%</span>
                <span>100%</span>
              </div>
            </div>
          </SettingCard>

          <SettingCard
            icon={Type}
            title="Font Size"
            description={`Watermark text size (${watermark.size}px)`}
          >
            <div className="space-y-2">
              <input
                type="range"
                min="8"
                max="32"
                step="1"
                value={watermark.size}
                onChange={(e) => updateWatermark({ size: parseInt(e.target.value) })}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-2xs text-muted-foreground">
                <span>8px</span>
                <span>32px</span>
              </div>
            </div>
          </SettingCard>

          <SettingCard
            icon={MoveHorizontal}
            title="Position"
            description="Where the watermark appears on the image"
          >
            <div className="grid grid-cols-2 gap-2">
              {positions.map((pos) => (
                <label
                  key={pos.value}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted"
                >
                  <input
                    type="radio"
                    name="watermarkPosition"
                    value={pos.value}
                    checked={watermark.position === pos.value}
                    onChange={(e) => updateWatermark({ position: e.target.value as typeof pos.value })}
                    className="size-4 cursor-pointer accent-primary"
                  />
                  <span className="text-sm">{pos.label}</span>
                </label>
              ))}
            </div>
          </SettingCard>

          <div className="rounded-lg border border-border bg-muted/50 p-4">
            <h3 className="mb-2 font-medium text-sm">Preview</h3>
            <div className="relative aspect-video rounded border border-border bg-card">
              <div
                className="absolute"
                style={{
                  opacity: watermark.opacity,
                  fontSize: `${watermark.size}px`,
                  ...(watermark.position === "br" && { bottom: "8px", right: "8px" }),
                  ...(watermark.position === "bl" && { bottom: "8px", left: "8px" }),
                  ...(watermark.position === "tr" && { top: "8px", right: "8px" }),
                  ...(watermark.position === "tl" && { top: "8px", left: "8px" }),
                  ...(watermark.position === "center" && {
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%, -50%)",
                  }),
                }}
              >
                {watermark.text}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
