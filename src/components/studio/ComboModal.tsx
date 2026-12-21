import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, Layers } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { canvasToJpegTargetSize, formatBytes } from "@/lib/studio/export-utils";
import { downloadBlob } from "@/lib/studio/pdf-export";
import { useStudio } from "@/lib/studio/store";

interface ComboModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Photo + Signature Combo Builder for Indian exam/job forms:
 * exports either a single combined vertical JPEG or separate photo (<50KB) + sign (<20KB) files.
 */
export function ComboModal({ open, onClose }: ComboModalProps) {
  const layers = useStudio((s) => s.layers);
  const [photoId, setPhotoId] = useState<string>("");
  const [signId, setSignId] = useState<string>("");
  const [photoKb, setPhotoKb] = useState(50);
  const [signKb, setSignKb] = useState(20);
  const [comboKb, setComboKb] = useState(80);
  const [busy, setBusy] = useState(false);

  const effectivePhotoId = photoId || layers[0]?.id || "";
  const effectiveSignId = signId || layers[1]?.id || layers[0]?.id || "";

  const drawFitted = (
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    mode: "cover" | "contain",
  ) => {
    const scale =
      mode === "cover"
        ? Math.max(w / Math.max(1, img.width), h / Math.max(1, img.height))
        : Math.min(w / Math.max(1, img.width), h / Math.max(1, img.height));
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, w, h);
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  };

  const handleExport = async (mode: "combined" | "separate") => {
    const photoLayer = studio.layerById(effectivePhotoId);
    const signLayer = studio.layerById(effectiveSignId);
    if (!photoLayer || !signLayer) {
      toast.message("Import photo and signature layers first");
      return;
    }

    setBusy(true);
    try {
      if (mode === "combined") {
        // Standard combined passport + signature vertical layout (413 x 720 px)
        const c = document.createElement("canvas");
        c.width = 413;
        c.height = 720;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        drawFitted(ctx, photoLayer.current, 0, 0, 413, 531, "cover");
        ctx.strokeStyle = "#18181b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 532);
        ctx.lineTo(413, 532);
        ctx.stroke();
        drawFitted(ctx, signLayer.current, 12, 540, 389, 168, "contain");

        const res = await canvasToJpegTargetSize(c, comboKb);
        downloadBlob(res.blob, `CSC_Photo_Sign_${comboKb}kb.jpg`);
        toast.success(`Saved combined JPEG (${formatBytes(res.bytes)})`);
      } else {
        const pc = document.createElement("canvas");
        pc.width = 413;
        pc.height = 531;
        const pctx = pc.getContext("2d");
        if (pctx) drawFitted(pctx, photoLayer.current, 0, 0, 413, 531, "cover");
        const pRes = await canvasToJpegTargetSize(pc, photoKb);
        downloadBlob(pRes.blob, `CSC_Photo_${photoKb}kb.jpg`);

        const sc = document.createElement("canvas");
        sc.width = 413;
        sc.height = 177;
        const sctx = sc.getContext("2d");
        if (sctx) drawFitted(sctx, signLayer.current, 0, 0, 413, 177, "contain");
        const sRes = await canvasToJpegTargetSize(sc, signKb);
        setTimeout(() => downloadBlob(sRes.blob, `CSC_Sign_${signKb}kb.jpg`), 250);

        toast.success(`Saved photo (${formatBytes(pRes.bytes)}) & sign (${formatBytes(sRes.bytes)})`);
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Combo export failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-5 shadow-2xl focus:outline-none">
          <div className="flex items-center gap-2 border-b border-border pb-3">
            <Layers className="size-4 text-primary" />
            <div>
              <Dialog.Title className="text-sm font-semibold">Photo + Signature Combo</Dialog.Title>
              <Dialog.Description className="text-[11px] text-muted-foreground">
                Export portal-ready photo & signature together or separately.
              </Dialog.Description>
            </div>
          </div>

          {layers.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Import your photo and signature images first.
            </p>
          ) : (
            <div className="mt-4 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Photo Layer</span>
                <select
                  value={effectivePhotoId}
                  onChange={(e) => setPhotoId(e.target.value)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.filename}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Signature Layer</span>
                <select
                  value={effectiveSignId}
                  onChange={(e) => setSignId(e.target.value)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.filename}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="space-y-1">
                  <span className="text-[10px] text-muted-foreground">Photo KB</span>
                  <input
                    type="number"
                    min={10}
                    max={500}
                    value={photoKb}
                    onChange={(e) => setPhotoKb(Number(e.target.value) || 50)}
                    className="h-7 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-muted-foreground">Sign KB</span>
                  <input
                    type="number"
                    min={5}
                    max={200}
                    value={signKb}
                    onChange={(e) => setSignKb(Number(e.target.value) || 20)}
                    className="h-7 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-muted-foreground">Combo KB</span>
                  <input
                    type="number"
                    min={20}
                    max={500}
                    value={comboKb}
                    onChange={(e) => setComboKb(Number(e.target.value) || 80)}
                    className="h-7 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleExport("combined")}
                  className="gap-1.5"
                >
                  <Download className="size-3.5" /> Combined JPG
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleExport("separate")}
                  className="gap-1.5"
                >
                  <Download className="size-3.5" /> Separate (2)
                </Button>
              </div>
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
