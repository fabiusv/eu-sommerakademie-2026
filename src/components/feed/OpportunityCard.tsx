"use client";

import Link from "next/link";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import EventArt from "@/components/events/EventArt";
import { ArrowIcon } from "@/components/events/icons";

// Real backend data — the Feed's primary content type. Editorial/magazine framing
// rather than a bordered "social card": one large image, generous type below it, no
// box/shadow around the whole unit (Phase 3 brief §12/§13 — avoid the Instagram/X
// look, avoid filling the screen with bordered cards).
export default function OpportunityCard({ opportunity, index }: { opportunity: OpportunityViewModel; index: number }) {
  const storyNumber = String(index + 1).padStart(2, "0");

  return (
    <Link href={`/events/${opportunity.id}`} className="feed-story group block">
      <div className="feed-story__media relative w-full overflow-hidden">
        <EventArt kind={opportunity.kind} imageUrl={opportunity.imageUrl} index={index} className="feed-story__art absolute inset-0" />
        <div className="feed-story__wash" aria-hidden />
        <span className="feed-story__badge">
          {opportunity.kindLabel}
        </span>
        <span className="feed-story__number" aria-hidden>{storyNumber}</span>
      </div>

      <div className="feed-story__body">
        <p className="feed-story__meta">
          <span>{opportunity.whenLabel}</span>
          <span className="feed-story__meta-rule" aria-hidden />
          <span>{opportunity.locationLabel}</span>
        </p>
        <h2 className="feed-story__title">
          {opportunity.title}
        </h2>
        <div className="feed-story__action inline-flex items-center gap-2">
          View opportunity <ArrowIcon className="size-3" />
        </div>
      </div>
    </Link>
  );
}
