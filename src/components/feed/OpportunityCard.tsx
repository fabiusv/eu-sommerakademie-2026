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
  return (
    <Link href={`/events/${opportunity.id}`} className="group block">
      <div className="relative aspect-[3/2] w-full overflow-hidden rounded-2xl">
        <EventArt kind={opportunity.kind} imageUrl={opportunity.imageUrl} index={index} className="absolute inset-0" />
        <span className="absolute bottom-3 left-3 rounded-full bg-black/45 px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-white backdrop-blur-sm">
          {opportunity.kindLabel}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-[13px] font-medium text-white/50">
          {opportunity.whenLabel} · {opportunity.locationLabel}
        </p>
        <h3 className="mt-1.5 text-[19px] font-semibold leading-[1.3] text-white transition-colors duration-200 group-hover:text-white/85 lg:text-[21px]">
          {opportunity.title}
        </h3>
        <div className="mt-3 flex items-center gap-1.5 text-[13px] font-semibold text-[#ffcc00] transition-[gap] duration-200 group-hover:gap-2.5">
          View opportunity <ArrowIcon className="size-3" />
        </div>
      </div>
    </Link>
  );
}
