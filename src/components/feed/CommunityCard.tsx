import type { CommunityFeedItem } from "@/lib/feed/types";

// Prototype fixture content (see communityFixtures.ts) — same editorial rhythm as
// OpportunityCard (image block, then type below, no bordered box) so the feed reads
// as one continuous system, not two different products stitched together. The only
// deliberate visual tell that this isn't a real backend record is the small
// "Community" label in place of a real event's kind badge, and the lack of a real
// photo — never a claim of real engagement/membership data (brief §10/§12).
const GLOW_POSITIONS = ["82% 15%", "15% 82%", "85% 85%", "14% 16%"];

function fallbackArt(orgName: string, index: number) {
  const initial = orgName.trim().charAt(0).toUpperCase() || "•";
  return (
    <div className="feed-story__art absolute inset-0 overflow-hidden bg-gradient-to-br from-[#101a31] to-[#294a83]">
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(120% 120% at ${GLOW_POSITIONS[index % GLOW_POSITIONS.length]}, color-mix(in srgb, white 20%, transparent) 0%, transparent 55%)`,
        }}
      />
      <span className="absolute -right-4 -bottom-6 text-[140px] font-semibold leading-none text-white/10">{initial}</span>
    </div>
  );
}

export default function CommunityCard({ item, index }: { item: CommunityFeedItem; index: number }) {
  const badge = item.variant === "organization" ? "Community" : "Community update";
  const storyNumber = String(index + 1).padStart(2, "0");

  return (
    <article className="feed-story block">
      <div className="feed-story__media relative w-full overflow-hidden">
        {fallbackArt(item.orgName, index)}
        <div className="feed-story__wash" aria-hidden />
        <span className="feed-story__badge">
          {badge}
        </span>
        <span className="feed-story__number" aria-hidden>{storyNumber}</span>
      </div>

      <div className="feed-story__body">
        <p className="feed-story__meta">
          {item.orgName}
          {item.city && <><span className="feed-story__meta-rule" aria-hidden />{item.city}</>}
          <span className="feed-story__meta-rule" aria-hidden />
          {item.whenLabel}
        </p>
        <h2 className="feed-story__title">{item.title}</h2>
        <p className="feed-story__copy">{item.body}</p>
        <div className="feed-story__action">{item.actionLabel} →</div>
      </div>
    </article>
  );
}
