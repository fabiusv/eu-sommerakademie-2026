import type { Metadata } from "next";
import ExploreExperience from "@/components/explore/ExploreExperience";
import { getExperienceFixtures } from "@/lib/experience/fixtures";
import { loadExperienceData } from "@/lib/experience/loadExperienceData";

export const metadata: Metadata = {
  title: "Explore — Democratic Pulse",
  description:
    "Discover events, communities, and opportunities driving change across Europe — one city, one initiative at a time.",
};

export default async function Home() {
  // Awaited directly (no streaming/Suspense race): the intro screen shows no
  // marker data at all, and reaching Explore requires the visitor to read the
  // screen and click "Start experience" — by then this has long since resolved.
  const data = await loadExperienceData();
  const fixtures = getExperienceFixtures(data.catalogStatus);
  const markers = [...data.markers, ...fixtures.worldMarkers];

  return <ExploreExperience catalogStatus={data.catalogStatus} markers={markers} />;
}
