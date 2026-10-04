"use client";

import Link from "next/link";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import EventArt from "./EventArt";
import { ArrowIcon, BookmarkIcon } from "./icons";

export default function EventCard({
  opportunity,
  index,
  saved,
  onToggleSave,
}: {
  opportunity: OpportunityViewModel;
  index: number;
  saved: boolean;
  onToggleSave: (id: number) => void;
}) {
  return (
    // The card is fully clickable (the <Link> below) with an independent Save button
    // layered on top — nesting a <button> inside that <Link> would be invalid HTML
    // (interactive content inside interactive content) and unreliable for assistive
    // tech, so the link uses `contents` to stay transparent to layout while the
    // button becomes a real sibling, both positioned by this wrapper.
    <div className="group relative flex flex-col overflow-hidden rounded-2xl bg-surface shadow-card transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-card-hover">
      <Link href={`/events/${opportunity.id}`} className="contents">
        <div className="relative aspect-[4/3] overflow-hidden">
          <EventArt kind={opportunity.kind} imageUrl={opportunity.imageUrl} index={index} className="absolute inset-0" />
        </div>

        <div className="flex flex-1 flex-col p-5 lg:p-[clamp(20px,calc(0.36vw_+_14.9px),24px)]">
          <p className="text-[12.5px] font-medium tracking-[0.01em] text-eu-blue">
            {opportunity.whenLabel} · {opportunity.locationLabel}
          </p>
          <h3 className="mt-2 text-[18px] font-semibold leading-[1.3] text-ink transition-transform duration-300 ease-out group-hover:translate-x-0.5 lg:text-[19px]">
            {opportunity.title}
          </h3>

          <div className="mt-auto flex items-center justify-between pt-5">
            <p className="text-[13px] text-ink-muted">
              {opportunity.kindLabel} · {opportunity.languageLabel}
            </p>
            <ArrowIcon className="size-3.5 shrink-0 text-ink-muted opacity-0 transition-all duration-300 ease-out group-hover:translate-x-0.5 group-hover:text-eu-blue group-hover:opacity-100" />
          </div>
        </div>
      </Link>

      <button
        type="button"
        onClick={() => onToggleSave(opportunity.id)}
        aria-pressed={saved}
        aria-label={saved ? "Remove from saved events" : "Save event"}
        className={`absolute right-3.5 top-3.5 flex size-8 items-center justify-center rounded-full backdrop-blur-sm transition-colors ${
          saved ? "bg-eu-yellow text-ink" : "bg-white/15 text-white hover:bg-white/25"
        }`}
      >
        <BookmarkIcon className="size-3.5" filled={saved} />
      </button>
    </div>
  );
}
