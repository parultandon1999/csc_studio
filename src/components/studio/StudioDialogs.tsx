import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

function ModalShell({
  open,
  onClose,
  title,
  description,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm" />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-card p-6 shadow-[var(--shadow-border)] focus:outline-none",
            className,
          )}
        >
          <Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mt-1 text-xs text-muted-foreground">
              {description}
            </Dialog.Description>
          ) : (
            <Dialog.Description className="sr-only">{title}</Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function StudioDialogs() {
  const resetOpen = useStudio((s) => s.resetOpen);
  const shortcutsOpen = useStudio((s) => s.shortcutsOpen);
  const repackConfirmOpen = useStudio((s) => s.repackConfirmOpen);
  const pendingRepackAction = useStudio((s) => s.pendingRepackAction);
  const deleteConfirmOpen = useStudio((s) => s.deleteConfirmOpen);
  const pendingDeleteCount = useStudio((s) => s.pendingDeleteCount);
  const pendingDeleteIsAll = useStudio((s) => s.pendingDeleteIsAll);
  const printPreviewOpen = useStudio((s) => s.printPreviewOpen);
  const layerCount = useStudio((s) => s.layers.length);
  const tileCount = useStudio((s) => s.tileCount);
  const bill = useStudio((s) => s.bill);
  const paperId = useStudio((s) => s.paperId);
  const qualityWarning = useStudio((s) => s.qualityWarning);
  const canReset = layerCount > 0 || tileCount > 0;

  const closeReset = () => useStudio.getState().patch({ resetOpen: false });
  const closeKeys = () => useStudio.getState().patch({ shortcutsOpen: false });
  const closeRepackConfirm = () =>
    useStudio.getState().patch({ repackConfirmOpen: false, pendingRepackAction: null });
  const closeDeleteConfirm = () =>
    useStudio.getState().patch({
      deleteConfirmOpen: false,
      pendingDeleteCount: 0,
      pendingDeleteIsAll: false,
    });
  const closePrintPreview = () => useStudio.getState().patch({ printPreviewOpen: false });

  return (
    <>
      <ModalShell
        open={printPreviewOpen}
        onClose={closePrintPreview}
        title="Print preview"
        description="Review the sheet before sending to the printer."
        className="max-w-lg"
      >
        <div className="mt-4 space-y-2 rounded-xl bg-muted/50 p-3 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Paper</span>
            <span className="font-medium uppercase">{paperId}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Photos on sheet</span>
            <span className="font-mono font-medium">{tileCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Estimated bill</span>
            <span className="font-mono font-medium text-primary">₹{bill}</span>
          </div>
        </div>
        {qualityWarning && (
          <div className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning">
            {qualityWarning}
          </div>
        )}
        <p className="mt-3 text-2xs text-muted-foreground">
          The browser print dialog will open next. Choose the correct paper size and quality in the printer settings.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={closePrintPreview}>
            Cancel
          </Button>
          <Button size="sm" variant="success" onClick={() => studio.confirmPrint()}>
            Print now
          </Button>
        </div>
      </ModalShell>

      <ModalShell
        open={resetOpen}
        onClose={closeReset}
        title="Reset studio workspace?"
        description="Choose how far you want to rewind."
      >
        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={layerCount === 0}
            className="w-full rounded-xl border border-border bg-muted/50 p-3 text-left hover:border-primary disabled:pointer-events-none disabled:opacity-45"
            onClick={() => {
              studio.resetEdits();
              closeReset();
            }}
          >
            <div className="text-xs font-semibold text-primary">Reset edits only</div>
            <div className="text-2xs text-muted-foreground">Keeps photos. Clears crop, retouch, frames, and lighting.</div>
          </button>
          <button
            type="button"
            disabled={!canReset}
            className="w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-left hover:border-destructive disabled:pointer-events-none disabled:opacity-45"
            onClick={() => {
              studio.resetFresh();
              closeReset();
            }}
          >
            <div className="text-xs font-semibold text-destructive">Clear everything</div>
            <div className="text-2xs text-muted-foreground">Empty stage, Indian passport 3.5×4.5 cm, fresh print sheet.</div>
          </button>
        </div>
        <div className="mt-4 flex justify-end">
          <Button size="sm" variant="outline" onClick={closeReset}>
            Cancel
          </Button>
        </div>
      </ModalShell>

      <ModalShell open={shortcutsOpen} onClose={closeKeys} title="Keyboard">
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          {[
            ["V", "Select / transform"],
            ["C", "Crop canvas"],
            ["M", "Marquee"],
            ["B", "Retouch brush"],
            ["W", "Background"],
            ["R", "Resize canvas"],
            ["G", "Face guide"],
            ["F", "Flip horizontal"],
            ["Arrows", "Nudge 1 px"],
            ["Shift+Arrows", "Nudge 10 px"],
            ["Ctrl+Z / Y", "Undo / redo"],
            ["Ctrl+D", "Duplicate layer"],
            ["Ctrl+S", "Save HD"],
            ["Ctrl+P", "Print sheet"],
            ["Space", "Pan stage"],
            ["0 / Shift+0", "Fit / 100% view"],
            ["\\", "Before / after"],
            ["Esc", "Deselect / close"],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-muted-foreground">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex justify-end">
          <Button size="sm" variant="outline" onClick={closeKeys}>
            Close
          </Button>
        </div>
      </ModalShell>

      <ModalShell
        open={repackConfirmOpen}
        onClose={closeRepackConfirm}
        title="Reset print layout?"
        description="This action will reset your manual tile positioning, rotation, and sizing. The layout will be regenerated based on the new settings."
      >
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={closeRepackConfirm}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              if (pendingRepackAction) pendingRepackAction();
              closeRepackConfirm();
            }}
          >
            Reset Layout
          </Button>
        </div>
      </ModalShell>

      <ModalShell
        open={deleteConfirmOpen}
        onClose={closeDeleteConfirm}
        title={pendingDeleteIsAll ? "Delete all tiles?" : `Delete ${pendingDeleteCount} tiles?`}
        description={
          pendingDeleteIsAll
            ? `This will remove all ${pendingDeleteCount} tiles and clear the entire print sheet.`
            : `This will remove ${pendingDeleteCount} selected tiles from the print sheet.`
        }
      >
        <div className="mt-4 rounded-lg border border-muted bg-muted/30 p-3">
          <p className="text-xs text-muted-foreground">
            You can undo this with <span className="font-mono font-semibold text-foreground">Ctrl+Z</span>
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={closeDeleteConfirm}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              studio.performDeleteSelected();
              closeDeleteConfirm();
            }}
          >
            Delete {pendingDeleteCount} Tile{pendingDeleteCount !== 1 ? "s" : ""}
          </Button>
        </div>
      </ModalShell>
    </>
  );
}
