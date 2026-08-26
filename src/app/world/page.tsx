import type { Metadata } from "next";
import WorldFeedExperience from "@/components/experience/WorldFeedExperience";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";
import { WORLD_FIXTURES_ENABLED, WORLD_FIXTURE_MARKERS } from "@/lib/world/fixtures";

export const metadata: Metadata = {
  title: "World — Democratic Pulse",
  description:
    "Explore Europe on the Democratic Pulse globe — the entry point to events, communities, and opportunities across the continent.",
};

export default async function WorldPage() {
  const { markers: liveMarkers, opportunities } = await loadExperienceData();
  const markers = WORLD_FIXTURES_ENABLED ? [...liveMarkers, ...WORLD_FIXTURE_MARKERS] : liveMarkers;

  return <WorldFeedExperience initialMode="world" markers={markers} opportunities={opportunities} />;
}
