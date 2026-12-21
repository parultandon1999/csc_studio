import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface SettingCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
}

export function SettingCard({ icon: Icon, title, description, children, className }: SettingCardProps) {
  return (
    <div className={cn("rounded-xl border border-border bg-card p-5", className)}>
      <div className="mb-4 flex items-start gap-3">
        <div className="rounded-lg border border-border bg-muted/60 p-2">
          <Icon className="size-4 text-foreground" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-sm">{title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div>{children}</div>
    </div>
  );
}
