"use client";

import Link from "next/link";
import type { GeoMarker } from "@/lib/world/types";
import EventArt from "@/components/events/EventArt";
import type { ExploreTab } from "./ExploreTopNav";
import { ArrowCornerIcon } from "./icons";

const SECTION_COPY: Record<
  ExploreTab,
  { eyebrow: string; title: string; description: string }
> = {
  events: {
    eyebrow: "Open opportunities",
    title: "Events across Europe",
    description: "Meet, learn, and take part in initiatives near you.",
  },
  news: {
    eyebrow: "Civic field notes",
    title: "News from the network",
    description: "Follow ideas and participation moving between cities.",
  },
  institutions: {
    eyebrow: "European network",
    title: "Institutions on the map",
    description: "Find the public institutions shaping shared decisions.",
  },
};

function TrayCard({
  marker,
  index,
  selected,
  onSelect,
}: {
  marker: GeoMarker;
  index: number;
  selected: boolean;
  onSelect: (marker: GeoMarker) => void;
}) {
  const content = (
    <>
      <div className="explore-tray-card-art">
        <EventArt
          kind={marker.kind}
          imageUrl={marker.imageUrl}
          index={index}
          className="absolute inset-0"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#031438]/16 to-transparent" />
        <span>{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div className="explore-tray-card-copy">
        <p>{marker.kindLabel}</p>
        <h3>{marker.title}</h3>
        <div>
          <span>{marker.locationLabel}</span>
          <ArrowCornerIcon className="size-3 shrink-0" />
        </div>
      </div>
    </>
  );

  const className = "explore-tray-card group";

  if (marker.detailHref) {
    return (
      <Link
        href={marker.detailHref}
        className={className}
        data-selected={selected}
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(marker)}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={className}
      data-selected={selected}
      aria-pressed={selected}
      onClick={() => onSelect(marker)}
    >
      {content}
    </button>
  );
}

export default function ExploreContentTray({
  activeTab,
  items,
  selectedId,
  open,
  onSelect,
}: {
  activeTab: ExploreTab;
  items: GeoMarker[];
  selectedId: string | null;
  open: boolean;
  onSelect: (marker: GeoMarker) => void;
}) {
  const copy = SECTION_COPY[activeTab];

  return (
    <section
      id="explore-section-content"
      aria-label={copy.title}
      aria-hidden={!open}
      inert={!open}
      className="explore-content-tray"
      data-open={open}
    >
      <div className="explore-content-tray-heading">
        <div>
          <p>{copy.eyebrow}</p>
          <h2>{copy.title}</h2>
        </div>
        <p>{copy.description}</p>
        <span>{String(items.length).padStart(2, "0")} signals</span>
      </div>

      <div className="explore-tray-scroll" role="list">
        {items.map((marker, index) => (
          <div key={marker.id} role="listitem">
            <TrayCard
              marker={marker}
              index={index}
              selected={marker.id === selectedId}
              onSelect={onSelect}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
