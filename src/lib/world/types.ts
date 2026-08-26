// Normalized geographic view model — the boundary between "opportunity data" and
// "globe visualization" (kept deliberately separate: Three.js/DOM rendering code
// should never see a raw OpportunityDTO or OpportunityViewModel).
export type GeoMarker = {
  /** Stable, globally-unique key across both real and fixture markers. */
  id: string;
  lat: number;
  lon: number;
  title: string;
  /** Structured location values, never a pre-composed display string. */
  city: string | null;
  country: string | null;
  /** Human-readable location derived from the structured values above. */
  locationLabel: string;
  whenLabel: string;
  kind: string;
  kindLabel: string;
  participationModeLabel: string;
  imageUrl: string | null;
  /** Set only for real backend opportunities — the real `/events/{id}` route. Fixture
   *  markers have no detail page, so this stays null for them. */
  detailHref: string | null;
  /** Whether `lat`/`lon` came straight from the backend's `location` field, or were
   *  resolved from a real `city`/`country` via a city-centroid lookup (approximate —
   *  see `cityCoordinates.ts`). Never fabricated for a record with neither. */
  positionPrecision: "exact" | "city";
  /** `live` = real backend record. `fixture` = local dev/QA data for density and
   *  clustering testing (see `fixtures.ts`) — never presented as backend truth. */
  source: "live" | "fixture";
};

export type MarkerCluster = {
  id: string;
  lat: number;
  lon: number;
  markers: GeoMarker[];
};
