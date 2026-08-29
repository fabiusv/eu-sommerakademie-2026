"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import EventArt from "@/components/events/EventArt";
import { ArrowIcon, ClearIcon } from "@/components/events/icons";
import { useMountReveal, useTextReveal } from "@/components/ui/textReveal";

// Generic presentational shell behind the "world-event-preview" overlay -
// originally EventPreview's own markup, extracted so Feed can reuse the same
// in-app detail panel for content that has no real backend route (fixture
// markers/community items) instead of either faking a URL or leaving them
// inert. EventPreview.tsx is now a thin GeoMarker-specific adapter over this.
export default function PreviewCard({
  kicker,
  title,
  metaLines,
  imageKind,
  imageUrl,
  href,
  note,
  onClose,
}: {
  kicker: string;
  title: string;
  metaLines: string[];
  imageKind: string;
  imageUrl: string | null;
  href?: string;
  note?: string;
  onClose: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The panel itself already animates in as a whole (see .world-event-preview's
  // own `preview-in` keyframe in globals.css); this replays independently on
  // every mount (each open is a fresh instance, keyed by id at the call
  // site) to give the title/metadata their own brief reveal just after.
  const entered = useMountReveal();
  const titleReveal = useTextReveal(entered, 90);
  const metaReveal = useTextReveal(entered, 150);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [title]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <aside className="world-event-preview pointer-events-auto" role="dialog" aria-label="Preview">
      <div className="world-event-preview-media">
        <EventArt kind={imageKind} imageUrl={imageUrl} index={0} className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#071536]/35 to-transparent" />
      </div>
      <div className="world-event-preview-body">
        <div className="world-event-preview-kicker">
          <span>{kicker}</span>
          <button type="button" onClick={onClose} aria-label="Close preview">
            <ClearIcon />
          </button>
        </div>
        <h2 ref={headingRef} tabIndex={-1} className={titleReveal.className} style={titleReveal.style}>{title}</h2>
        {metaLines.map((line) => (
          <p key={line} className={metaReveal.className} style={metaReveal.style}>{line}</p>
        ))}
        {href ? (
          <Link href={href} className="world-event-preview-link">
            Open event <ArrowIcon />
          </Link>
        ) : (
          <span className="world-event-preview-note">{note ?? "Geographic preview"}</span>
        )}
      </div>
    </aside>
  );
}
