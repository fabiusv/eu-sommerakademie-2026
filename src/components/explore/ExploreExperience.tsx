"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom";
import type { GeoMarker } from "@/lib/world/types";
import type { ExperienceCatalogStatus } from "@/lib/experience/loadExperienceData";
import HyperspacePreloader from "@/components/preloader/HyperspacePreloader";
import EarthModelDebugCanvas from "@/components/world/EarthModelDebugCanvas";
import { EARTH_MODEL_URL } from "@/components/world/earthModel";
import GlobeStage, { type GlobePhase } from "./globe/GlobeStage";
import IntroScreen from "./IntroScreen";
import ExploreScreen from "./ExploreScreen";
import type { ExploreTab } from "./ExploreTopNav";
import { newsFixtures } from "./content/newsFixtures";
import { institutionsFixtures } from "./content/institutionsFixtures";

export default function ExploreExperience({
  catalogStatus,
  markers,
}: {
  catalogStatus: ExperienceCatalogStatus;
  markers: GeoMarker[];
}) {
  const [earthModelDebug, setEarthModelDebug] = useState(false);
  const [phase, setPhase] = useState<GlobePhase>("intro");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [pageRevealed, setPageRevealed] = useState(false);
  const [globeEntranceStarted, setGlobeEntranceStarted] = useState(false);
  const [globeEntranceComplete, setGlobeEntranceComplete] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [activeTab, setActiveTab] = useState<ExploreTab>("events");
  const flyToRef = useRef<((lat: number, lon: number, zoom?: number) => void) | null>(null);

  // Kicks off the GLB fetch as early as this component renders, in parallel
  // with everything else - loadEarthModel() (earthModel.ts) would otherwise
  // only start its fetch once GlobeCanvas's dynamic import resolves and Earth
  // mounts inside it, which is strictly later than this render. React's float
  // API is meant to be called during render, not in an effect. crossOrigin
  // must be set even for a same-origin url: `as="fetch"` preloads are always
  // CORS requests, and without it the credentials mode won't match
  // GLTFLoader's own fetch (three's FileLoader defaults to "same-origin"
  // credentials), so the browser silently re-fetches instead of reusing it.
  ReactDOM.preload(EARTH_MODEL_URL, { as: "fetch", crossOrigin: "anonymous" });

  const activeItems = useMemo(() => {
    if (activeTab === "news") return newsFixtures;
    if (activeTab === "institutions") return institutionsFixtures;
    return markers;
  }, [activeTab, markers]);

  const sectionCounts = useMemo<Record<ExploreTab, number>>(
    () => ({
      events: markers.length,
      news: newsFixtures.length,
      institutions: institutionsFixtures.length,
    }),
    [markers.length]
  );

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    // URL state is intentionally read once after hydration, matching
    // GlobeStage's geoDebug flag.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEarthModelDebug(query.get("earthModelDebug") === "1");
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let cancelled = false;
    document.fonts.ready.then(() => {
      if (!cancelled) setFontsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!pageRevealed) return;
    const timer = window.setTimeout(() => setGlobeEntranceStarted(true), 440);
    return () => window.clearTimeout(timer);
  }, [pageRevealed]);

  const handleStart = () => {
    if (phase !== "intro" || !globeEntranceComplete) return;
    setPhase("transitioning");
  };

  // Selecting an item in the bottom content tray highlights its attached
  // marker and eases the existing orbit camera toward it. flyTo's zoom is
  // intentionally left undefined so section browsing never changes the
  // visitor's current zoom level (see useGlobeControls.ts).
  const handleSelectItem = useCallback(
    (marker: GeoMarker) => {
      if (phase !== "explore") return;
      setSelectedId(marker.id);
      flyToRef.current?.(marker.lat, marker.lon);
    },
    [phase]
  );

  const handleTabChange = useCallback((tab: ExploreTab) => {
    setSelectedId(null);
    setActiveTab(tab);
  }, []);

  if (earthModelDebug) return <EarthModelDebugCanvas />;

  return (
    <div className="explore-experience fixed inset-0 overflow-hidden bg-[var(--explore-bg)] text-[var(--explore-ink)] select-none">
      <div className="explore-orbit-motif pointer-events-none absolute inset-0" aria-hidden />

      <GlobeStage
        phase={phase}
        markers={activeItems}
        selectedId={selectedId}
        entranceStarted={globeEntranceStarted}
        reducedMotion={reducedMotion}
        onEntranceComplete={() => setGlobeEntranceComplete(true)}
        onTransitionComplete={() => setPhase("explore")}
        onSceneReady={() => setSceneReady(true)}
        onSelectMarker={(marker) => setSelectedId(marker.id)}
        onFlyToReady={(flyTo) => {
          flyToRef.current = flyTo;
        }}
      />

      <div
        className={`absolute inset-0 z-10 transition-opacity duration-[420ms] ease-out ${
          phase === "intro" && pageRevealed ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-hidden={phase !== "intro"}
        inert={phase !== "intro"}
      >
        <IntroScreen
          onStart={handleStart}
          entered={pageRevealed}
          canStart={globeEntranceComplete}
        />
      </div>

      <ExploreScreen
        items={activeItems}
        counts={sectionCounts}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        selectedId={selectedId}
        onSelectItem={handleSelectItem}
        phase={phase}
      />

      {catalogStatus === "unavailable" && phase !== "intro" && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-6">
          <p
            role="alert"
            className="rounded-md border border-[var(--explore-line)] bg-[var(--explore-surface)] px-4 py-2.5 text-center text-[12px] font-medium text-[var(--explore-ink-secondary)] shadow-sm"
          >
            Opportunities couldn&rsquo;t be loaded right now. Please try again later.
          </p>
        </div>
      )}

      <HyperspacePreloader
        ready={sceneReady && fontsReady}
        onComplete={() => setPageRevealed(true)}
      />
    </div>
  );
}
