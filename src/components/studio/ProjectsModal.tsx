import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FolderOpen, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { studio } from "@/lib/studio/engine";
import { deleteProject, listProjects, saveProject, type SavedProject } from "@/lib/studio/projects";

interface ProjectsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProjectsModal({ open, onClose }: ProjectsModalProps) {
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = () => {
    void listProjects().then(setProjects);
  };

  useEffect(() => {
    if (open) refresh();
  }, [open]);

  const handleSave = async () => {
    const label = name.trim() || `Customer ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    setSaving(true);
    try {
      await saveProject(label, studio.getWorkspaceSnapshot());
      setName("");
      refresh();
      toast.success(`Saved project "${label}"`);
    } catch {
      toast.error("Could not save project (storage full?)");
    } finally {
      setSaving(false);
    }
  };

  const handleOpen = async (p: SavedProject) => {
    await studio.loadProjectSnapshot(p.snapshot, p.name);
    onClose();
  };

  const handleDelete = async (p: SavedProject) => {
    await deleteProject(p.id);
    refresh();
    toast.message(`Deleted "${p.name}"`);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[85dvh] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border bg-card p-5 shadow-2xl focus:outline-none">
          <div className="flex items-center gap-2 border-b border-border pb-3">
            <FolderOpen className="size-4 text-primary" />
            <div>
              <Dialog.Title className="text-sm font-semibold">Saved Customer Jobs</Dialog.Title>
              <Dialog.Description className="text-[11px] text-muted-foreground">
                Save current session to switch between customers without losing work.
              </Dialog.Description>
            </div>
          </div>

          <div className="mt-3 flex gap-1.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void handleSave()}
              placeholder="e.g. Rahul - SSC Photo"
              className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs"
            />
            <Button size="sm" disabled={saving} onClick={() => void handleSave()} className="gap-1">
              <Plus className="size-3.5" /> Save
            </Button>
          </div>

          <div className="thin-scroll mt-3 max-h-64 flex-1 space-y-1.5 overflow-y-auto">
            {projects.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No saved customer jobs yet.
              </p>
            ) : (
              projects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 p-2.5 hover:bg-muted/60"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpen(p)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-semibold text-foreground">{p.name}</div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      {p.layerCount} photo{p.layerCount !== 1 ? "s" : ""} · {p.tileCount} tiles ·{" "}
                      {new Date(p.updatedAt).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(p)}
                    title="Delete saved job"
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 flex justify-end">
            <Button size="sm" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
