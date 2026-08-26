// ============================================================================
// FIXTURE DATA — NOT BACKEND RECORDS.
//
// The backend has no community/membership/social model yet (Phase 3 brief §10) —
// this file is a frontend-only visual prototype of what a Community Feed could look
// like once that exists. Every item is invented: organization names are deliberately
// generic/fictional (never a real EU institution or the real ingestion sources that
// appear in live opportunity data, e.g. "European Youth Portal"), and every item
// carries `source: "fixture"` (see types.ts) so it can never be confused with a real
// backend record downstream. No engagement counts, no fake follower numbers, no
// "X people joined" — the brief explicitly rules those out (§12), and inventing them
// here would be exactly the kind of fake social proof this app avoids elsewhere.
//
// `COMMUNITY_FIXTURES_ENABLED` is the single switch — mirrors WORLD_FIXTURES_ENABLED
// in src/lib/world/fixtures.ts. Flip off once real community data exists; there is
// currently no environment gate, so this is a manual switch, not an automatic one
// (see also the World fixtures file for the same caveat).
// ============================================================================
import type { CommunityFeedItem } from "./types";

export const COMMUNITY_FIXTURES_ENABLED = true;

export const COMMUNITY_FIXTURE_ITEMS: CommunityFeedItem[] = [
  {
    kind: "community",
    id: "community:berlin-civic-lab-update",
    variant: "update",
    orgName: "Berlin Civic Lab",
    title: "We mapped 40 empty lots for community gardens this spring",
    body: "A season of walking, measuring, and talking to neighbours — the results go to the district council next month.",
    city: "Berlin, DE",
    whenLabel: "3 days ago",
    imageUrl: null,
    actionLabel: "Read the update",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:youth-for-europe-network",
    variant: "organization",
    orgName: "Youth for Europe Network",
    title: "A cross-border network for first-time voters",
    body: "Volunteer-run chapters in 9 countries, organising local dialogue sessions ahead of every election cycle.",
    city: "Multiple cities",
    whenLabel: "Active community",
    imageUrl: null,
    actionLabel: "Discover this community",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:krakow-open-assembly",
    variant: "update",
    orgName: "Open Assembly Kraków",
    title: "Our next citizens' assembly is open for applications",
    body: "30 residents, chosen by lot, will spend two weekends drafting recommendations on public transport.",
    city: "Kraków, PL",
    whenLabel: "1 week ago",
    imageUrl: null,
    actionLabel: "Read the update",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:cross-border-voices",
    variant: "organization",
    orgName: "Cross-Border Voices",
    title: "Storytelling exchange for migrant and host communities",
    body: "Workshops pairing new arrivals with long-time residents to co-write and publish short local histories.",
    city: "Vienna, AT",
    whenLabel: "Active community",
    imageUrl: null,
    actionLabel: "Discover this community",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:green-futures-coalition",
    variant: "update",
    orgName: "Green Futures Coalition",
    title: "Draft climate budget proposal now open for public comment",
    body: "Six weeks of working-group sessions distilled into one document — line-by-line comments welcome.",
    city: "Lisbon, PT",
    whenLabel: "5 days ago",
    imageUrl: null,
    actionLabel: "Read the update",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:digital-rights-watch-eu",
    variant: "organization",
    orgName: "Digital Rights Watch EU",
    title: "Independent monitoring of digital policy across member states",
    body: "Volunteer researchers track proposed legislation and publish plain-language explainers.",
    city: "Brussels, BE",
    whenLabel: "Active community",
    imageUrl: null,
    actionLabel: "Discover this community",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:neighbourhood-assembly-vienna",
    variant: "update",
    orgName: "Neighbourhood Assembly Vienna",
    title: "Participatory budget results: what residents chose to fund",
    body: "A shaded playground, a repair café, and a language-exchange bench — the three winning proposals.",
    city: "Vienna, AT",
    whenLabel: "2 weeks ago",
    imageUrl: null,
    actionLabel: "Read the update",
    source: "fixture",
  },
  {
    kind: "community",
    id: "community:student-union-network-rome",
    variant: "organization",
    orgName: "Student Union Network Rome",
    title: "Connecting student unions across Rome's universities",
    body: "Shared advocacy on housing and transport costs, plus a joint calendar of open assemblies.",
    city: "Rome, IT",
    whenLabel: "Active community",
    imageUrl: null,
    actionLabel: "Discover this community",
    source: "fixture",
  },
];
