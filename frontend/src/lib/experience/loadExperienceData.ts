import "server-only";

import { getAllOpportunities } from "@/lib/api/opportunities";
import { toOpportunityViewModel, type OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { fromOpportunity } from "@/lib/world/fromOpportunity";
import type { GeoMarker } from "@/lib/world/types";

export type ExperienceCatalogStatus = "ready" | "unavailable";

export type ExperienceData = {
  /** `ready` includes a legitimate empty catalog; `unavailable` means loading failed. */
  catalogStatus: ExperienceCatalogStatus;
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
    const dtos = await getAllOpportunities();
    const opportunities = dtos.map(toOpportunityViewModel);
    const markers = opportunities.map(fromOpportunity).filter((marker): marker is GeoMarker => marker !== null);
    return { catalogStatus: "ready", markers, opportunities };
  } catch {
    // Keep failures distinct from a valid zero-count catalog. The client receives only
    // this safe state, never the raw backend/network error.
    return { catalogStatus: "unavailable", markers: [], opportunities: [] };
  }
}
