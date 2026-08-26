import type { Metadata } from "next";
import HyperspaceWorldEntry, {
  type PrimaryExperienceData,
} from "@/components/experience/HyperspaceWorldEntry";
import { getExperienceFixtures } from "@/lib/experience/fixtures";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";

export const metadata: Metadata = {
  title: "World — Democratic Pulse",
  description:
    "Enter Democratic Pulse through an interactive globe and discover civic opportunities across Europe.",
};

async function loadPrimaryExperience(): Promise<PrimaryExperienceData> {
  const data = await loadExperienceData();
  const fixtures = getExperienceFixtures(data.catalogStatus);

  return {
    catalogStatus: data.catalogStatus,
    markers: [...data.markers, ...fixtures.worldMarkers],
    opportunities: data.opportunities,
    communityItems: fixtures.communityItems,
  };
}

export default function Home() {
  // Deliberately not awaited here: the Client Component's Suspense boundary lets
  // Hyperspace begin immediately and uses the travel time to resolve World data.
  return <HyperspaceWorldEntry experience={loadPrimaryExperience()} />;
}
