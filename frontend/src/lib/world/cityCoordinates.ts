// City-centroid lookup — used only to place a *real* opportunity that has a real
// `city`/`country_code` from the backend but no precise `location` (lat/lng). As of
// this integration, 0 of the live catalog's 22 records have a precise `location`, but
// 9 have a real city name, so resolving those to their well-known city center is the
// difference between "9 real opportunities visible" and "0" — this is not invented
// data, the city itself is the real backend fact; the coordinate is a standard,
// deterministic city-centroid resolution of it, not a fabricated venue address. Pins
// placed this way are flagged `positionPrecision: "city"` (see types.ts) rather than
// silently presented as exact.
//
// Keys are diacritic-stripped, lowercased city names (see `normalizeCityKey`) so
// "İstanbul", "Constanța", "Växjö" all resolve without maintaining every accent variant.
const CITY_COORDINATES: Record<string, { lat: number; lon: number }> = {
  // Real cities currently in the live catalog (docs/backend-integration.md audit).
  alpach: { lat: 47.379, lon: 11.87 },
  brussels: { lat: 50.8503, lon: 4.3517 },
  // "ø" (stroke) has no NFD decomposition, unlike diaeresis/accent marks, so it
  // survives normalizeCityKey as-is — kept as a literal key alongside the ascii spelling.
  kobenhavn: { lat: 55.6761, lon: 12.5683 },
  københavn: { lat: 55.6761, lon: 12.5683 },
  vaxjo: { lat: 56.8777, lon: 14.8091 },
  paris: { lat: 48.8566, lon: 2.3522 },
  vaduz: { lat: 47.141, lon: 9.5209 },
  istanbul: { lat: 41.0082, lon: 28.9784 },
  luxembourg: { lat: 49.6116, lon: 6.1319 },
  constanta: { lat: 44.1598, lon: 28.6348 },

  // Broader set of major European cities/capitals, so future catalog records (and
  // fixture data — see fixtures.ts) resolve without needing table updates every time.
  vienna: { lat: 48.2082, lon: 16.3738 },
  berlin: { lat: 52.52, lon: 13.405 },
  munich: { lat: 48.1351, lon: 11.582 },
  amsterdam: { lat: 52.3676, lon: 4.9041 },
  madrid: { lat: 40.4168, lon: -3.7038 },
  barcelona: { lat: 41.3874, lon: 2.1686 },
  rome: { lat: 41.9028, lon: 12.4964 },
  milan: { lat: 45.4642, lon: 9.19 },
  warsaw: { lat: 52.2297, lon: 21.0122 },
  krakow: { lat: 50.0647, lon: 19.945 },
  prague: { lat: 50.0755, lon: 14.4378 },
  dublin: { lat: 53.3498, lon: -6.2603 },
  stockholm: { lat: 59.3293, lon: 18.0686 },
  helsinki: { lat: 60.1699, lon: 24.9384 },
  oslo: { lat: 59.9139, lon: 10.7522 },
  athens: { lat: 37.9838, lon: 23.7275 },
  lisbon: { lat: 38.7223, lon: -9.1393 },
  budapest: { lat: 47.4979, lon: 19.0402 },
  bucharest: { lat: 44.4268, lon: 26.1025 },
  sofia: { lat: 42.6977, lon: 23.3219 },
  zagreb: { lat: 45.815, lon: 15.9819 },
  ljubljana: { lat: 46.0569, lon: 14.5058 },
  bratislava: { lat: 48.1486, lon: 17.1077 },
  vilnius: { lat: 54.6872, lon: 25.2797 },
  riga: { lat: 56.9496, lon: 24.1052 },
  tallinn: { lat: 59.437, lon: 24.7536 },
  valletta: { lat: 35.8989, lon: 14.5146 },
  nicosia: { lat: 35.1856, lon: 33.3823 },
  bern: { lat: 46.948, lon: 7.4474 },
  zurich: { lat: 47.3769, lon: 8.5417 },
  london: { lat: 51.5072, lon: -0.1276 },
  edinburgh: { lat: 55.9533, lon: -3.1883 },
  belgrade: { lat: 44.7866, lon: 20.4489 },
  sarajevo: { lat: 43.8563, lon: 18.4131 },
  skopje: { lat: 41.9981, lon: 21.4254 },
  tirana: { lat: 41.3275, lon: 19.8187 },
  reykjavik: { lat: 64.1466, lon: -21.9426 },
};

function normalizeCityKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^\d+[\s,-]*/, "")
    .trim();
}

/** Resolves a real backend `city` to a known centroid, or null if unrecognized —
 *  callers must not fall back to a guessed/default coordinate. */
export function cityCentroid(city: string | null): { lat: number; lon: number } | null {
  if (!city) return null;
  const normalized = normalizeCityKey(city);
  if (!normalized) return null;

  const exact = CITY_COORDINATES[normalized];
  if (exact) return exact;

  for (const [key, coords] of Object.entries(CITY_COORDINATES)) {
    if (normalized.startsWith(key)) return coords;
  }
  return null;
}
