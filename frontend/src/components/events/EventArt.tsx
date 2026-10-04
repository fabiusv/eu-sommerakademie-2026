"use client";

import { useState } from "react";
import { KindIcon } from "./icons";

// Soft bloom positions cards rotate through, borrowed from the same idea as the
// homepage's UpcomingEvents glow — kept in white/blue here (not gold) so yellow stays
// reserved for the one Featured card, per the brand's "yellow is rare" rule.
const GLOW_POSITIONS = ["85% 12%", "12% 85%", "88% 88%", "10% 12%", "80% 78%", "18% 20%", "50% 10%", "50% 90%"];

function glowStyle(index: number, featured: boolean) {
  const pos = featured ? "18% 90%" : GLOW_POSITIONS[index % GLOW_POSITIONS.length];
  return {
    backgroundImage: `radial-gradient(120% 120% at ${pos}, color-mix(in srgb, white 20%, transparent) 0%, transparent 55%)`,
  };
}

// Real opportunities usually carry a real photo (`image_url`, sourced from the
// upstream provider — see docs/backend-integration.md §18). When present, show it;
// only fall back to the illustrated gradient+glyph when there's no image or it fails
// to load, rather than always drawing the illustration over real data.
export default function EventArt({
  kind,
  imageUrl,
  index,
  featured = false,
  className = "",
  alt = "",
}: {
  kind: string;
  imageUrl?: string | null;
  index: number;
  featured?: boolean;
  className?: string;
  /**
   * Defaults to "" (decorative): every existing call site places this image
   * inside the same link/card as the event's visible title, so a screen
   * reader announcing both would repeat the title. Pass a real description
   * only where the image is NOT adjacent to that title text (e.g. a
   * standalone detail-page hero).
   */
  alt?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(imageUrl) && !imageFailed;

  // `className` is expected to carry the positioning (both call sites pass `absolute
  // inset-0`) — no `relative` baked in here, since Tailwind resolves conflicting
  // position utilities by generation order, not by string order, and `relative` would
  // otherwise win and collapse this to a zero-height flex child.
  return (
    <div className={`overflow-hidden bg-gradient-to-br from-[#00194f] to-eu-blue ${className}`}>
      {showImage ? (
        // Remote images come from whichever source provider supplied them; domains vary
        // per source and aren't worth committing to a next/image remotePatterns allowlist
        // for this milestone.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl ?? undefined}
          alt={alt}
          loading="lazy"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
        />
      ) : (
        <>
          {/* Glow lives in its own layer — an inline `background-image` here would silently
              overwrite the `bg-gradient-to-br` class above, since inline styles always win
              over stylesheet rules on the same property regardless of specificity. */}
          <div className="absolute inset-0" style={glowStyle(index, featured)} />
          <KindIcon
            kind={kind}
            className={`absolute -right-6 -bottom-6 text-white/15 transition-transform duration-500 ease-out group-hover:scale-105 ${
              featured ? "size-40 lg:size-56" : "size-32"
            }`}
          />
        </>
      )}
      <div className="absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-black/20 to-transparent" />
    </div>
  );
}
