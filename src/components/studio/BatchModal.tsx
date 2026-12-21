import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FolderArchive, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";

interface BatchModalProps {
  open: boolean;
  onClose: () => void;
}

export function BatchModal({ open, onClose }: BatchModalProps) {
  const layers = useStudio((s) => s.layers);
  const visibleCount = layers.filter((l) => l.visible).length;
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  const [enhance, setEnhance] = useState(true);
  const [format, setFormat] = useState<"jpeg" | "png">("jpeg");
  const [targetKb, setTargetKb] = useState<number>(50);

  const run = async (output: "zip" | "print") => {
    onClose();
    await studio.batchProcessLayers({
      fit,
      enhance,
      format,
      targetKb: format === "jpeg" && targetKb > 0 ? targetKb : undefined,
      output,
    });
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-5 shadow-2xl focus:outline-none">
          <div className="flex items-center gap-2 border-b border-border pb-3">
            <FolderArchive className="size-4 text-primary" />
            <div>
              <Dialog.Title className="text-sm font-semibold">Batch Queue ({visibleCount} photos)</Dialog.Title>
              <Dialog.Description className="text-[11px] text-muted-foreground">
                Process all visible photos at once using the active preset size.
              </Dialog.Description>
            </div>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Fit Mode</span>
                <select
                  value={fit}
                  onChange={(e) => setFit(e.target.value as "cover" | "contain")}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="cover">Fill frame (Cover)</option>
                  <option value="contain">Fit whole photo</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">ZIP Format</span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as "jpeg" | "png")}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                </select>
              </label>
            </div>

            {format === "jpeg" && (
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Max File Size per Photo (KB, 0 = no cap)
                </span>
                <div className="flex gap-1.5">
                  {[0, 20, 50, 100, 200].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setTargetKb(kb)}
                      className={`h-7 flex-1 rounded-md border font-mono text-[10.5px] font-medium ${
                        targetKb === kb
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/40 hover:bg-muted"
                      }`}
                    >
                      {kb === 0 ? "Auto" : `<${kb}K`}
                    </button>
                  ))}
                </div>
              </label>
            )}

            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={enhance}
                onChange={(e) => setEnhance(e.target.checked)}
                className="size-4 accent-primary"
              />
              Auto-enhance brightness & contrast on each photo
            </label>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button size="sm" disabled={visibleCount === 0} onClick={() => void run("zip")} className="gap-1.5">
                <FolderArchive className="size-3.5" /> Export ZIP
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={visibleCount === 0}
                onClick={() => void run("print")}
                className="gap-1.5"
              >
                <Printer className="size-3.5" /> Send to Sheet
              </Button>
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
