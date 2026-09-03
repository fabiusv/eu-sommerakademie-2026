"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { GeoMarker } from "@/lib/world/types";
import type {
  GlobeCanvasHandle,
  GlobeOffsetTarget,
} from "@/components/world/GlobeCanvas";
import MarkersOverlay, {
  type MarkersFrameApi,
} from "@/components/world/markers/MarkersOverlay";
import GeoDebugOverlay, {
  GEO_DEBUG_LOCATIONS,
} from "@/components/world/markers/GeoDebugOverlay";
import { EUROPE_FOCUS } from "@/components/world/geo";
import { introOffsetYFraction } from "@/components/world/composition";
import Starfield from "./Starfield";

const GlobeCanvas = dynamic(() => import("@/components/world/GlobeCanvas"), {
  ssr: false,
  loading: () => <div className="absolute inset-0" aria-hidden />,
});

export type GlobePhase = "intro" | "transitioning" | "explore";

const OFFSETS: Record<GlobePhase, GlobeOffsetTarget> = {
  intro: { xFraction: 0, yFraction: -1.35 },
  // The former -0.3 x offset existed only to make room for the retired right
  // rail. Keeping both axes at zero makes the single Earth the true visual
  // center of the World discovery surface.
  transitioning: { xFraction: 0, yFraction: 0 },
  explore: { xFraction: 0, yFraction: 0 },
};

const BASE_ZOOM: Record<GlobePhase, number> = {
  // Slightly further out than the old 1 - the hero globe was reading as too
  // dominant over the headline; distance scales inversely with apparent
  // size on a perspective camera, so this trims it down ~12% while staying
  // a strong, premium presence (not the tucked-away 1.4 explore framing).
  intro: 1.12,
  transitioning: 1.4,
  explore: 1.4,
};

const OFFSETS_NARROW: Record<GlobePhase, GlobeOffsetTarget> = {
  intro: { xFraction: 0, yFraction: -0.92 },
  // A very small upward optical correction protects the globe's lower limb
  // from the bottom dock while preserving the same camera/orbit model.
  transitioning: { xFraction: 0, yFraction: -0.1 },
  explore: { xFraction: 0, yFraction: -0.1 },
};

const BASE_ZOOM_NARROW: Record<GlobePhase, number> = {
  intro: 1.12,
  transitioning: 1.35,
  explore: 1.35,
};

const NARROW_QUERY = "(max-width: 1023px)";
const PHONE_QUERY = "(max-width: 767px)";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

// Breathing room between the intro hero copy's measured bottom edge and the
// Earth's visible top edge - brief target is ~8-14vh / 60-140px, whichever
// is tighter at the extremes.
function introGapPxFor(height: number): number {
  return clamp(height * 0.11, 60, 140);
}

declare global {
  interface Window {
    __globeDebugControls?: {
      flyTo: (lat: number, lon: number, zoom?: number) => void;
      getState: () => ReturnType<GlobeCanvasHandle["getDebugState"]>;
    };
  }
}

type GlobeStageProps = {
  phase: GlobePhase;
  markers: GeoMarker[];
  selectedId: string | null;
  entranceStarted: boolean;
  reducedMotion: boolean;
  sceneActive: boolean;
  worldActive: boolean;
  introHeroBottomPx: number | null;
  onEntranceComplete: () => void;
  onTransitionComplete: () => void;
  onSceneReady: () => void;
  onSelectMarker: (marker: GeoMarker) => void;
  onFlyToReady?: (flyTo: (lat: number, lon: number, zoom?: number) => void) => void;
  /**
   * Hands the parent a stable setter for the live Intro->World scroll/swipe
   * gesture (0 = intro framing, 1 = explore framing; null = hand control
   * back to the phase's static resting values). Called once when the globe
   * controls mount, mirroring onFlyToReady - kept entirely imperative (a ref
   * write all the way down into useGlobeControls) so a fast wheel/touch
   * stream never triggers a React re-render on this path.
   */
  onIntroGestureReady?: (setProgress: (progress: number | null) => void) => void;
};

function GlobeStage({
  phase,
  markers,
  selectedId,
  entranceStarted,
  reducedMotion,
  sceneActive,
  worldActive,
  introHeroBottomPx,
  onEntranceComplete,
  onTransitionComplete,
  onSceneReady,
  onSelectMarker,
  onFlyToReady,
  onIntroGestureReady,
}: GlobeStageProps) {
  const globeHandleRef = useRef<GlobeCanvasHandle | null>(null);
  const interactionLayerRef = useRef<HTMLDivElement | null>(null);
  const markerFrameApiRef = useRef<MarkersFrameApi | null>(null);
  const debugFrameApiRef = useRef<MarkersFrameApi | null>(null);
  const [geoDebug, setGeoDebug] = useState(false);
  const [geoDebugCity, setGeoDebugCity] = useState("london");
  const [isNarrow, setIsNarrow] = useState(false);
  const [isPhone, setIsPhone] = useState(false);
  const [pointerPressed, setPointerPressed] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    // URL state is intentionally read once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGeoDebug(query.get("geoDebug") === "1");
    const requestedCity = query.get("geoCity");
    if (requestedCity && GEO_DEBUG_LOCATIONS.some((point) => point.id === requestedCity)) {
      setGeoDebugCity(requestedCity);
    }
  }, []);

  useEffect(() => {
    const update = () => setTabVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const update = () => setIsNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY);
    const update = () => setIsPhone(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // Real viewport dimensions for the intro camera solve below - matchMedia
  // above only tells us which offset *table* to consult, this is what lets
  // the phone-intro framing actually respond to viewport height/aspect
  // instead of a single width bucket.
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(
    null
  );

  useEffect(() => {
    const update = () => setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);

  // Solves the intro globe's vertical offset from the hero copy's actual
  // measured position instead of a static per-breakpoint constant - see
  // introOffsetYFraction for the derivation. Falls back to the tuned static
  // value until the first real measurement lands (first paint / hydration),
  // and only applies at phone widths: tablet/desktop intro framing already
  // reads correctly and isn't part of the reported bug.
  const dynamicPhoneIntroOffset = useMemo(() => {
    if (!isPhone || phase !== "intro" || !viewportSize || introHeroBottomPx == null) {
      return null;
    }
    const yFraction = introOffsetYFraction({
      width: viewportSize.width,
      height: viewportSize.height,
      baseZoom: BASE_ZOOM_NARROW.intro,
      anchorBottomPx: introHeroBottomPx,
      gapPx: introGapPxFor(viewportSize.height),
    });
    return { xFraction: 0, yFraction: clamp(yFraction, -1.55, -0.35) };
  }, [isPhone, phase, viewportSize, introHeroBottomPx]);

  const interactionEnabled = phase === "explore" && worldActive;

  useEffect(() => {
    const element = interactionLayerRef.current;
    if (!element || !interactionEnabled) return;
    const handleWheel = (event: WheelEvent) => {
      globeHandleRef.current?.onWheel(
        event as unknown as React.WheelEvent<HTMLElement>
      );
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [interactionEnabled]);

  useEffect(() => {
    if (!geoDebug) return;
    window.__globeDebugControls = {
      flyTo: (lat, lon, zoom) => {
        const location = GEO_DEBUG_LOCATIONS.find(
          (point) =>
            Math.abs(point.lat - lat) < 1e-4 && Math.abs(point.lon - lon) < 1e-4
        );
        if (location) setGeoDebugCity(location.id);
        globeHandleRef.current?.flyTo(lat, lon, zoom);
      },
      getState: () => globeHandleRef.current?.getDebugState() ?? {
        targetYaw: 0,
        targetPitch: 0,
        renderYaw: 0,
        renderPitch: 0,
        renderRoll: 0,
        targetDistance: 0,
        renderDistance: 0,
        yawVelocity: 0,
        pitchVelocity: 0,
      },
    };
    return () => {
      delete window.__globeDebugControls;
    };
  }, [geoDebug]);

  const flyTo = (lat: number, lon: number, zoom?: number) => {
    globeHandleRef.current?.flyTo(lat, lon, zoom);
  };

  // Registered once (see onControlsReady below) so it must not close over
  // render-scoped state that can go stale - reads the narrow breakpoint
  // live via matchMedia instead of the isNarrow state variable.
  const setIntroGestureProgress = (progress: number | null) => {
    if (progress === null) {
      globeHandleRef.current?.setIntroGesture(null);
      return;
    }
    const narrow = window.matchMedia(NARROW_QUERY).matches;
    const eased = easeOutQuad(clamp(progress, 0, 1));
    const fromOffset = narrow ? OFFSETS_NARROW.intro : OFFSETS.intro;
    const toOffset = narrow ? OFFSETS_NARROW.transitioning : OFFSETS.transitioning;
    const fromZoom = narrow ? BASE_ZOOM_NARROW.intro : BASE_ZOOM.intro;
    const toZoom = narrow ? BASE_ZOOM_NARROW.transitioning : BASE_ZOOM.transitioning;
    globeHandleRef.current?.setIntroGesture({
      offsetX: lerp(fromOffset.xFraction, toOffset.xFraction, eased),
      offsetY: lerp(fromOffset.yFraction, toOffset.yFraction, eased),
      zoom: lerp(fromZoom, toZoom, eased),
    });
  };

  const narrowOffset =
    phase === "intro"
      ? isPhone
        ? dynamicPhoneIntroOffset ?? OFFSETS_NARROW.intro
        : OFFSETS_NARROW.intro
      : !isPhone
        ? { ...OFFSETS_NARROW[phase], yFraction: -0.06 }
        : OFFSETS_NARROW[phase];

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!interactionEnabled) return;
    setPointerPressed(true);
    globeHandleRef.current?.onPointerDown(event);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!interactionEnabled) return;
    globeHandleRef.current?.onPointerMove(event);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    setPointerPressed(false);
    globeHandleRef.current?.onPointerUp(event);
  };

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      data-earth-system="native-r3f"
    >
      <div
        aria-hidden
        data-phase={phase}
        data-entered={entranceStarted}
        className="explore-earth-glow pointer-events-none absolute inset-0"
      />

      <GlobeCanvas
        active={tabVisible && sceneActive}
        offsetTarget={isNarrow ? narrowOffset : OFFSETS[phase]}
        idleRotation={phase !== "transitioning"}
        baseZoom={isNarrow ? BASE_ZOOM_NARROW[phase] : BASE_ZOOM[phase]}
        entranceStarted={entranceStarted}
        transitioning={phase === "transitioning"}
        transitionFocus={EUROPE_FOCUS}
        reducedMotion={reducedMotion}
        dprMax={isNarrow ? 1.25 : 1.5}
        onEntranceComplete={onEntranceComplete}
        onTransitionComplete={onTransitionComplete}
        onSceneReady={onSceneReady}
        onFrame={(info) => {
          markerFrameApiRef.current?.handleFrame(info);
          debugFrameApiRef.current?.handleFrame(info);
        }}
        onControlsReady={(handle) => {
          globeHandleRef.current = handle;
          onFlyToReady?.((lat, lon, zoom) => handle.flyTo(lat, lon, zoom));
          onIntroGestureReady?.(setIntroGestureProgress);
        }}
      >
        <Starfield intensity={phase === "intro" ? 0.72 : 1} reducedMotion={reducedMotion} />
      </GlobeCanvas>

      {geoDebug && <GeoDebugOverlay frameApiRef={debugFrameApiRef} />}

      <div
        ref={interactionLayerRef}
        className="globe-interaction-layer pointer-events-none absolute inset-0 z-[2]"
        data-phase={phase}
        data-pressed={pointerPressed}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={() => setPointerPressed(false)}
      >
        <div className="globe-interaction-surface absolute" aria-hidden />

        <div
          className={`explore-markers-layer pointer-events-none absolute inset-0 ${
            phase === "explore" ? "" : "[&_.world-marker-button]:!pointer-events-none"
          }`}
          aria-hidden={phase === "intro"}
          inert={phase !== "explore"}
        >
          <MarkersOverlay
            markers={markers}
            selectedId={selectedId}
            onSelectPin={onSelectMarker}
            frameApiRef={markerFrameApiRef}
            flyTo={flyTo}
            shouldSuppressClick={() =>
              globeHandleRef.current?.shouldSuppressClick() ?? false
            }
          />
        </div>
      </div>

      {geoDebug && (
        <div className="pointer-events-auto fixed bottom-4 left-1/2 z-[91] flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#7a0057]/20 bg-white/95 p-1.5 text-[10px] font-semibold text-[#4d0038] shadow-lg backdrop-blur">
          <span className="px-2 text-[9px] tracking-[0.14em] text-[#7a0057]/65 uppercase">
            Geo focus
          </span>
          {GEO_DEBUG_LOCATIONS.filter((point) =>
            ["origin", "london", "tokyo", "new-york", "sydney"].includes(point.id)
          ).map((point) => (
            <button
              key={point.id}
              type="button"
              data-geo-focus={point.id}
              aria-pressed={geoDebugCity === point.id}
              onClick={() => {
                setGeoDebugCity(point.id);
                flyTo(point.lat, point.lon, 1.4);
              }}
              className={`rounded-full px-2.5 py-1.5 transition-colors ${
                geoDebugCity === point.id
                  ? "bg-[#7a0057] text-white"
                  : "hover:bg-[#ffe9f8]"
              }`}
            >
              {point.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Memoized: this owns the always-mounted globe Canvas + marker overlays and
// re-renders on every ExploreExperience state change otherwise (surface
// navigation, drag offsets committing, etc.) even though its own props only
// meaningfully change on phase/selection/entrance transitions.
export default memo(GlobeStage);
