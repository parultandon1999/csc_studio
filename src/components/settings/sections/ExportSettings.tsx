import { Download, Image as ImageIcon, Printer } from "lucide-react";
import { useStudio } from "@/lib/studio/store";
import { SettingCard } from "../SettingCard";

const dpiOptions: Array<{ value: 150 | 200 | 300 | 600; label: string; description: string }> = [
  { value: 150, label: "150 DPI", description: "Good for web and screen viewing" },
  { value: 200, label: "200 DPI", description: "Balanced quality and file size" },
  { value: 300, label: "300 DPI", description: "High quality for professional printing" },
  { value: 600, label: "600 DPI", description: "Maximum quality for archival and large prints" },
];

export function ExportSettings() {
  const exportDpi = useStudio((s) => s.exportDpi);
  const cutGuides = useStudio((s) => s.cutGuides);
  const cornerMarks = useStudio((s) => s.cornerMarks);
  const trimmerLines = useStudio((s) => s.trimmerLines);

  const handleDpiChange = (value: 150 | 200 | 300 | 600) => {
    useStudio.getState().patch({ exportDpi: value });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-1 text-xl font-semibold">Export Settings</h2>
        <p className="text-sm text-muted-foreground">
          Configure export quality and print sheet options
        </p>
      </div>

      <SettingCard
        icon={Download}
        title="Export DPI"
        description="Resolution for HD exports (higher DPI = larger file size)"
      >
        <div className="space-y-2">
          {dpiOptions.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted"
            >
              <input
                type="radio"
                name="exportDpi"
                value={option.value}
                checked={exportDpi === option.value}
                onChange={(e) => handleDpiChange(parseInt(e.target.value) as typeof option.value)}
                className="mt-1 size-4 cursor-pointer accent-primary"
              />
              <div className="flex-1">
                <div className="font-medium text-sm">{option.label}</div>
                <div className="text-2xs text-muted-foreground">{option.description}</div>
              </div>
            </label>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        icon={Printer}
        title="Print Sheet Guides"
        description="Visual guides to help with cutting printed sheets"
      >
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div>
              <div className="font-medium text-sm">Cut Guides</div>
              <div className="text-2xs text-muted-foreground">Lines showing where to cut</div>
            </div>
            <input
              type="checkbox"
              checked={cutGuides}
              onChange={(e) => useStudio.getState().patch({ cutGuides: e.target.checked })}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div>
              <div className="font-medium text-sm">Corner Marks</div>
              <div className="text-2xs text-muted-foreground">Marks at photo corners for alignment</div>
            </div>
            <input
              type="checkbox"
              checked={cornerMarks}
              onChange={(e) => useStudio.getState().patch({ cornerMarks: e.target.checked })}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
            <div>
              <div className="font-medium text-sm">Trimmer Lines</div>
              <div className="text-2xs text-muted-foreground">Professional cutting lines for paper trimmers</div>
            </div>
            <input
              type="checkbox"
              checked={trimmerLines}
              onChange={(e) => useStudio.getState().patch({ trimmerLines: e.target.checked })}
              className="size-4 cursor-pointer accent-primary"
            />
          </label>
        </div>
      </SettingCard>

      <div className="rounded-lg border border-warning/20 bg-warning/5 p-4">
        <div className="flex items-start gap-3">
          <ImageIcon className="mt-0.5 size-5 text-warning" />
          <div>
            <h3 className="font-medium text-sm">Quality Tips</h3>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
              <li>• 300 DPI is recommended for most professional printing needs</li>
              <li>• Higher DPI settings create larger files but better print quality</li>
              <li>• Source image quality affects the final output regardless of DPI</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
