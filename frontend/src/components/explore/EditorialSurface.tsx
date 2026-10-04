import { memo } from "react";
import type { GeoMarker } from "@/lib/world/types";
import { useOneShotReveal, useTextReveal } from "@/components/ui/textReveal";
import TextRevealLine from "@/components/ui/TextRevealLine";

function EditorialCard({ item, index, entered }: { item: GeoMarker; index: number; entered: boolean }) {
  const reveal = useTextReveal(entered, 260 + index * 75);
  return (
    <article className="editorial-card">
      <div className={`editorial-card-number ${reveal.className}`} style={reveal.style}>{String(index + 1).padStart(2, "0")}</div>
      <div className={reveal.className} style={reveal.style}>
        <p>{item.kindLabel} · {item.whenLabel}</p>
        <h2>{item.title}</h2>
        <span>{item.locationLabel}</span>
      </div>
    </article>
  );
}

function EditorialSurface({
  active,
  kind,
  items,
}: {
  active: boolean;
  kind: "news" | "institutions";
  items: GeoMarker[];
}) {
  const isNews = kind === "news";
  // Plays once on first arrival at this surface, not on every swipe back.
  const entered = useOneShotReveal(active);
  const eyebrowReveal = useTextReveal(entered, 0);
  const descriptionReveal = useTextReveal(entered, 160);
  return (
    <div className="editorial-surface-content">
      <header className="editorial-heading">
        <p className={`surface-eyebrow ${eyebrowReveal.className}`} style={eyebrowReveal.style}>{isNews ? "European field notes" : "Public network"}</p>
        <h1><TextRevealLine entered={entered} delayMs={60}>{isNews ? "News moving Europe." : "Institutions, within reach."}</TextRevealLine></h1>
        <p className={descriptionReveal.className} style={descriptionReveal.style}>{isNews ? "Signals and stories from civic life across the continent." : "A clear path into the institutions shaping shared decisions."}</p>
      </header>
      <main className="editorial-grid">
        {items.map((item, index) => <EditorialCard key={item.id} item={item} index={index} entered={entered} />)}
      </main>
    </div>
  );
}

// Memoized: two always-mounted instances (news/institutions) re-render
// otherwise on every unrelated ExploreExperience state change.
export default memo(EditorialSurface);
