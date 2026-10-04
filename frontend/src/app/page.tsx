import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { loadPlatformExperienceData } from "@/lib/experience/loadPlatformExperienceData";

export const metadata: Metadata = {
  title: "Explore — Democratic Pulse",
  description:
    "Discover events, communities, and opportunities driving change across Europe — one city, one initiative at a time.",
};

export default async function Home() {
  const data = await loadPlatformExperienceData();
  return <ExploreExperience {...data} />;
}
