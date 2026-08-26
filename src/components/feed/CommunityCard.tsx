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
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-[#00194f] to-eu-blue">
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

  return (
    <div className="block">
      <div className="relative aspect-[3/2] w-full overflow-hidden rounded-2xl">
        {fallbackArt(item.orgName, index)}
        <div className="absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-black/20 to-transparent" />
        <span className="absolute bottom-3 left-3 rounded-full bg-black/45 px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-white backdrop-blur-sm">
          {badge}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-[13px] font-medium text-white/50">
          {item.orgName}
          {item.city ? ` · ${item.city}` : ""} · {item.whenLabel}
        </p>
        <h3 className="mt-1.5 text-[19px] font-semibold leading-[1.3] text-white lg:text-[21px]">{item.title}</h3>
        <p className="mt-2 text-[14px] leading-[1.5] text-white/60">{item.body}</p>
        <div className="mt-3 text-[13px] font-semibold text-white/70">{item.actionLabel} →</div>
      </div>
    </div>
  );
}
