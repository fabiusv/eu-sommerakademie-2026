// Adapter boundary #2: OpportunityViewModel -> GeoMarker. Keeps the same "never invent
// business data" discipline as adapters/opportunity.ts — a record with neither a
// precise `location` nor a real `city` simply produces no marker; it is not silently
// dropped onto a guessed point.
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { cityCentroid } from "./cityCoordinates";
import type { GeoMarker } from "./types";

export function fromOpportunity(opportunity: OpportunityViewModel): GeoMarker | null {
  if (opportunity.hasCoordinates && opportunity.latitude !== null && opportunity.longitude !== null) {
    return build(opportunity, opportunity.latitude, opportunity.longitude, "exact");
  }

  const centroid = cityCentroid(opportunity.locationLabel === "Location to be announced" ? null : cityFromLabel(opportunity));
  if (centroid) {
    return build(opportunity, centroid.lat, centroid.lon, "city");
  }

  return null;
}

// The view model only exposes a composed `locationLabel`, not the raw `city` — reach
// through to the field the adapter derived it from isn't available here, so this takes
// the first comma-separated segment of the label, which is exactly how
// adapters/opportunity.ts builds it (`[city, country_code].join(", ")`).
function cityFromLabel(opportunity: OpportunityViewModel): string | null {
  const [first] = opportunity.locationLabel.split(",");
  return first?.trim() || null;
}

function build(
  opportunity: OpportunityViewModel,
  lat: number,
  lon: number,
  precision: GeoMarker["positionPrecision"]
): GeoMarker {
  return {
    id: `opp:${opportunity.id}`,
    lat,
    lon,
    title: opportunity.title,
    city: opportunity.locationLabel,
    country: null,
    whenLabel: opportunity.whenLabel,
    kind: opportunity.kind,
    kindLabel: opportunity.kindLabel,
    participationModeLabel: opportunity.participationModeLabel,
    imageUrl: opportunity.imageUrl,
    detailHref: `/events/${opportunity.id}`,
    positionPrecision: precision,
    source: "live",
  };
}
