"use client";

import { memo, useState } from "react";
import Link from "next/link";
import EventArt from "@/components/events/EventArt";
import { ArrowIcon } from "@/components/events/icons";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { COMMUNITY_FIXTURE_ITEMS } from "@/lib/feed/communityFixtures";
import type { CommunityFeedItem } from "@/lib/feed/types";
import type { GeoMarker } from "@/lib/world/types";
import { useOneShotReveal, useTextReveal } from "@/components/ui/textReveal";
import TextRevealLine from "@/components/ui/TextRevealLine";
import EventPreview from "./EventPreview";
import PreviewCard from "./PreviewCard";

type FeedMode = "items" | "community";

function OpportunityStory({ item, index, entered }: { item: OpportunityViewModel; index: number; entered: boolean }) {
  const reveal = useTextReveal(entered, 300 + index * 70);
  return (
    <Link href={`/events/${item.id}`} className="feed-story group">
      <div className="feed-story-art">
        <EventArt kind={item.kind} imageUrl={item.imageUrl} index={index} className="absolute inset-0" />
        <span className={reveal.className} style={reveal.style}>{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div className={`feed-story-copy ${reveal.className}`} style={reveal.style}>
        <p className="feed-story-meta">{item.kindLabel} · {item.whenLabel}</p>
        <h2>{item.title}</h2>
        <p>{item.summaryText}</p>
        <div>{item.locationLabel}<ArrowIcon /></div>
      </div>
    </Link>
  );
}

function MarkerStory({ marker, index, onOpen, entered }: { marker: GeoMarker; index: number; onOpen: (marker: GeoMarker) => void; entered: boolean }) {
  const reveal = useTextReveal(entered, 300 + index * 70);
  const content = (
    <>
      <div className="feed-story-art">
        <EventArt kind={marker.kind} imageUrl={marker.imageUrl} index={index} className="absolute inset-0" />
        <span className={reveal.className} style={reveal.style}>{String(index + 1).padStart(2, "0")}</span>
      </div>
      <div className={`feed-story-copy ${reveal.className}`} style={reveal.style}>
        <p className="feed-story-meta">{marker.kindLabel} · {marker.whenLabel}</p>
        <h2>{marker.title}</h2>
        <p>Discover this opportunity through the Democratic Pulse civic network.</p>
        <div>{marker.locationLabel}<ArrowIcon /></div>
      </div>
    </>
  );
  // Every card is interactable, real backend link or not: markers with a
  // detailHref navigate straight there, the rest open the same in-app
  // preview panel World's globe already uses for marker selection (see
  // onOpen -> EventPreview below) rather than rendering a dead-looking link.
  if (marker.detailHref) {
    return <Link href={marker.detailHref} className="feed-story group">{content}</Link>;
  }
  return (
    <button type="button" className="feed-story group" onClick={() => onOpen(marker)}>
      {content}
    </button>
  );
}

function CommunityStory({ item, index, onOpen, entered }: { item: CommunityFeedItem; index: number; onOpen: (item: CommunityFeedItem) => void; entered: boolean }) {
  const reveal = useTextReveal(entered, 300 + index * 70);
  return (
    <button type="button" className="feed-story feed-community-story" onClick={() => onOpen(item)}>
      <div className="feed-community-art" aria-hidden>
        <span>{item.orgName.charAt(0)}</span>
        <small className={reveal.className} style={reveal.style}>{String(index + 1).padStart(2, "0")}</small>
      </div>
      <div className={`feed-story-copy ${reveal.className}`} style={reveal.style}>
        <p className="feed-story-meta">{item.orgName} · {item.whenLabel}</p>
        <h2>{item.title}</h2>
        <p>{item.body}</p>
        <div>{item.city ?? "European network"}<span aria-hidden>→</span></div>
      </div>
    </button>
  );
}

function FeedSurface({
  active,
  opportunities,
  communityItems,
  markers,
}: {
  active: boolean;
  opportunities: OpportunityViewModel[];
  communityItems: CommunityFeedItem[];
  markers: GeoMarker[];
}) {
  const [mode, setMode] = useState<FeedMode>("items");
  const [previewMarker, setPreviewMarker] = useState<GeoMarker | null>(null);
  const [previewCommunityItem, setPreviewCommunityItem] = useState<CommunityFeedItem | null>(null);
  const visibleCommunity = communityItems.length > 0 ? communityItems : COMMUNITY_FIXTURE_ITEMS;
  const fallbackMarkers = markers.slice(0, 8);
  // Plays once on first arrival at Feed, not on every swipe back - matches
  // Intro's one-shot reveal instead of feeling repetitive on repeat visits.
  const entered = useOneShotReveal(active);
  const eyebrowReveal = useTextReveal(entered, 0);
  const descriptionReveal = useTextReveal(entered, 160);
  const tabsReveal = useTextReveal(entered, 220);

  return (
    <div className="feed-surface-content">
      <header className="feed-heading">
        <div>
          <p className={`surface-eyebrow ${eyebrowReveal.className}`} style={eyebrowReveal.style}>Social discovery</p>
          <h1><TextRevealLine entered={entered} delayMs={60}>Your civic pulse.</TextRevealLine></h1>
          <p className={descriptionReveal.className} style={descriptionReveal.style}>Ideas, organizations and ways to participate, gathered into one continuous European network.</p>
        </div>
        <div className={`feed-switcher ${tabsReveal.className}`} style={tabsReveal.style} role="tablist" aria-label="Feed mode">
          <button type="button" role="tab" aria-selected={mode === "items"} data-active={mode === "items"} onClick={() => setMode("items")}>Items</button>
          <button type="button" role="tab" aria-selected={mode === "community"} data-active={mode === "community"} onClick={() => setMode("community")}>Community</button>
        </div>
      </header>

      <main className="feed-stream" key={mode}>
        {mode === "items" ? (
          opportunities.length > 0 ? opportunities.slice(0, 10).map((item, index) => <OpportunityStory key={item.id} item={item} index={index} entered={entered} />) : fallbackMarkers.length > 0 ? fallbackMarkers.map((marker, index) => <MarkerStory key={marker.id} marker={marker} index={index} onOpen={setPreviewMarker} entered={entered} />) : <div className="surface-empty"><h2>Your discovery feed is ready.</h2><p>New opportunities will appear here when the catalog is available.</p></div>
        ) : (
          <>
            {communityItems.length === 0 && <p className="feed-prototype-note">Community content preview · membership data will connect here later</p>}
            {visibleCommunity.map((item, index) => <CommunityStory key={item.id} item={item} index={index} onOpen={setPreviewCommunityItem} entered={entered} />)}
          </>
        )}
      </main>

      {previewMarker && (
        <div className="world-event-preview-position">
          <EventPreview marker={previewMarker} onClose={() => setPreviewMarker(null)} />
        </div>
      )}
      {previewCommunityItem && (
        <div className="world-event-preview-position">
          <PreviewCard
            key={previewCommunityItem.id}
            kicker={previewCommunityItem.orgName}
            title={previewCommunityItem.title}
            metaLines={[previewCommunityItem.whenLabel, previewCommunityItem.city ?? "European network"]}
            imageKind="RECRUITMENT"
            imageUrl={previewCommunityItem.imageUrl}
            note="Community preview · fixture content"
            onClose={() => setPreviewCommunityItem(null)}
          />
        </div>
      )}
    </div>
  );
}

// Memoized: FeedSurface stays mounted for the whole session (surfaces never
// unmount), so without this it re-renders its full card list on every
// unrelated ExploreExperience state change (World marker selection, other
// surfaces' navigation commits, drag settling, etc).
export default memo(FeedSurface);
