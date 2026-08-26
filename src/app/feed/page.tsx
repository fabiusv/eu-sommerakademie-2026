import type { Metadata } from "next";
import WorldFeedExperience from "@/components/experience/WorldFeedExperience";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";
import { WORLD_FIXTURES_ENABLED, WORLD_FIXTURE_MARKERS } from "@/lib/world/fixtures";

export const metadata: Metadata = {
  title: "Feed — Democratic Pulse",
  description:
    "Discover real opportunities across Europe, and a preview of what community updates could look like — one swipe from the World map.",
};

export default async function FeedPage() {
  const { markers: liveMarkers, opportunities } = await loadExperienceData();
  const markers = WORLD_FIXTURES_ENABLED ? [...liveMarkers, ...WORLD_FIXTURE_MARKERS] : liveMarkers;

  return <WorldFeedExperience initialMode="feed" markers={markers} opportunities={opportunities} />;
}
