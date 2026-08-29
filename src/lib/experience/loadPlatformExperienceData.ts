import "server-only";

import { getExperienceFixtures } from "./fixtures";
import { loadExperienceData } from "./loadExperienceData";

export async function loadPlatformExperienceData() {
  const data = await loadExperienceData();
  const fixtures = getExperienceFixtures(data.catalogStatus);
  return {
    catalogStatus: data.catalogStatus,
    markers: [...data.markers, ...fixtures.worldMarkers],
    opportunities: data.opportunities,
    communityItems: fixtures.communityItems,
  };
}
