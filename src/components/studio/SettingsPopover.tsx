import { User, Palette, FileText, Printer, Grid, ExternalLink } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { DisplaySettings } from "@/components/settings/sections/DisplaySettings";
import { ShopSettings } from "@/components/settings/sections/ShopSettings";
import { WatermarkSettings } from "@/components/settings/sections/WatermarkSettings";
import { ExportSettings } from "@/components/settings/sections/ExportSettings";
import { AdvancedSettings } from "@/components/settings/sections/AdvancedSettings";

type SettingsSection = "display" | "shop" | "watermark" | "export" | "advanced";

const settingsSections: Array<{ id: SettingsSection; label: string; icon: typeof Palette }> = [
  { id: "display", label: "Display", icon: Palette },
  { id: "shop", label: "Shop Details", icon: User },
  { id: "watermark", label: "Watermark", icon: FileText },
  { id: "export", label: "Export", icon: Printer },
  { id: "advanced", label: "Advanced", icon: Grid },
];

interface SettingsPopoverProps {
  anchorRef: React.RefObject<HTMLButtonElement>;
  onClose: () => void;
}

export function SettingsPopover({ anchorRef, onClose }: SettingsPopoverProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>("display");
  const [isAnimating, setIsAnimating] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    // Trigger animation on mount
    setIsAnimating(true);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        anchorRef.current &&
        !anchorRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [anchorRef, onClose]);

  const topOffset = anchorRef.current
    ? Math.max(8, anchorRef.current.getBoundingClientRect().bottom + 8)
    : 60;

  return (
    <div
      ref={popoverRef}
      className={cn(
        "fixed right-2 z-50 flex w-[min(520px,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl transition-all duration-200 ease-out sm:right-4 sm:flex-row",
        isAnimating ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2"
      )}
      style={{
        top: topOffset,
        maxHeight: `calc(100dvh - ${topOffset + 12}px)`,
      }}
    >
      {/* Sidebar / horizontal tabs on narrow viewports */}
      <aside className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-border bg-muted/30 p-2 sm:w-36 sm:flex-col sm:border-r sm:border-b-0">
        <nav className="flex flex-row gap-1 sm:flex-col sm:gap-0.5">
          {settingsSections.map((section) => {
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-2xs font-medium transition-colors",
                  activeSection === section.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-3" />
                {section.label}
              </button>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center sm:mt-2 sm:ml-0 sm:block sm:border-t sm:border-border sm:pt-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              void navigate({ to: "/settings" });
            }}
            className="flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:w-full"
          >
            <ExternalLink className="size-3" />
            Full settings
          </button>
        </div>
      </aside>

      {/* Content Area */}
      <main className="thin-scroll flex-1 overflow-y-auto p-3">
        {activeSection === "display" && <DisplaySettings />}
        {activeSection === "shop" && <ShopSettings />}
        {activeSection === "watermark" && <WatermarkSettings />}
        {activeSection === "export" && <ExportSettings />}
        {activeSection === "advanced" && <AdvancedSettings />}
      </main>
    </div>
  );
}
