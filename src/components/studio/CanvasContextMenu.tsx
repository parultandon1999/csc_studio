import { useEffect, useRef } from "react";
import {
  Copy,
  CreditCard,
  Eraser,
  FlipHorizontal2,
  PenTool,
  Printer,
  RotateCw,
  ScanLine,
  Sparkles,
  Trash2,
} from "lucide-react";
import { studio } from "@/lib/studio/engine";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

interface CanvasContextMenuProps {
  mode: "editor" | "print";
  x: number;
  y: number;
  onClose: () => void;
  onOpenDeskew?: () => void;
}

export function CanvasContextMenu({ mode, x, y, onClose, onOpenDeskew }: CanvasContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const layers = useStudio((s) => s.layers);
  const tiles = useStudio((s) => s.tiles);

  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [onClose]);

  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const left = Math.max(8, Math.min(vw - 208, x));
  const top = Math.max(8, Math.min(vh - 300, y));

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  const Item = ({
    icon: Icon,
    label,
    onClick,
    danger,
    disabled,
  }: {
    icon: typeof Sparkles;
    label: string;
    onClick: () => void;
    danger?: boolean;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => run(onClick)}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
        danger ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-muted",
      )}
    >
      <Icon className="size-3.5 shrink-0 opacity-80" />
      <span>{label}</span>
    </button>
  );

  return (
    <div
      ref={ref}
      role="menu"
      style={{ left, top }}
      className="fixed z-50 w-48 rounded-xl border border-border bg-card/98 p-1 shadow-[var(--shadow-floating)] backdrop-blur-md"
    >
      {mode === "editor" ? (
        <>
          <Item icon={Sparkles} label="Magic Auto" disabled={!layers.length} onClick={() => void studio.magicAutoProcess()} />
          <Item icon={Eraser} label="Remove Background" disabled={!layers.length} onClick={() => void studio.removeBackground()} />
          <Item icon={PenTool} label="Clean Signature" disabled={!layers.length} onClick={() => void studio.cleanSignatureActive()} />
          {onOpenDeskew && (
            <Item icon={ScanLine} label="Deskew 4-pt" disabled={!layers.length} onClick={onOpenDeskew} />
          )}
          <div className="my-1 h-px bg-border" />
          <Item icon={FlipHorizontal2} label="Flip Horizontal" disabled={!layers.length} onClick={() => void studio.flipActive("h")} />
          <Item icon={RotateCw} label="Rotate 90°" disabled={!layers.length} onClick={() => void studio.rotateActive90()} />
          <Item icon={Copy} label="Duplicate Layer" disabled={!layers.length} onClick={() => studio.duplicateActive()} />
          <Item icon={Printer} label="Send to Print Sheet" disabled={!layers.length} onClick={() => { studio.repackPrint(); studio.setPage("print"); }} />
          <div className="my-1 h-px bg-border" />
          <Item icon={Trash2} label="Delete Layer" danger disabled={!layers.length} onClick={() => studio.deleteActive()} />
        </>
      ) : (
        <>
          <Item icon={Sparkles} label="Auto-fill Max" onClick={() => studio.maxYield()} />
          <Item icon={CreditCard} label="ID Front + Back" disabled={!layers.length} onClick={() => studio.printIdCardPair()} />
          <div className="my-1 h-px bg-border" />
          <Item icon={RotateCw} label="Rotate 90°" disabled={!tiles.length} onClick={() => studio.rotateTile()} />
          <Item icon={Copy} label="Duplicate Tile" disabled={!tiles.length} onClick={() => studio.duplicateTile()} />
          <div className="my-1 h-px bg-border" />
          <Item icon={Trash2} label="Delete Selected" danger disabled={!tiles.length} onClick={() => studio.deleteTile()} />
        </>
      )}
    </div>
  );
}
