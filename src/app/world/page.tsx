import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { loadPlatformExperienceData } from "@/lib/experience/loadPlatformExperienceData";

export const metadata: Metadata = {
  title: "World — Democratic Pulse",
  description: "Explore events, organizations and engagement opportunities geographically.",
};

export default async function WorldPage() {
  const data = await loadPlatformExperienceData();
  return <ExploreExperience {...data} initialSurface="world" />;
}
