import type { GeoMarker } from "@/lib/world/types";

// Local editorial fixtures for the Explore "News" tab — this app has no
// backend News concept yet. Kept clearly separated (source: "fixture", same
// convention as src/lib/world/fixtures.ts) so nothing here is ever presented
// as backend truth.
function newsItem(item: {
  id: string;
  title: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  whenLabel: string;
}): GeoMarker {
  return {
    id: item.id,
    lat: item.lat,
    lon: item.lon,
    title: item.title,
    city: item.city,
    country: item.country,
    locationLabel: `${item.city}, ${item.country}`,
    whenLabel: item.whenLabel,
    kind: "NEWS",
    kindLabel: "News",
    participationModeLabel: "Editorial",
    imageUrl: null,
    detailHref: null,
    positionPrecision: "city",
    source: "fixture",
  };
}

export const newsFixtures: GeoMarker[] = [
  newsItem({
    id: "news-eu-youth-report",
    title: "New EU Youth Participation Report Released",
    city: "Brussels",
    country: "Belgium",
    lat: 50.8503,
    lon: 4.3517,
    whenLabel: "3 days ago",
  }),
  newsItem({
    id: "news-lisbon-panel",
    title: "Citizens' Panel Reshapes Local Budgeting",
    city: "Lisbon",
    country: "Portugal",
    lat: 38.7223,
    lon: -9.1393,
    whenLabel: "1 week ago",
  }),
  newsItem({
    id: "news-volunteering-record",
    title: "Cross-Border Volunteering Reaches Record High",
    city: "Warsaw",
    country: "Poland",
    lat: 52.2297,
    lon: 21.0122,
    whenLabel: "2 weeks ago",
  }),
  newsItem({
    id: "news-youth-delegates",
    title: "Parliament Opens Youth Delegate Applications",
    city: "Strasbourg",
    country: "France",
    lat: 48.5734,
    lon: 7.7521,
    whenLabel: "3 weeks ago",
  }),
  newsItem({
    id: "news-media-grants",
    title: "Community Media Grants Expand to Five Countries",
    city: "Berlin",
    country: "Germany",
    lat: 52.52,
    lon: 13.405,
    whenLabel: "1 month ago",
  }),
];
