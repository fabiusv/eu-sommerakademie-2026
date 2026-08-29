"use client";

import { useRef, useState } from "react";
import FullScreenMenu from "@/components/home/FullScreenMenu";
import PulseMark from "@/components/home/PulseMark";
import type { GeoMarker } from "@/lib/world/types";
import { useMountReveal, useTextReveal } from "@/components/ui/textReveal";
import BottomNavigation from "./BottomNavigation";
import EventPreview from "./EventPreview";
import type { AppSurface } from "./appView";
import { HamburgerIcon } from "./icons";

// Re-keyed by activeSurface at the call site below, so this remounts (and
// its brief minimal fade replays) on every surface switch rather than the
// label text just snapping to the new value.
function SurfaceLabel({ activeSurface }: { activeSurface: AppSurface }) {
  const entered = useMountReveal();
  const reveal = useTextReveal(entered, 0, "minimal");
  return (
    <div className="app-surface-label" aria-live="polite">
      <span />
      <span className={reveal.className} style={reveal.style}>{activeSurface}</span>
    </div>
  );
}

export default function ExploreScreen({
  activeSurface,
  onNavigate,
  selectedMarker,
  onClosePreview,
  entered,
}: {
  activeSurface: AppSurface;
  onNavigate: (surface: AppSurface) => void;
  selectedMarker: GeoMarker | null;
  onClosePreview: () => void;
  entered: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const brandReveal = useTextReveal(entered, 0);

  return (
    <div className="app-chrome pointer-events-none fixed inset-0 z-30" data-visible={entered} aria-hidden={!entered} inert={!entered}>
      <div className="app-topbar absolute inset-x-0 top-0 flex items-center justify-between">
        <button type="button" className="app-brand pointer-events-auto" onClick={() => onNavigate("world")} aria-label="Go to World">
          <PulseMark className="size-4 text-[var(--explore-accent)]" />
          <span className={brandReveal.className} style={brandReveal.style}>Democratic Pulse</span>
        </button>
        <SurfaceLabel key={activeSurface} activeSurface={activeSurface} />
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          className="explore-menu-button pointer-events-auto text-[var(--explore-ink)]"
        >
          <HamburgerIcon open={menuOpen} />
        </button>
      </div>

      {activeSurface === "world" && selectedMarker && (
        <div className="world-event-preview-position">
          <EventPreview marker={selectedMarker} onClose={onClosePreview} />
        </div>
      )}

      <BottomNavigation active={activeSurface} onNavigate={onNavigate} visible={entered} />
      <FullScreenMenu open={menuOpen} onClose={() => setMenuOpen(false)} triggerRef={triggerRef} overlayChrome />
    </div>
  );
}
