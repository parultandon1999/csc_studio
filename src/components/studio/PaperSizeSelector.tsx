import { FileBox } from "lucide-react";
import { useEffect, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { PAPER_LIST, resolvePaper } from "@/lib/studio/presets";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

export function PaperSizeSelector() {
  const [open, setOpen] = useState(false);
  const paperId = useStudio((s) => s.paperId);
  const customPaperWMm = useStudio((s) => s.customPaperWMm);
  const customPaperHMm = useStudio((s) => s.customPaperHMm);
  const [wInput, setWInput] = useState(String(customPaperWMm));
  const [hInput, setHInput] = useState(String(customPaperHMm));

  useEffect(() => {
    setWInput(String(customPaperWMm));
    setHInput(String(customPaperHMm));
  }, [customPaperWMm, customPaperHMm]);

  const currentPaper = resolvePaper(paperId, customPaperWMm, customPaperHMm);

  const applyCustomPaper = () => {
    const nw = parseFloat(wInput);
    const nh = parseFloat(hInput);
    if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw <= 0 || nh <= 0) return;
    studio.setCustomPaper(nw, nh);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2 text-[11px] font-medium"
          title="Paper size"
        >
          <FileBox className="size-3.5" />
          <span className="hidden sm:inline">{currentPaper.short}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="z-50 w-80 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-floating)]"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 border-b border-border pb-2.5">
              <FileBox className="size-4 text-foreground" />
              <h3 className="text-sm font-semibold text-foreground">Paper Size</h3>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {PAPER_LIST.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    studio.setPaper(p.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "rounded-lg border p-2.5 text-left transition-colors",
                    paperId === p.id
                      ? "border-foreground bg-accent"
                      : "border-border hover:bg-muted",
                  )}
                >
                  <div className="text-xs font-semibold text-foreground">{p.name}</div>
                  <div className="mt-0.5 text-2xs text-muted-foreground">{p.hint}</div>
                </button>
              ))}
            </div>

            {/* Custom mm paper size for thermal / roll / non-standard printers */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Custom Paper (mm)
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  min={25}
                  max={600}
                  value={wInput}
                  onChange={(e) => setWInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && applyCustomPaper()}
                  placeholder="W"
                  aria-label="Paper width in mm"
                  className="h-8 w-full rounded-lg border border-input bg-background px-2 font-mono text-xs"
                />
                <span className="text-xs text-muted-foreground">×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={25}
                  max={900}
                  value={hInput}
                  onChange={(e) => setHInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && applyCustomPaper()}
                  placeholder="H"
                  aria-label="Paper height in mm"
                  className="h-8 w-full rounded-lg border border-input bg-background px-2 font-mono text-xs"
                />
                <Button size="sm" onClick={applyCustomPaper}>
                  Apply
                </Button>
              </div>
              <p className="text-2xs text-muted-foreground">
                Supports 25–600 mm × 25–900 mm (thermal, roll, custom sheets).
              </p>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
