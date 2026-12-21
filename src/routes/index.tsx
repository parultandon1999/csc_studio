import { createFileRoute } from "@tanstack/react-router";
import { StudioApp } from "@/components/studio/StudioApp";

export const Route = createFileRoute("/")({
  component: Home,
  ssr: false,
});

function Home() {
  return <StudioApp />;
}
