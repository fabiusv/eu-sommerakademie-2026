import "server-only";

import { COMMUNITY_FIXTURE_ITEMS } from "@/lib/feed/communityFixtures";
import type { CommunityFeedItem } from "@/lib/feed/types";
import { WORLD_FIXTURE_MARKERS } from "@/lib/world/fixtures";
import type { GeoMarker } from "@/lib/world/types";
import type { ExperienceCatalogStatus } from "./loadExperienceData";
import { resolveExperienceFixtureFlags } from "./fixturePolicy";

export type ExperienceFixtures = {
  worldMarkers: GeoMarker[];
  communityItems: CommunityFeedItem[];
};

export function getExperienceFixtures(catalogStatus: ExperienceCatalogStatus): ExperienceFixtures {
  // A backend outage must remain visually unambiguous even in a fixture-enabled
  // development session, so no prototype content is supplied while unavailable.
  if (catalogStatus === "unavailable") return { worldMarkers: [], communityItems: [] };

  const flags = resolveExperienceFixtureFlags(process.env);
  return {
    worldMarkers: flags.world ? WORLD_FIXTURE_MARKERS : [],
    communityItems: flags.community ? COMMUNITY_FIXTURE_ITEMS : [],
  };
}
