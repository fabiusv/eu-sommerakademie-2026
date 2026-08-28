import type { GeoMarker } from "@/lib/world/types";

// Local fixtures for the Explore "Institutions" tab — a handful of EU civic
// anchor points, standing in for Populous's "Offices" tab in a way that fits
// a civic-engagement platform. Same source: "fixture" convention as
// newsFixtures.ts; no backend concept for this exists yet.
function institution(item: {
  id: string;
  title: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
}): GeoMarker {
  return {
    id: item.id,
    lat: item.lat,
    lon: item.lon,
    title: item.title,
    city: item.city,
    country: item.country,
    locationLabel: `${item.city}, ${item.country}`,
    whenLabel: "Open year-round",
    kind: "INSTITUTION",
    kindLabel: "Institution",
    participationModeLabel: "In person",
    imageUrl: null,
    detailHref: null,
    positionPrecision: "city",
    source: "fixture",
  };
}

export const institutionsFixtures: GeoMarker[] = [
  institution({
    id: "institution-ep-brussels",
    title: "European Parliament",
    city: "Brussels",
    country: "Belgium",
    lat: 50.8503,
    lon: 4.3517,
  }),
  institution({
    id: "institution-ep-strasbourg",
    title: "European Parliament — Strasbourg",
    city: "Strasbourg",
    country: "France",
    lat: 48.5734,
    lon: 7.7521,
  }),
  institution({
    id: "institution-ecj",
    title: "European Court of Justice",
    city: "Luxembourg City",
    country: "Luxembourg",
    lat: 49.6116,
    lon: 6.1319,
  }),
  institution({
    id: "institution-ecb",
    title: "European Central Bank",
    city: "Frankfurt",
    country: "Germany",
    lat: 50.1109,
    lon: 8.6821,
  }),
  institution({
    id: "institution-commission",
    title: "European Commission",
    city: "Brussels",
    country: "Belgium",
    lat: 50.8466,
    lon: 4.3528,
  }),
];
