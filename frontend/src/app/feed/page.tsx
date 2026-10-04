import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { loadPlatformExperienceData } from "@/lib/experience/loadPlatformExperienceData";

export const metadata: Metadata = {
  title: "Feed — Democratic Pulse",
  description: "Discover relevant opportunities and updates from your civic communities.",
};

export default async function FeedPage() {
  const data = await loadPlatformExperienceData();
  return <ExploreExperience {...data} initialSurface="feed" />;
}
