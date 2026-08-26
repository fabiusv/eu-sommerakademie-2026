// ============================================================================
// FIXTURE DATA — NOT BACKEND RECORDS.
//
// Every marker in this file is invented for visual/interaction development and
// testing (overlapping pins, cluster density at scale, sparse-global occlusion —
// see Phase 2 brief §2, §14, §15). None of it is presented as, or derived from,
// real CivilEU opportunities. Every fixture carries `source: "fixture"` (see
// types.ts) so it can be filtered out at a glance in code, and titles are
// deliberately generic/templated rather than copying real event phrasing.
//
// `WORLD_FIXTURES_ENABLED` is the single switch that removes this data from the
// rendered globe — flip it off once the live catalog has enough real
// geo-taggable inventory to stand on its own (see the /world route's data
// wiring for where this is merged with real markers).
// ============================================================================
import type { GeoMarker } from "./types";

export const WORLD_FIXTURES_ENABLED = true;

const KINDS = [
  { kind: "WORKSHOP", label: "Workshop" },
  { kind: "MEETUP", label: "Meetup" },
  { kind: "DIALOGUE", label: "Dialogue" },
  { kind: "VOLUNTEERING", label: "Volunteering" },
  { kind: "CONFERENCE", label: "Conference" },
  { kind: "CULTURAL_EVENT", label: "Cultural event" },
  { kind: "TRAINING", label: "Training" },
  { kind: "DEBATE", label: "Debate" },
] as const;

const TITLE_FRAGMENTS = [
  "Civic Futures Lab",
  "Youth Assembly Prep",
  "Local Democracy Circle",
  "Cross-Border Exchange",
  "Community Action Day",
  "Open Mic: Europe",
  "Policy Sprint",
  "Neighbourhood Dialogue",
  "Climate & Civics Meetup",
  "First-Time Voters Session",
  "Digital Rights Clinic",
  "Story Circle: Migration",
  "Youth-Led Budgeting Walk",
  "Solidarity Kitchen",
  "Model EU Council",
] as const;

const MONTHS = ["12 Sep 2026", "19 Sep 2026", "3 Oct 2026", "10 Oct 2026", "24 Oct 2026", "7 Nov 2026"] as const;

const PARTICIPATION = ["In person", "Online + in person", "Format not specified"] as const;

function pick<T>(arr: readonly T[], i: number): T {
  return arr[i % arr.length];
}

function fixture(
  id: string,
  lat: number,
  lon: number,
  city: string,
  country: string,
  seed: number
): GeoMarker {
  const { kind, label } = pick(KINDS, seed);
  return {
    id: `fixture:${id}`,
    lat,
    lon,
    title: `${pick(TITLE_FRAGMENTS, seed)} — ${city}`,
    city: `${city}, ${country}`,
    country,
    whenLabel: pick(MONTHS, seed),
    kind,
    kindLabel: label,
    participationModeLabel: pick(PARTICIPATION, seed + 1),
    imageUrl: null,
    detailHref: null,
    positionPrecision: "city",
    source: "fixture",
  };
}

// Small jitter so a "cluster" isn't every point stacked on the exact same coordinate —
// reads as a real neighborhood spread once zoomed in, degrees are small enough to stay
// within the same city at any zoom level used in this app.
function jitter(base: number, seed: number, spread: number): number {
  // Deterministic pseudo-spread (not Math.random — fixtures must render identically
  // on every load, including server/client hydration).
  const t = Math.sin(seed * 12.9898) * 43758.5453;
  const frac = t - Math.floor(t);
  return base + (frac - 0.5) * 2 * spread;
}

const singlePin: GeoMarker[] = [fixture("lisbon-01", 38.7223, -9.1393, "Lisbon", "PT", 0)];

const smallOverlap: GeoMarker[] = Array.from({ length: 5 }, (_, i) =>
  fixture(`vienna-${i}`, jitter(48.2082, i, 0.22), jitter(16.3738, i + 7, 0.22), "Vienna", "AT", i)
);

const denseCluster: GeoMarker[] = Array.from({ length: 20 }, (_, i) =>
  fixture(`berlin-${i}`, jitter(52.52, i, 0.4), jitter(13.405, i + 3, 0.4), "Berlin", "DE", i)
);

const multiCity: GeoMarker[] = [
  fixture("madrid-01", 40.4168, -3.7038, "Madrid", "ES", 2),
  fixture("madrid-02", 40.44, -3.68, "Madrid", "ES", 5),
  fixture("rome-01", 41.9028, 12.4964, "Rome", "IT", 1),
  fixture("warsaw-01", 52.2297, 21.0122, "Warsaw", "PL", 4),
  fixture("warsaw-02", 52.25, 21.03, "Warsaw", "PL", 6),
  fixture("amsterdam-01", 52.3676, 4.9041, "Amsterdam", "NL", 3),
  fixture("prague-01", 50.0755, 14.4378, "Prague", "CZ", 0),
  fixture("dublin-01", 53.3498, -6.2603, "Dublin", "IE", 7),
  fixture("stockholm-01", 59.3293, 18.0686, "Stockholm", "SE", 2),
  fixture("athens-01", 37.9838, 23.7275, "Athens", "GR", 5),
  fixture("zagreb-01", 45.815, 15.9819, "Zagreb", "HR", 1),
  fixture("helsinki-01", 60.1699, 24.9384, "Helsinki", "FI", 4),
  fixture("budapest-01", 47.4979, 19.0402, "Budapest", "HU", 6),
  fixture("bucharest-01", 44.4268, 26.1025, "Bucharest", "RO", 3),
];

// Sparse, non-European — exercises rotation/occlusion (a pin correctly disappearing
// on the far side of the globe) and confirms the composition doesn't assume every
// marker sits inside the initial Europe framing.
const sparseGlobal: GeoMarker[] = [
  fixture("tunis-01", 36.8065, 10.1815, "Tunis", "TN", 0),
  fixture("nairobi-01", -1.2921, 36.8219, "Nairobi", "KE", 3),
  fixture("washington-01", 38.9072, -77.0369, "Washington", "US", 5),
  fixture("rio-01", -22.9068, -43.1729, "Rio de Janeiro", "BR", 2),
  fixture("tokyo-01", 35.6762, 139.6503, "Tokyo", "JP", 6),
];

export const WORLD_FIXTURE_MARKERS: GeoMarker[] = [
  ...singlePin,
  ...smallOverlap,
  ...denseCluster,
  ...multiCity,
  ...sparseGlobal,
];
