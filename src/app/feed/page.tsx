import type { Metadata } from "next";
import WorldFeedExperience from "@/components/experience/WorldFeedExperience";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";
import { getExperienceFixtures } from "@/lib/experience/fixtures";

export const metadata: Metadata = {
  title: "Feed — Democratic Pulse",
  description:
    "Discover real opportunities across Europe, and a preview of what community updates could look like — one swipe from the World map.",
};

export default async function FeedPage() {
  const data = await loadExperienceData();
  const fixtures = getExperienceFixtures(data.catalogStatus);

  return (
    <WorldFeedExperience
      initialMode="feed"
      catalogStatus={data.catalogStatus}
      markers={[...data.markers, ...fixtures.worldMarkers]}
      opportunities={data.opportunities}
      communityItems={fixtures.communityItems}
    />
  );
}
