"use client";

import { useState } from "react";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import type { CommunityFeedItem } from "@/lib/feed/types";
import type { ExperienceCatalogStatus } from "@/lib/experience/loadExperienceData";
import OpportunityCard from "./OpportunityCard";
import CommunityCard from "./CommunityCard";
import FeedSwitch, { type FeedTab } from "./FeedSwitch";

// The same editorial field language as World, expressed as a reading surface rather
// than a social timeline. The existing tabs and content remain unchanged; this grid
// only establishes their shared hierarchy and responsive rhythm.
export default function FeedPanel({
  catalogStatus,
  opportunities,
  communityItems,
}: {
  catalogStatus: ExperienceCatalogStatus;
  opportunities: OpportunityViewModel[];
  communityItems: CommunityFeedItem[];
}) {
  const [tab, setTab] = useState<FeedTab>("foryou");

  return (
    <div className="feed-panel min-h-full w-full">
      <div className="feed-layout">
        <header className="feed-intro">
          <p className="experience-eyebrow">
            <span className="experience-eyebrow__rule" aria-hidden />
            European civic field
          </p>
          <h1>Europe, in motion.</h1>
          <p>Opportunities and community dispatches from across the continent.</p>
        </header>

        <aside className="feed-rail">
          <FeedSwitch tab={tab} onChange={setTab} />
          <p className="feed-rail__copy">
            {tab === "foryou"
              ? "Current civic opportunities, arranged as an editorial stream."
              : "A visual prototype of community updates — not real organizations or posts."}
          </p>
        </aside>

        <main className="feed-content min-w-0">
          {tab === "foryou" ? (
            catalogStatus === "unavailable" ? null : opportunities.length > 0 ? (
              <div className="feed-story-list flex flex-col">
                {opportunities.map((opportunity, index) => (
                  <OpportunityCard key={opportunity.id} opportunity={opportunity} index={index} />
                ))}
              </div>
            ) : (
              <p className="text-[14px] text-white/50">No opportunities available right now.</p>
            )
          ) : communityItems.length > 0 ? (
            <div className="feed-story-list flex flex-col">
              {communityItems.map((item, index) => (
                <CommunityCard key={item.id} item={item} index={index} />
              ))}
            </div>
          ) : (
            <p className="text-[14px] text-white/50">Community feed prototype is currently disabled.</p>
          )}
        </main>
      </div>
    </div>
  );
}
