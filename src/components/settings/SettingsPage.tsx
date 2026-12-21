import { ArrowLeft, User, Palette, Settings as SettingsIcon, FileText, Printer, Grid } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";
import { DisplaySettings } from "./sections/DisplaySettings";
import { ShopSettings } from "./sections/ShopSettings";
import { WatermarkSettings } from "./sections/WatermarkSettings";
import { ExportSettings } from "./sections/ExportSettings";
import { AdvancedSettings } from "./sections/AdvancedSettings";

type SettingsSection = "display" | "shop" | "watermark" | "export" | "advanced";

const sections: Array<{ id: SettingsSection; label: string; icon: typeof Palette }> = [
  { id: "display", label: "Display", icon: Palette },
  { id: "shop", label: "Shop Details", icon: User },
  { id: "watermark", label: "Watermark", icon: FileText },
  { id: "export", label: "Export", icon: Printer },
  { id: "advanced", label: "Advanced", icon: Grid },
];

export function SettingsPage() {
  const [activeSection, setActiveSection] = useState<SettingsSection>("display");
  const theme = useStudio((s) => s.theme);
  const navigate = useNavigate();

  const handleBack = () => {
    navigate({ to: "/" });
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <header className="pt-safe shrink-0 border-b border-border bg-card shadow-[var(--shadow-border)]">
        <div className="flex h-14 items-center justify-between gap-3 px-3">
          <div className="flex items-center gap-3">
            <Button size="icon-sm" variant="ghost" onClick={handleBack} title="Back to Studio">
              <ArrowLeft className="size-4" />
            </Button>
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-semibold tracking-tight text-primary-foreground">
              CSC
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight">Settings</span>
              </div>
              <p className="hidden text-2xs text-muted-foreground sm:block">Configure your studio preferences</p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Sidebar / horizontal tabs on mobile */}
        <aside className="thin-scroll shrink-0 overflow-x-auto border-b border-border bg-card md:w-56 md:overflow-y-auto md:border-r md:border-b-0">
          <nav className="flex flex-row gap-1 p-2 md:flex-col md:p-3">
            {sections.map((section) => {
              const Icon = section.icon;
              return (
                <button
                  key={section.id}
                  onClick={() => setActiveSection(section.id)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors md:gap-3 md:py-2.5 md:text-sm",
                    activeSection === section.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="size-4" />
                  {section.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Content Area */}
        <main className="pb-safe flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl p-4 md:p-6">
            {activeSection === "display" && <DisplaySettings />}
            {activeSection === "shop" && <ShopSettings />}
            {activeSection === "watermark" && <WatermarkSettings />}
            {activeSection === "export" && <ExportSettings />}
            {activeSection === "advanced" && <AdvancedSettings />}
          </div>
        </main>
      </div>
    </div>
  );
}
