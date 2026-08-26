// Adapter boundary #2: OpportunityViewModel -> GeoMarker. Keeps the same "never invent
// business data" discipline as adapters/opportunity.ts — a record with neither a
// precise `location` nor a real `city` simply produces no marker; it is not silently
// dropped onto a guessed point.
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { cityCentroid } from "./cityCoordinates";
import type { GeoMarker } from "./types";

export function fromOpportunity(opportunity: OpportunityViewModel): GeoMarker | null {
  if (
    opportunity.positionPrecision === "exact" &&
    opportunity.latitude !== null &&
    opportunity.longitude !== null
  ) {
    return build(opportunity, opportunity.latitude, opportunity.longitude, opportunity.positionPrecision);
  }

  if (opportunity.positionPrecision !== "city") return null;

  const centroid = cityCentroid(opportunity.city);
  if (centroid) {
    return build(opportunity, centroid.lat, centroid.lon, opportunity.positionPrecision);
  }

  return null;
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
    city: opportunity.city,
    country: opportunity.country,
    locationLabel: opportunity.locationLabel,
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
