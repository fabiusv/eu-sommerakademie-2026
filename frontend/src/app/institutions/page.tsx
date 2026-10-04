import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { loadPlatformExperienceData } from "@/lib/experience/loadPlatformExperienceData";

export const metadata: Metadata = {
  title: "Institutions — Democratic Pulse",
  description: "Find the institutions shaping shared European decisions.",
};

export default async function InstitutionsPage() {
  const data = await loadPlatformExperienceData();
  return <ExploreExperience {...data} initialSurface="institutions" />;
}
