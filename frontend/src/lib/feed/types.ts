import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";

// Two content types for now, per the Phase 3 brief §11 ("don't design twenty card
// variants") — a real backend type and a frontend-only prototype type. Both carry
// enough shape to render with a small, shared component vocabulary (see
// components/feed/*Card.tsx), but they're never confused with each other: only
// CommunityFeedItem exists without a real backend record behind it, and it says so.
export type OpportunityFeedItem = {
  kind: "opportunity";
  id: string;
  opportunity: OpportunityViewModel;
};

export type CommunityFeedItem = {
  kind: "community";
  id: string;
  /** "update" = a post from a community; "organization" = a lightweight discovery
   *  card introducing a community — same visual family, different framing. */
  variant: "update" | "organization";
  orgName: string;
  title: string;
  body: string;
  city: string | null;
  whenLabel: string;
  imageUrl: string | null;
  actionLabel: string;
  /** Always "fixture" — never real backend social/community data (none exists yet). */
  source: "fixture";
};

export type FeedItem = OpportunityFeedItem | CommunityFeedItem;
