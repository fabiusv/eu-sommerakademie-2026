"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { GeoMarker } from "@/lib/world/types";
import EventArt from "@/components/events/EventArt";
import { ArrowIcon, ClearIcon } from "@/components/events/icons";

// A compact preview, not a detail page: only what helps someone decide whether to tap
// through (§10 of the Phase 2 brief). Reuses EventArt/icons from the existing /events
// stack rather than rebuilding image-fallback logic — same visual family, one source
// of truth for "what does an opportunity look like."
export default function EventPreview({ marker, onClose }: { marker: GeoMarker; onClose: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [marker.id]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      key={marker.id}
      role="dialog"
      aria-label="Opportunity preview"
      className="pointer-events-auto flex w-full flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#0b1330]/95 shadow-[0_20px_60px_rgba(0,0,0,0.55)] backdrop-blur-md motion-safe:animate-[preview-in_0.32s_ease-out] lg:w-[360px] lg:rounded-2xl"
    >
      {marker.imageUrl && (
        <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden">
          <EventArt kind={marker.kind} imageUrl={marker.imageUrl} index={0} className="absolute inset-0" />
        </div>
      )}

      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-[16px] font-semibold leading-snug text-white outline-none"
          >
            {marker.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="-mr-1 -mt-1 shrink-0 rounded-full p-1.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ClearIcon className="size-3.5" />
          </button>
        </div>

        <p className="text-[13px] text-white/60">
          {marker.whenLabel}
          {marker.city ? ` · ${marker.city}` : ""}
        </p>

        <div className="flex flex-wrap gap-2 text-[11px] font-medium">
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/75">{marker.kindLabel}</span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/75">{marker.participationModeLabel}</span>
        </div>

        {marker.detailHref ? (
          <Link
            href={marker.detailHref}
            className="mt-1 inline-flex items-center gap-1.5 self-start text-[13px] font-semibold text-[#ffcc00] transition-[gap] hover:gap-2.5"
          >
            View opportunity <ArrowIcon className="size-3" />
          </Link>
        ) : (
          <p className="mt-1 text-[12px] text-white/35">Sample marker for layout testing — no detail page.</p>
        )}
      </div>
    </div>
  );
}
