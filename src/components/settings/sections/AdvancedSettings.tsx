import { useState } from "react";
import { Lock, Brush, Eraser, Database } from "lucide-react";
import { toast } from "sonner";
import { clearPersistedPrefs, useStudio } from "@/lib/studio/store";
import { clearWorkspaceSnapshot } from "@/lib/studio/persistence";
import { studio } from "@/lib/studio/engine";
import { SettingCard } from "../SettingCard";

export function AdvancedSettings() {
  const lockAspect = useStudio((s) => s.lockAspect);
  const brushSize = useStudio((s) => s.brushSize);
  const bgTolerance = useStudio((s) => s.bgTolerance);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-1 text-xl font-semibold">Advanced Settings</h2>
        <p className="text-sm text-muted-foreground">
          Fine-tune editor behavior and default tool settings
        </p>
      </div>

      <SettingCard
        icon={Lock}
        title="Lock Aspect Ratio"
        description="Maintain proportions when resizing layers by default"
      >
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
          <div>
            <div className="font-medium text-sm">Lock aspect ratio by default</div>
            <div className="text-2xs text-muted-foreground">Can be toggled per-layer in editor</div>
          </div>
          <input
            type="checkbox"
            checked={lockAspect}
            onChange={(e) => {
              const checked = e.target.checked;
              studio.lockAspect = checked;
              useStudio.getState().patch({ lockAspect: checked });
            }}
            className="size-4 cursor-pointer accent-primary"
          />
        </label>
      </SettingCard>

      <SettingCard
        icon={Brush}
        title="Default Brush Size"
        description={`Brush tool default size (${brushSize}px)`}
      >
        <div className="space-y-2">
          <input
            type="range"
            min="4"
            max="80"
            step="2"
            value={brushSize}
            onChange={(e) => {
              const size = parseInt(e.target.value);
              useStudio.getState().patch({ brushSize: size });
              studio.setBrush(undefined, size);
            }}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-2xs text-muted-foreground">
            <span>4px</span>
            <span>80px</span>
          </div>
        </div>
      </SettingCard>

      <SettingCard
        icon={Eraser}
        title="Background Removal Tolerance"
        description={`How similar colors are removed (${bgTolerance})`}
      >
        <div className="space-y-2">
          <input
            type="range"
            min="5"
            max="80"
            step="1"
            value={bgTolerance}
            onChange={(e) => {
              const tolerance = parseInt(e.target.value);
              useStudio.getState().patch({ bgTolerance: tolerance });
              studio.setTolerance(tolerance);
            }}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-2xs text-muted-foreground">
            <span>Strict (5)</span>
            <span>Loose (80)</span>
          </div>
        </div>
      </SettingCard>

      <SettingCard
        icon={Database}
        title="Local Storage"
        description="Manage locally stored preferences and saved session data"
      >
        <div className="space-y-2">
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="w-full rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
            >
              Clear All Saved Preferences & Session
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  clearPersistedPrefs();
                  void clearWorkspaceSnapshot();
                  setConfirmClear(false);
                  toast.success("Saved preferences and session cleared", {
                    description: "Reload the page to restore default settings.",
                  });
                }}
                className="flex-1 rounded-lg bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90"
              >
                Confirm Clear
              </button>
            </div>
          )}
          <p className="text-2xs text-muted-foreground">
            Clears theme, shop details, export/watermark settings, units, recent colors, and auto-saved session.
          </p>
        </div>
      </SettingCard>

      <div className="rounded-lg border border-border bg-muted/50 p-4">
        <h3 className="mb-2 font-medium text-sm">About CSC Studio Pro</h3>
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>Version: 2026</p>
          <p>Professional passport, visa, and document photo editor</p>
          <p>Designed for CSC shops and photo studios in India</p>
        </div>
      </div>
    </div>
  );
}
