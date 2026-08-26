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
    // Move assistive-technology focus to the selected opportunity without allowing
    // the browser to pan the fixed World shell (especially visible with the mobile
    // bottom sheet and in headless visual QA).
    headingRef.current?.focus({ preventScroll: true });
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
      className="event-preview pointer-events-auto flex w-full flex-col overflow-hidden"
    >
      {marker.imageUrl && (
        <div className="event-preview__media relative w-full shrink-0 overflow-hidden">
          <EventArt kind={marker.kind} imageUrl={marker.imageUrl} index={0} className="event-preview__art absolute inset-0" />
          <div className="event-preview__image-wash" aria-hidden />
        </div>
      )}

      <div className="event-preview__body flex flex-col">
        <div className="event-preview__kicker flex items-center justify-between gap-3">
          <p className="experience-eyebrow">
            <span className="event-preview__signal" aria-hidden />
            Selected opportunity
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="event-preview__close shrink-0"
          >
            <ClearIcon className="size-3.5" />
          </button>
        </div>

        <div className="event-preview__classification flex items-center">
          <span>{marker.kindLabel}</span>
          <span className="event-preview__classification-rule" aria-hidden />
          <span>{marker.participationModeLabel}</span>
        </div>

        <div className="event-preview__heading-row flex items-start justify-between gap-3">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="event-preview__title outline-none"
          >
            {marker.title}
          </h2>
        </div>

        <div className="event-preview__meta">
          <p>{marker.whenLabel}</p>
          {marker.locationLabel && <p>{marker.locationLabel}</p>}
        </div>

        {marker.detailHref ? (
          <Link
            href={marker.detailHref}
            className="event-preview__link inline-flex items-center justify-between"
          >
            View opportunity <ArrowIcon className="size-3" />
          </Link>
        ) : (
          <p className="event-preview__fixture-note">Sample marker for layout testing — no detail page.</p>
        )}
      </div>
    </div>
  );
}
