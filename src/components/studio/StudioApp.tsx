import { useEffect } from "react";
import { Toaster } from "sonner";
import { ContextBar } from "./ContextBar";
import { EditorStage } from "./EditorStage";
import { MobileBottomBar } from "./MobileBottomBar";
import { PrintWorkspace } from "./PrintWorkspace";
import { RightPanel } from "./RightPanel";
import { StudioDialogs } from "./StudioDialogs";
import { ToolRail } from "./ToolRail";
import { TopBar } from "./TopBar";
import { useStudio } from "@/lib/studio/store";
import { cn } from "@/lib/utils";

export function StudioApp() {
  const page = useStudio((s) => s.page);
  const theme = useStudio((s) => s.theme);
  const mobilePanel = useStudio((s) => s.mobilePanel);
  const processing = useStudio((s) => s.processing);
  const processingLabel = useStudio((s) => s.processingLabel);

  useEffect(() => {
    const t = localStorage.getItem("csc-studio-theme");
    const shopRaw = localStorage.getItem("csc-studio-shop");
    if (t === "dark") useStudio.getState().patch({ theme: "dark" });
    if (shopRaw) {
      try {
        useStudio.getState().patch({ shop: { ...useStudio.getState().shop, ...JSON.parse(shopRaw) } });
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    const barColor = isDark ? "#0b0b0d" : "#fafafa";
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-studio-theme]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.dataset.studioTheme = "true";
      document.head.appendChild(meta);
    }
    meta.content = barColor;
    // Keep media-based theme-color tags aligned too so Chrome updates the title bar immediately
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]:not([data-studio-theme])').forEach((m) => {
      m.content = barColor;
    });
  }, [theme]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row", page !== "editor" && "hidden")}>
          <ToolRail />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:border-l md:border-border">
            <ContextBar />
            <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <EditorStage />

              {/* Desktop docked RightPanel (matches lg:hidden drawer toggle) */}
              <div className="hidden lg:flex lg:shrink-0">
                <RightPanel />
              </div>

              {/* Tablet slide-over RightPanel drawer */}
              {mobilePanel === "side" && (
                <div className="hidden md:block lg:hidden">
                  <div
                    className="fixed inset-0 z-30 bg-foreground/15 transition-opacity"
                    onClick={() => useStudio.getState().patch({ mobilePanel: "none" })}
                  />
                  <div className="fixed inset-y-0 right-0 z-40 flex w-76 max-w-[85vw] flex-col border-l border-border bg-card shadow-2xl">
                    <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                      <span className="text-xs font-semibold">Inspector</span>
                      <button
                        type="button"
                        onClick={() => useStudio.getState().patch({ mobilePanel: "none" })}
                        className="rounded-md px-2 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted"
                      >
                        Close
                      </button>
                    </div>
                    <div className="min-h-0 flex-1">
                      <RightPanel />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className={cn("flex min-h-0 min-w-0 flex-1 overflow-hidden", page !== "print" && "hidden")}>
          <PrintWorkspace />
        </div>
      </div>

      {/* App-like Mobile bottom navigation + Vaul sheets */}
      <MobileBottomBar />
      
      {/* AI Processing Overlay */}
      {processing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 rounded-xl bg-card p-8 shadow-2xl">
            <div className="size-16 animate-spin rounded-full border-4 border-muted border-t-primary" />
            <div className="text-center">
              <p className="text-lg font-semibold text-foreground">{processingLabel || "Processing..."}</p>
              <p className="mt-1 text-sm text-muted-foreground">Please wait, this may take a moment</p>
            </div>
          </div>
        </div>
      )}
      
      <StudioDialogs />
      <Toaster
        theme={theme}
        position="top-center"
        offset="6px"
        expand={false}
        visibleToasts={1}
        duration={1000}     // How long toast shows (ms)
        toastOptions={{
          className: "font-sans text-xs",
          style: {
            background: "var(--card)",
            color: "var(--foreground)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            padding: "12px",
            fontSize: "12px",
          },
        }}
      />
    </div>
  );
}
