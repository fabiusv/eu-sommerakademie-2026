import type { Metadata } from "next";
import WorldFeedExperience from "@/components/experience/WorldFeedExperience";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";
import { getExperienceFixtures } from "@/lib/experience/fixtures";

export const metadata: Metadata = {
  title: "World — Democratic Pulse",
  description:
    "Explore Europe on the Democratic Pulse globe — the entry point to events, communities, and opportunities across the continent.",
};

export default async function WorldPage() {
  const data = await loadExperienceData();
  const fixtures = getExperienceFixtures(data.catalogStatus);

  return (
    <WorldFeedExperience
      initialMode="world"
      catalogStatus={data.catalogStatus}
      markers={[...data.markers, ...fixtures.worldMarkers]}
      opportunities={data.opportunities}
      communityItems={fixtures.communityItems}
    />
  );
}
