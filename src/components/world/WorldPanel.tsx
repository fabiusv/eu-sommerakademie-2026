"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { GeoMarker } from "@/lib/world/types";
import type { GlobeCanvasHandle } from "./GlobeCanvas";
import MarkersOverlay, { type MarkersFrameApi } from "./markers/MarkersOverlay";
import EventPreview from "./markers/EventPreview";

const GlobeCanvas = dynamic(() => import("./GlobeCanvas"), {
  ssr: false,
  // The shell's own dark gradient is already visible behind this, so an empty
  // placeholder is enough to avoid any flash while the client-only WebGL bundle loads.
  loading: () => <div className="absolute inset-0" aria-hidden />,
});

const HINT_DURATION_MS = 4500;

function OrbitIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="size-3.5 opacity-80" aria-hidden>
      <ellipse cx="8" cy="8" rx="6.4" ry="3" stroke="currentColor" strokeWidth="1.1" />
      <path d="M13.6 7.2 14.4 8.2 13.1 8.8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The globe-specific content only — brand mark, World/Feed mode indicator, and the
// fullscreen root/background all now live one level up, in WorldFeedExperience, since
// they're shared chrome above both panels rather than belonging to World specifically
// (Phase 3 brief §2/§3). Selection state stays local here: WorldPanel never unmounts
// (the shell only translates it off-screen), so it survives a mode switch for free,
// with no state-lifting required (brief §19).
export default function WorldPanel({ markers, active }: { markers: GeoMarker[]; active: boolean }) {
  const [hintVisible, setHintVisible] = useState(true);
  const [selectedMarker, setSelectedMarker] = useState<GeoMarker | null>(null);
  const globeHandleRef = useRef<GlobeCanvasHandle | null>(null);
  const frameApiRef = useRef<MarkersFrameApi | null>(null);

  useEffect(() => {
    if (!hintVisible) return;
    const timer = window.setTimeout(() => setHintVisible(false), HINT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [hintVisible]);

  return (
    <div
      className="world-panel relative h-full w-full overflow-hidden"
      data-selection={selectedMarker ? "active" : "idle"}
      onPointerDownCapture={() => setHintVisible(false)}
      onWheelCapture={() => setHintVisible(false)}
    >
      <GlobeCanvas
        active={active}
        onFrame={(info) => frameApiRef.current?.handleFrame(info)}
        onControlsReady={(handle) => {
          globeHandleRef.current = handle;
        }}
      />

      <MarkersOverlay
        markers={markers}
        selectedId={selectedMarker?.id ?? null}
        onSelectPin={(marker) => setSelectedMarker(marker)}
        frameApiRef={frameApiRef}
        flyTo={(lat, lon, zoom) => globeHandleRef.current?.flyTo(lat, lon, zoom)}
      />

      <div className="world-editorial pointer-events-none" aria-hidden={selectedMarker ? "true" : undefined}>
        <p className="experience-eyebrow">
          <span className="experience-eyebrow__rule" aria-hidden />
          European civic atlas
        </p>
        <p className="world-editorial__title">Europe,<br />in motion.</p>
        <p className="world-editorial__copy">Select a signal to meet the people and ideas shaping public life.</p>
      </div>

      {!selectedMarker && (
        <div className="world-hint-wrap pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
          <div
            className={`world-hint flex items-center gap-2 text-[11px] font-medium ${
              hintVisible ? "opacity-100" : "opacity-0"
            }`}
          >
            <OrbitIcon />
            <span>Drag to explore</span>
          </div>
        </div>
      )}

      {/* Desktop: floats in the negative space right of the (left-of-center) globe.
          Mobile: a partial-height bottom sheet, globe still visible above it — see
          Phase 2 brief §11/§12. Same EventPreview content either way. */}
      {selectedMarker && (
        <div className="world-preview-position pointer-events-none absolute z-20 flex justify-center">
          <div className="world-preview-scroll w-full overflow-y-auto">
            <EventPreview marker={selectedMarker} onClose={() => setSelectedMarker(null)} />
          </div>
        </div>
      )}
    </div>
  );
}
