import { BadgeCheck, CheckCircle2, AlertTriangle, Info, Scan } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { useStudio } from "@/lib/studio/store";
import { GUIDE_PRESETS } from "@/lib/studio/guide-presets";
import { cn } from "@/lib/utils";
import { studio } from "@/lib/studio/engine";

interface ComplianceCheck {
  label: string;
  status: "pass" | "warn" | "fail" | "optional";
  message?: string;
  action?: { label: string; onClick: () => void };
}

export function ICAOComplianceCheck() {
  const [open, setOpen] = useState(false);
  const layers = useStudio((s) => s.layers);
  const selectedId = useStudio((s) => s.selectedId);
  const canvasW = useStudio((s) => s.canvasW);
  const canvasH = useStudio((s) => s.canvasH);
  const guidePreset = useStudio((s) => s.guidePreset);
  const exportDpi = useStudio((s) => s.exportDpi);

  const selectedLayer = layers.find((l) => l.id === selectedId);
  
  // Calculate compliance checks
  const checks: ComplianceCheck[] = [];
  
  if (!selectedLayer) {
    checks.push({
      label: "No photo selected",
      status: "warn",
      message: "Select a photo to check compliance"
    });
  } else {
    const preset = GUIDE_PRESETS[guidePreset];
    const w = canvasW;
    const h = canvasH;
    
    // 1. Print size DPI check (300 DPI or higher passes)
    const printSizeDpiOk = exportDpi >= 300;
    checks.push({
      label: `Export resolution: ${exportDpi} DPI`,
      status: printSizeDpiOk ? "pass" : "warn",
      message: printSizeDpiOk ? "Optimal for photo printing" : "Recommended: 300 DPI or higher for print"
    });
    
    // 2. Photo height coverage relative to canvas
    const layerHeightPercent = (selectedLayer.h / h) * 100;
    const framingOk = layerHeightPercent >= preset.minFaceHeightPercent;
    checks.push({
      label: "Photo height fills canvas",
      status: framingOk ? "pass" : "warn",
      message: framingOk
        ? `${Math.round(layerHeightPercent)}% of canvas height`
        : `${Math.round(layerHeightPercent)}% (fill at least ${preset.minFaceHeightPercent}% of frame)`
    });
    
    // 3. Subject is centered check
    const centerX = selectedLayer.x + selectedLayer.w / 2;
    const centerY = selectedLayer.y + selectedLayer.h / 2;
    const canvasCenterX = w / 2;
    const canvasCenterY = h / 2;
    const toleranceX = w * preset.centerToleranceX;
    const toleranceY = h * preset.centerToleranceY;
    const isCentered = 
      Math.abs(centerX - canvasCenterX) <= toleranceX &&
      Math.abs(centerY - canvasCenterY) <= toleranceY;
    checks.push({
      label: "Subject is centered",
      status: isCentered ? "pass" : "warn",
      message: isCentered ? "Properly centered" : "Adjust position for better centering"
    });
    
    // 4. Face size with AI detection
    if (selectedLayer.faceDetected && selectedLayer.faceSize !== undefined) {
      const faceSizePercent = Math.round(selectedLayer.faceSize);
      const aiSizeOk = faceSizePercent >= preset.minFaceHeightPercent && faceSizePercent <= preset.maxFaceHeightPercent;
      checks.push({
        label: `Detected face size: ${faceSizePercent}%`,
        status: aiSizeOk ? "pass" : "warn",
        message: aiSizeOk
          ? `Within target range (${preset.minFaceHeightPercent}-${preset.maxFaceHeightPercent}%)`
          : `Target ${preset.minFaceHeightPercent}-${preset.maxFaceHeightPercent}% of frame height`
      });
    } else {
      checks.push({
        label: `Face size not measured yet`,
        status: "optional",
        message: `Click the scan icon to detect face height (target ${preset.minFaceHeightPercent}-${preset.maxFaceHeightPercent}%)`
      });
    }
    
    // 5. Portrait orientation check
    const isPortrait = selectedLayer.h > selectedLayer.w;
    checks.push({
      label: "Portrait orientation maintained",
      status: isPortrait ? "pass" : "warn",
      message: isPortrait ? "Correct orientation" : "Photo should be in portrait mode"
    });
    
    // 6. Shoulders visible check
    const minShoulderHeight = h * (preset.minShoulderHeightPercent / 100);
    const shouldersVisible = selectedLayer.h >= minShoulderHeight;
    checks.push({
      label: "Shoulders visible in frame",
      status: shouldersVisible ? "pass" : "warn",
      message: shouldersVisible 
        ? "Shoulders are visible" 
        : "Frame should include shoulders"
    });
    
    // 7. Background check (if bg replaced)
    checks.push({
      label: "Studio background isolated",
      status: selectedLayer.bgReplaced ? "pass" : "optional",
      message: selectedLayer.bgReplaced 
        ? `Background replaced with ${selectedLayer.bgColor}` 
        : "Optional: Use Background tool to replace"
    });
    
    // 8. Head tilt check (if AI detected)
    if (selectedLayer.faceDetected && selectedLayer.headTiltAngle !== undefined) {
      const tiltOk = Math.abs(selectedLayer.headTiltAngle) < 5;
      const canStraighten = Math.abs(selectedLayer.headTiltAngle) >= 1.2;
      const tiltDegrees = Math.abs(selectedLayer.headTiltAngle).toFixed(1);
      checks.push({
        label: "Head alignment",
        status: tiltOk ? "pass" : "warn",
        message: tiltOk
          ? "Head is properly aligned"
          : `Head tilted ${tiltDegrees}° (should be < 5°)`,
        ...(canStraighten && {
          action: {
            label: `Straighten (${tiltDegrees}°)`,
            onClick: () => void studio.autoStraightenActive(),
          },
        }),
      });
    }
  }
  
  // Count status types
  const passCount = checks.filter(c => c.status === "pass").length;
  const warnCount = checks.filter(c => c.status === "warn").length;
  const failCount = checks.filter(c => c.status === "fail").length;
  
  // Determine overall status
  const overallStatus = failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";
  
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="relative inline-flex">
        <Popover.Trigger asChild>
          <button
            type="button"
            title="ICAO Compliance Check"
            className={cn(
              "relative flex h-8 items-center gap-1.5 rounded-md border pr-2 pl-2.5 text-xs font-medium transition-all",
              overallStatus === "pass" && "border-success/50 bg-success/10 text-success hover:bg-success/20",
              overallStatus === "warn" && "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20",
              overallStatus === "fail" && "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20",
              !selectedLayer && "border-border bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            <BadgeCheck className="size-3.5" />
            <span className="hidden sm:inline">ICAO</span>
            
            {/* Status indicator badge */}
            {selectedLayer && (
              <span className={cn(
                "ml-0.5 flex size-5 items-center justify-center rounded-full text-2xs font-bold",
                overallStatus === "pass" && "bg-success text-success-foreground",
                overallStatus === "warn" && "bg-warning text-warning-foreground",
                overallStatus === "fail" && "bg-destructive text-destructive-foreground"
              )}>
                {passCount}
              </span>
            )}
            
            {/* Divider line */}
            <div className="mx-1.5 h-4 w-px bg-current opacity-20" />
            
            {/* AI Scan Icon - clickable */}
            <span
              onClick={async (e) => {
                e.stopPropagation();
                await studio.detectFaceInLayer();
              }}
              className="flex items-center justify-center rounded px-1 hover:bg-current/10 transition-colors cursor-pointer"
              title="Run AI Face Detection"
            >
              <Scan className="size-3.5" />
            </span>
          </button>
        </Popover.Trigger>
      </div>
      
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="center"
          sideOffset={8}
          className="z-50 w-[320px] animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:slide-out-to-top-2"
        >
          <div className="rounded-xl border border-border bg-card shadow-2xl">
            {/* Header */}
            <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-4 py-3">
              <BadgeCheck className="size-4 text-primary" />
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-foreground">
                  {GUIDE_PRESETS[guidePreset].name} Compliance
                </h3>
                <p className="text-2xs text-muted-foreground">
                  {passCount} passed · {warnCount} warnings · {failCount} failed
                </p>
              </div>
              {overallStatus === "pass" && (
                <CheckCircle2 className="size-5 text-success" />
              )}
              {overallStatus === "warn" && (
                <AlertTriangle className="size-5 text-warning" />
              )}
            </div>
            
            {/* Checks list */}
            <div className="max-h-[400px] overflow-y-auto p-2">
              {checks.map((check, index) => (
                <div
                  key={index}
                  className={cn(
                    "rounded-lg p-3 transition-colors",
                    check.status === "pass" && "hover:bg-success/5",
                    check.status === "warn" && "hover:bg-warning/5",
                    check.status === "fail" && "hover:bg-destructive/5",
                    check.status === "optional" && "hover:bg-muted/50"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {/* Status icon */}
                    {check.status === "pass" && (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    )}
                    {check.status === "warn" && (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                    )}
                    {check.status === "fail" && (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                    )}
                    {check.status === "optional" && (
                      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    
                    {/* Content */}
                    <div className="min-w-0 flex-1">
                      <div className={cn(
                        "text-xs font-medium leading-tight",
                        check.status === "pass" && "text-foreground",
                        check.status === "warn" && "text-foreground",
                        check.status === "fail" && "text-destructive",
                        check.status === "optional" && "text-muted-foreground"
                      )}>
                        {check.label}
                      </div>
                      {check.message && (
                        <div className="mt-1 text-2xs text-muted-foreground">
                          {check.message}
                        </div>
                      )}
                      
                      {/* Status badge + smart action */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium",
                          check.status === "pass" && "bg-success/15 text-success",
                          check.status === "warn" && "bg-warning/15 text-warning",
                          check.status === "fail" && "bg-destructive/15 text-destructive",
                          check.status === "optional" && "bg-muted text-muted-foreground"
                        )}>
                          {check.status === "pass" && "Pass"}
                          {check.status === "warn" && "Warn"}
                          {check.status === "fail" && "Fail"}
                          {check.status === "optional" && "Optional"}
                        </span>
                        {check.action && (
                          <button
                            type="button"
                            onClick={check.action.onClick}
                            className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-2xs font-semibold text-primary transition-colors hover:bg-primary/20"
                          >
                            {check.action.label}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            
            {/* Footer tip */}
            {selectedLayer && warnCount > 0 && (
              <div className="border-t border-border bg-muted/30 px-4 py-3">
                <div className="flex items-start gap-2">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <p className="text-2xs text-muted-foreground">
                    Use the guide overlay and face detection tools to improve compliance
                  </p>
                </div>
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
