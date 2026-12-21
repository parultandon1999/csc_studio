import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/settings/SettingsPage";

export const Route = createFileRoute("/settings")({
  component: Settings,
  ssr: false,
});

function Settings() {
  return <SettingsPage />;
}
