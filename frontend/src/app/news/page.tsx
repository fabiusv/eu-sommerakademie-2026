import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { loadPlatformExperienceData } from "@/lib/experience/loadPlatformExperienceData";

export const metadata: Metadata = {
  title: "News — Democratic Pulse",
  description: "Civic signals and stories moving across Europe.",
};

export default async function NewsPage() {
  const data = await loadPlatformExperienceData();
  return <ExploreExperience {...data} initialSurface="news" />;
}
