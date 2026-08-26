import "server-only";

import { getOpportunities } from "@/lib/api/opportunities";
import { toOpportunityListViewModel, type OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { fromOpportunity } from "@/lib/world/fromOpportunity";
import type { GeoMarker } from "@/lib/world/types";

// The live catalog currently holds ~24 records total (see docs/backend-integration.md
// §17) — comfortably under this, just avoiding an assumption that the default
// limit=20 always covers "everything."
const CATALOG_LIMIT = 50;

export type ExperienceData = {
  /** Geo-resolvable subset, for the World globe. */
  markers: GeoMarker[];
  /** Full catalog (World doesn't need a location to appear in Feed). */
  opportunities: OpportunityViewModel[];
};

// Single shared fetch for both /world and /feed entry points — Phase 3's shell mounts
// both surfaces together regardless of which route was hit first, so both need the
// complete data up front rather than each page only loading its "own" slice.
export async function loadExperienceData(): Promise<ExperienceData> {
  try {
    const page = await getOpportunities({ limit: CATALOG_LIMIT, offset: 0 });
    const { items } = toOpportunityListViewModel(page);
    const markers = items.map(fromOpportunity).filter((marker): marker is GeoMarker => marker !== null);
    return { markers, opportunities: items };
  } catch {
    // Both surfaces degrade gracefully (World shows fixtures only if enabled; Feed's
    // For You shows an empty state) rather than hard-erroring the whole experience.
    return { markers: [], opportunities: [] };
  }
}
