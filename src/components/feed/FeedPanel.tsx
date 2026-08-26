"use client";

import { useState } from "react";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { COMMUNITY_FIXTURES_ENABLED, COMMUNITY_FIXTURE_ITEMS } from "@/lib/feed/communityFixtures";
import OpportunityCard from "./OpportunityCard";
import CommunityCard from "./CommunityCard";
import FeedSwitch, { type FeedTab } from "./FeedSwitch";

// Desktop composition per Phase 3 brief §14: a left context column (the For You /
// Community switch plus one honest line about what the mode is) and a left-anchored
// main column — not a centered 700px strip on an empty screen, but still restrained,
// no third "discovery" rail invented just to fill space. Mobile collapses to one
// stacked column (brief §15).
export default function FeedPanel({ opportunities }: { opportunities: OpportunityViewModel[] }) {
  const [tab, setTab] = useState<FeedTab>("foryou");

  return (
    <div className="min-h-full w-full">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-6 pb-24 pt-28 sm:px-8 sm:pt-32 lg:flex-row lg:gap-16 lg:px-12 lg:pt-40">
        <div className="flex shrink-0 flex-col gap-3 lg:sticky lg:top-40 lg:h-fit lg:w-[220px]">
          <FeedSwitch tab={tab} onChange={setTab} />
          <p className="max-w-[240px] text-[13px] leading-[1.6] text-white/45">
            {tab === "foryou"
              ? "Real opportunities from across Europe — a discovery feed, not a personalized recommendation engine yet."
              : "A visual prototype of what community updates could look like — not real organizations or posts."}
          </p>
        </div>

        <div className="min-w-0 flex-1 lg:max-w-[600px]">
          {tab === "foryou" ? (
            opportunities.length > 0 ? (
              <div className="flex flex-col gap-10 sm:gap-12">
                {opportunities.map((opportunity, index) => (
                  <OpportunityCard key={opportunity.id} opportunity={opportunity} index={index} />
                ))}
              </div>
            ) : (
              <p className="text-[14px] text-white/50">No opportunities available right now.</p>
            )
          ) : COMMUNITY_FIXTURES_ENABLED ? (
            <div className="flex flex-col gap-10 sm:gap-12">
              {COMMUNITY_FIXTURE_ITEMS.map((item, index) => (
                <CommunityCard key={item.id} item={item} index={index} />
              ))}
            </div>
          ) : (
            <p className="text-[14px] text-white/50">Community feed prototype is currently disabled.</p>
          )}
        </div>
      </div>
    </div>
  );
}
