"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import type { CommunityFeedItem } from "@/lib/feed/types";
import type { GeoMarker } from "@/lib/world/types";
import type { ExperienceCatalogStatus } from "@/lib/experience/loadExperienceData";
import PreloaderOverlay from "@/components/preloader/PreloaderOverlay";
import { useReducedMotion } from "@/lib/useReducedMotion";
import EarthModelDebugCanvas from "@/components/world/EarthModelDebugCanvas";
import { EARTH_MODEL_URL, loadEarthModel } from "@/components/world/earthModel";
import { scheduleIdle, cancelIdle, type IdleHandle } from "@/lib/scheduleIdle";
import GlobeStage, { type GlobePhase } from "./globe/GlobeStage";
import IntroScreen from "./IntroScreen";
import ExploreScreen from "./ExploreScreen";
import FeedSurface from "./FeedSurface";
import EditorialSurface from "./EditorialSurface";
import { newsFixtures } from "./content/newsFixtures";
import { institutionsFixtures } from "./content/institutionsFixtures";
import {
  adjacentSurface,
  clampSurfaceDrag,
  pathForSurface,
  resolveSurfaceSwipe,
  surfaceForPath,
  surfaceIndex,
  type AppSurface,
} from "./appView";

const POINTER_DEADZONE_PX = 9;
const POINTER_AXIS_RATIO = 1.25;
const WHEEL_AXIS_RATIO = 1.5;
const WHEEL_MIN_DELTA = 4;
const WHEEL_SETTLE_MS = 145;
const WHEEL_COOLDOWN_MS = 440;

// Floor on how soon the Earth is allowed to rise, measured from the moment
// its background loading actually starts (earthMountReady flipping true -
// see the scheduling effect below), independent of how fast sceneReady
// itself arrives. GlobeCanvas's SceneReadiness gate already proves the
// scene is warm/stable before reporting sceneReady, but a very fast/warm
// cache load can satisfy that gate in only a couple hundred ms - too early
// for the "deliberate, premium pause" the Intro is meant to read as. This
// mirrors PreloaderOverlay's own MIN_PRELOAD_MS floor pattern exactly: it
// never blocks past whenever sceneReady actually goes true, it only stops
// the entrance from starting earlier than this.
const MIN_EARTH_PREPARE_MS = 1500;

// How long to leave hyperspace's own establishing frames alone before even
// considering background Earth work - mirrors PreloaderOverlay's own
// ESTABLISH_END_MS phase so the two never fight over the same early frames.
const EARTH_PREP_KICKOFF_FLOOR_MS = 300;
// Worst-case bound on how long the idle-callback kickoff below waits for a
// genuinely idle main-thread gap before firing anyway - if hyperspace is
// pegged the whole time, prep still has to start eventually.
const EARTH_PREP_KICKOFF_IDLE_TIMEOUT_MS = 1200;

type PointerDrag = {
  pointerId: number | null;
  locked: "x" | "y" | null;
  startX: number;
  startY: number;
  lastX: number;
  lastT: number;
  velocity: number;
  offset: number;
};

export default function ExploreExperience({
  catalogStatus,
  markers,
  opportunities,
  communityItems,
  initialSurface = null,
}: {
  catalogStatus: ExperienceCatalogStatus;
  markers: GeoMarker[];
  opportunities: OpportunityViewModel[];
  communityItems: CommunityFeedItem[];
  initialSurface?: AppSurface | null;
}) {
  const directEntry = initialSurface !== null;
  const [earthModelDebug, setEarthModelDebug] = useState(false);
  const [phase, setPhase] = useState<GlobePhase>(directEntry ? "explore" : "intro");
  const [activeSurface, setActiveSurface] = useState<AppSurface>(initialSurface ?? "world");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [pageRevealed, setPageRevealed] = useState(false);
  // Direct entry (a hard load on /world, /feed, ...) has no Intro shell to
  // defer behind - the World surface can be the very thing that's visible
  // the instant the preloader exits, so the heavy globe mounts immediately
  // there, same as before. Only the default "/" -> Intro path defers it.
  const [earthMountReady, setEarthMountReady] = useState(directEntry);
  const [globeEntranceStarted, setGlobeEntranceStarted] = useState(false);
  const [globeEntranceComplete, setGlobeEntranceComplete] = useState(directEntry);
  const [introHeroBottomPx, setIntroHeroBottomPx] = useState<number | null>(null);
  const reducedMotion = useReducedMotion();
  const [surfaceAnimating, setSurfaceAnimating] = useState(false);
  const deckRef = useRef<HTMLDivElement>(null);
  const activeSurfaceRef = useRef(activeSurface);
  const surfaceTimerRef = useRef<number | undefined>(undefined);
  const wheelTimerRef = useRef<number | undefined>(undefined);
  const wheelOffsetRef = useRef(0);
  const wheelCooldownRef = useRef(0);
  const dragRef = useRef<PointerDrag>({
    pointerId: null,
    locked: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastT: 0,
    velocity: 0,
    offset: 0,
  });
  // Pointermove/wheel can fire faster than the display's own frame cadence
  // on some devices/browsers; batching the live drag offset through a single
  // pending-value ref + one rAF flush keeps the actual --app-offset write to
  // once per rendered frame instead of once per input event.
  const pendingOffsetRef = useRef<number | null>(null);
  const offsetRafRef = useRef<number | null>(null);
  // Timestamp of the moment earthMountReady flips true - i.e. when the Earth
  // actually starts loading in the background. Null until then; read by the
  // entrance-trigger effect below to enforce MIN_EARTH_PREPARE_MS.
  const earthPrepStartRef = useRef<number | null>(null);

  ReactDOM.preload(EARTH_MODEL_URL, { as: "fetch", crossOrigin: "anonymous" });

  const selectedMarker = useMemo(
    () => markers.find((marker) => marker.id === selectedId) ?? null,
    [markers, selectedId]
  );

  useEffect(() => {
    // Reference point for every other "earth:*" mark - see earthModel.ts and
    // GlobeCanvas.tsx's SceneReadiness for the rest of the staged-pipeline
    // marks this lines up against in the Performance panel.
    performance.mark("app:mount");
  }, []);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    // URL debug state is intentionally read once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEarthModelDebug(query.get("earthModelDebug") === "1");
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
    if (directEntry) {
      // Direct entry already waited for sceneReady before the preloader let
      // pageRevealed happen at all (see the PreloaderOverlay `ready` prop
      // below), so the Earth is already loaded here - just start the rise on
      // the same short beat as before.
      const timer = window.setTimeout(() => {
        performance.mark("earth:entrance-start");
        setGlobeEntranceStarted(true);
      }, 80);
      return () => window.clearTimeout(timer);
    }
    // Standard flow: the Earth now loads *after* the Intro is visible (see
    // the earthMountReady scheduling effect below), so sceneReady is the
    // real gate. On top of that, enforce MIN_EARTH_PREPARE_MS from whenever
    // background loading actually started - a fast/warm cache can satisfy
    // sceneReady well under that floor, and starting the rise the instant
    // it does would read as the Earth appearing "too early" again even
    // though every readiness signal is genuinely true.
    if (!sceneReady) return;
    const prepStart = earthPrepStartRef.current;
    const elapsed = prepStart === null ? MIN_EARTH_PREPARE_MS : performance.now() - prepStart;
    const remaining = Math.max(0, MIN_EARTH_PREPARE_MS - elapsed);
    let raf = 0;
    // The floor is served with a plain timer, but the actual state flip
    // always lands inside a fresh rAF - never on the same tick as whatever
    // just made sceneReady/the timer fire - so the entrance never starts on
    // the same frame as a final shader compile, texture upload, or a large
    // React commit landing right on top of the sceneReady transition.
    const timer = window.setTimeout(() => {
      raf = requestAnimationFrame(() => {
        performance.mark("earth:entrance-start");
        setGlobeEntranceStarted(true);
      });
    }, remaining);
    return () => {
      window.clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [directEntry, pageRevealed, sceneReady]);

  useEffect(() => {
    if (directEntry || !pageRevealed || earthMountReady) return;
    let cancelled = false;
    let idleHandle: IdleHandle | null = null;
    let secondFrame = 0;

    // Two rAFs guarantee the Intro has actually painted a stable frame (or
    // two) before the heavy globe bundle/Canvas mount/shader warm-up is
    // scheduled - mounting it in the same commit as the Intro reveal would
    // put both on the browser's plate for the same frame. Note this only
    // gates the GPU-facing subtree (GlobeStage/Canvas/SceneReadiness); the
    // Earth model's own network fetch + parse + texture prep already started
    // earlier in the background-prep effect below and is likely well
    // underway (or finished) by the time this fires - see that effect's
    // comment for why the two are deliberately decoupled.
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (cancelled) return;
        idleHandle = scheduleIdle(() => {
          if (cancelled) return;
          earthPrepStartRef.current = performance.now();
          performance.mark("earth:canvas-mount-requested");
          setEarthMountReady(true);
        }, 300);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      if (idleHandle !== null) cancelIdle(idleHandle);
    };
  }, [directEntry, pageRevealed, earthMountReady]);

  // Earth STAGE 0-4 kickoff: module/network/parse/texture prep begins here,
  // quietly, during hyperspace itself - well before the Intro is even
  // visible. This is deliberately decoupled from the effect above, which
  // only gates STAGE 5+ (mounting the GlobeStage/Canvas subtree, and with it
  // GPU texture upload + shader compile + the stable-frame warm-up gate in
  // GlobeCanvas's SceneReadiness). loadEarthModel() is a module-level
  // singleton promise (see earthModel.ts) - calling it here just starts the
  // one real fetch+parse+downsample pipeline as early as practical; Earth's
  // own effect later (inside GlobeStage, once earthMountReady flips) awaits
  // that exact same promise, so nothing is fetched or parsed twice, and
  // often it has already resolved by the time the Canvas exists at all.
  // Warming the dynamically-imported GlobeCanvas chunk (three.js + R3F +
  // globe controls - the heaviest JS on this page) the same way means its
  // module graph is already evaluated and cached by then too, instead of a
  // synchronous chunk-eval landing on the same frame as the Canvas mount.
  //
  // A flat floor keeps this off hyperspace's own establishing frames (it
  // mirrors PreloaderOverlay's own early "establish" phase), then
  // requestIdleCallback (setTimeout fallback) only actually fires the
  // kickoff once the main thread reports spare time between hyperspace's rAF
  // frames - it backs off on its own rather than forcing this work into a
  // frame hyperspace's own animation needs.
  useEffect(() => {
    if (directEntry) return; // direct entry mounts the globe immediately anyway
    let cancelled = false;
    let idleHandle: IdleHandle | null = null;

    const floor = window.setTimeout(() => {
      if (cancelled) return;
      idleHandle = scheduleIdle(() => {
        if (cancelled) return;
        void loadEarthModel();
        void import("@/components/world/GlobeCanvas");
      }, EARTH_PREP_KICKOFF_IDLE_TIMEOUT_MS);
    }, EARTH_PREP_KICKOFF_FLOOR_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(floor);
      if (idleHandle !== null) cancelIdle(idleHandle);
    };
  }, [directEntry]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => () => {
    window.clearTimeout(surfaceTimerRef.current);
    window.clearTimeout(wheelTimerRef.current);
    if (offsetRafRef.current !== null) cancelAnimationFrame(offsetRafRef.current);
  }, []);

  // Stable identities for GlobeStage's callback props - GlobeStage is
  // React.memo'd (it owns the always-mounted globe Canvas), and inline arrow
  // props would give it a new prop identity every ExploreExperience
  // re-render, defeating the memo on every surface navigation.
  const handleGlobeEntranceComplete = useCallback(() => setGlobeEntranceComplete(true), []);
  const handleHeroBottomChange = useCallback((bottomPx: number) => setIntroHeroBottomPx(bottomPx), []);
  const handleGlobeTransitionComplete = useCallback(() => setPhase("explore"), []);
  const handleSceneReady = useCallback(() => setSceneReady(true), []);
  const handleSelectMarker = useCallback((marker: GeoMarker) => setSelectedId(marker.id), []);
  const handleClosePreview = useCallback(() => setSelectedId(null), []);

  const setDeckOffset = useCallback((surface: AppSurface, liveOffsetPx?: number) => {
    const deck = deckRef.current;
    if (!deck) return;
    const base = -surfaceIndex(surface) * 100;
    deck.style.setProperty(
      "--app-offset",
      liveOffsetPx === undefined ? `${base}vw` : `calc(${base}vw + ${liveOffsetPx}px)`
    );
  }, []);

  const flushDeckOffset = useCallback(() => {
    offsetRafRef.current = null;
    const pending = pendingOffsetRef.current;
    if (pending === null) return;
    pendingOffsetRef.current = null;
    setDeckOffset(activeSurfaceRef.current, pending);
  }, [setDeckOffset]);

  // Live drag offset writes (pointermove/wheel) go through this instead of
  // calling setDeckOffset directly - coalesces however many input events
  // land in a frame into a single --app-offset write per rendered frame.
  const scheduleDeckOffset = useCallback((offsetPx: number) => {
    pendingOffsetRef.current = offsetPx;
    if (offsetRafRef.current === null) {
      offsetRafRef.current = requestAnimationFrame(flushDeckOffset);
    }
  }, [flushDeckOffset]);

  const cancelPendingDeckOffset = useCallback(() => {
    if (offsetRafRef.current !== null) {
      cancelAnimationFrame(offsetRafRef.current);
      offsetRafRef.current = null;
    }
    pendingOffsetRef.current = null;
  }, []);

  const navigate = useCallback((
    next: AppSurface,
    options: { history?: "push" | "replace" | "none"; focus?: boolean } = {}
  ) => {
    if (phase !== "explore") return;
    const { history = "push" } = options;
    const previous = activeSurfaceRef.current;
    const deck = deckRef.current;

    deck?.removeAttribute("data-dragging");
    delete document.body.dataset.dragging;
    // A pending rAF-batched live-drag offset write (see scheduleDeckOffset)
    // could otherwise land after this commit and overwrite the final
    // position with a stale intermediate drag offset.
    cancelPendingDeckOffset();
    setSurfaceAnimating(previous !== next);
    setDeckOffset(next);
    activeSurfaceRef.current = next;
    setActiveSurface(next);

    window.clearTimeout(surfaceTimerRef.current);
    surfaceTimerRef.current = window.setTimeout(() => setSurfaceAnimating(false), reducedMotion ? 80 : 480);

    const path = pathForSurface(next);
    if (history !== "none" && window.location.pathname !== path) {
      window.history[history === "replace" ? "replaceState" : "pushState"](null, "", path);
    }
  }, [phase, reducedMotion, setDeckOffset, cancelPendingDeckOffset]);

  useEffect(() => {
    const onPopState = () => {
      const next = surfaceForPath(window.location.pathname);
      if (!next) return;
      navigate(next, { history: "none", focus: false });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [navigate]);

  useEffect(() => {
    if (phase !== "explore") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']") || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight") navigate(adjacentSurface(activeSurfaceRef.current, 1));
      if (event.key === "ArrowLeft") navigate(adjacentSurface(activeSurfaceRef.current, -1));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, phase]);

  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (phase !== "explore" || event.button > 0 || dragRef.current.pointerId !== null) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      locked: null,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
      offset: 0,
    };
  }, [phase]);

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;

    if (state.locked === null) {
      if (Math.abs(dx) < POINTER_DEADZONE_PX && Math.abs(dy) < POINTER_DEADZONE_PX) return;
      if (Math.abs(dx) > Math.abs(dy) * POINTER_AXIS_RATIO) {
        state.locked = "x";
        deckRef.current?.setAttribute("data-dragging", "true");
        document.body.dataset.dragging = "true";
      } else {
        state.locked = "y";
        event.currentTarget.releasePointerCapture?.(event.pointerId);
        state.pointerId = null;
        return;
      }
    }

    if (state.locked !== "x") return;
    event.preventDefault();
    const now = performance.now();
    state.velocity = (event.clientX - state.lastX) / Math.max(now - state.lastT, 1);
    state.lastX = event.clientX;
    state.lastT = now;
    state.offset = clampSurfaceDrag(activeSurfaceRef.current, dx, window.innerWidth);
    scheduleDeckOffset(state.offset);
  }, [scheduleDeckOffset]);

  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (state.pointerId !== event.pointerId) return;
    const horizontal = state.locked === "x";
    const startSurface = activeSurfaceRef.current;
    state.pointerId = null;
    state.locked = null;
    if (!horizontal) return;

    const next = resolveSurfaceSwipe(startSurface, state.offset, state.velocity, window.innerWidth);
    // Only swallow the synthesized click when the drag actually committed to
    // a different surface - axis-locking "x" merely means the gesture read
    // as horizontal-ish past a small deadzone, which a real click on a feed
    // card (any incidental few px of mouse jitter) crosses trivially. Gating
    // on resolveSurfaceSwipe's own commit decision - the same threshold that
    // decides whether the deck actually moves - means a plain tap/click never
    // loses its click event, while a genuine swipe still suppresses the
    // stray click the drag would otherwise leave behind.
    if (next !== startSurface) {
      const suppressClick = (clickEvent: MouseEvent) => {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
      };
      window.addEventListener("click", suppressClick, { capture: true, once: true });
      // Touch browsers normally synthesize a click immediately after pointerup.
      // CDP, assistive input, and some stylus paths do not, so never leave the
      // one-shot guard armed long enough to swallow a visitor's next intentional tap.
      window.setTimeout(() => window.removeEventListener("click", suppressClick, { capture: true }), 360);
    }
    navigate(next);
  }, [navigate]);

  useEffect(() => {
    const deck = deckRef.current;
    if (!deck || phase !== "explore") return;

    const onWheel = (event: WheelEvent) => {
      if (performance.now() < wheelCooldownRef.current) return;
      if (Math.abs(event.deltaX) < WHEEL_MIN_DELTA || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * WHEEL_AXIS_RATIO) return;

      event.preventDefault();
      event.stopPropagation();
      deck.setAttribute("data-dragging", "true");
      document.body.dataset.dragging = "true";
      wheelOffsetRef.current = clampSurfaceDrag(
        activeSurfaceRef.current,
        wheelOffsetRef.current - event.deltaX,
        window.innerWidth
      );
      scheduleDeckOffset(wheelOffsetRef.current);

      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = window.setTimeout(() => {
        const next = resolveSurfaceSwipe(activeSurfaceRef.current, wheelOffsetRef.current, 0, window.innerWidth);
        wheelOffsetRef.current = 0;
        wheelCooldownRef.current = performance.now() + WHEEL_COOLDOWN_MS;
        navigate(next, { focus: false });
      }, WHEEL_SETTLE_MS);
    };

    deck.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => deck.removeEventListener("wheel", onWheel, { capture: true });
  }, [navigate, phase, scheduleDeckOffset]);

  const handleStart = () => {
    if (phase !== "intro" || !globeEntranceComplete) return;
    window.history.replaceState(null, "", "/world");
    setPhase("transitioning");
  };

  if (earthModelDebug) return <EarthModelDebugCanvas />;

  const entered = pageRevealed && phase === "explore";
  const surfaceGestureHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerUp,
    onDragStart: (event: React.DragEvent) => event.preventDefault(),
  };

  return (
    <div className="explore-experience fixed inset-0 overflow-hidden bg-[var(--explore-bg)] text-[var(--explore-ink)] select-none">
      <div className="explore-orbit-motif pointer-events-none absolute inset-0" aria-hidden />

      <div
        ref={deckRef}
        className="app-surface-deck absolute inset-0"
        data-dragging="false"
        style={{ "--app-offset": `${-surfaceIndex(activeSurface) * 100}vw` } as React.CSSProperties}
      >
        <section
          className="app-surface app-surface-world"
          style={{ "--surface-index": 0 } as React.CSSProperties}
          aria-label="World"
          aria-hidden={entered && activeSurface !== "world"}
          inert={entered && activeSurface !== "world"}
        >
          {/* The heavy globe (dynamic-imported Canvas chunk, GLB fetch/parse,
              texture upload, ocean/cloud/atmosphere shader compile) is never
              part of the hyperspace preloader's critical path - it doesn't
              mount at all until earthMountReady flips (see the scheduling
              effect above), which for the default "/" flow only happens a
              couple of stable frames after the Intro has already painted.
              Direct entry mounts it immediately since there's no Intro to
              hide behind there. */}
          {earthMountReady && (
            <GlobeStage
              phase={phase}
              markers={markers}
              selectedId={selectedId}
              entranceStarted={globeEntranceStarted}
              reducedMotion={reducedMotion}
              // Once mounted, keep submitting frames throughout warm-up and
              // the entrance rise, then continue normally through explore
              // navigation. sceneReady is already false at mount time here,
              // so this is effectively always-active from the moment the
              // globe exists - the loader/Three competing-animation-loop
              // problem this used to guard against no longer applies, since
              // the two no longer run at the same time at all.
              sceneActive={
                !sceneReady ||
                pageRevealed ||
                phase !== "intro" ||
                (entered && (activeSurface === "world" || surfaceAnimating))
              }
              worldActive={entered && activeSurface === "world"}
              introHeroBottomPx={introHeroBottomPx}
              onEntranceComplete={handleGlobeEntranceComplete}
              onTransitionComplete={handleGlobeTransitionComplete}
              onSceneReady={handleSceneReady}
              onSelectMarker={handleSelectMarker}
            />
          )}
          {entered && (
            <div className="world-swipe-edge pointer-events-auto" aria-label="Swipe to Feed" {...surfaceGestureHandlers}>
              <span>Feed</span>
            </div>
          )}
        </section>

        <section
          className="app-surface app-surface-reading"
          style={{ "--surface-index": 1 } as React.CSSProperties}
          aria-label="Feed"
          aria-hidden={!entered || activeSurface !== "feed"}
          inert={!entered || activeSurface !== "feed"}
        >
          <div className="app-surface-scroll" style={{ touchAction: "pan-y" }} {...surfaceGestureHandlers}>
            <FeedSurface active={entered && activeSurface === "feed"} opportunities={opportunities} communityItems={communityItems} markers={markers} />
          </div>
        </section>

        <section
          className="app-surface app-surface-reading"
          style={{ "--surface-index": 2 } as React.CSSProperties}
          aria-label="News"
          aria-hidden={!entered || activeSurface !== "news"}
          inert={!entered || activeSurface !== "news"}
        >
          <div className="app-surface-scroll" style={{ touchAction: "pan-y" }} {...surfaceGestureHandlers}>
            <EditorialSurface active={entered && activeSurface === "news"} kind="news" items={newsFixtures} />
          </div>
        </section>

        <section
          className="app-surface app-surface-reading"
          style={{ "--surface-index": 3 } as React.CSSProperties}
          aria-label="Institutions"
          aria-hidden={!entered || activeSurface !== "institutions"}
          inert={!entered || activeSurface !== "institutions"}
        >
          <div className="app-surface-scroll" style={{ touchAction: "pan-y" }} {...surfaceGestureHandlers}>
            <EditorialSurface active={entered && activeSurface === "institutions"} kind="institutions" items={institutionsFixtures} />
          </div>
        </section>
      </div>

      <div
        className={`absolute inset-0 z-10 transition-opacity duration-[520ms] ease-out ${phase === "intro" && pageRevealed ? "opacity-100" : "pointer-events-none opacity-0"}`}
        aria-hidden={phase !== "intro"}
        inert={phase !== "intro"}
      >
        <IntroScreen
          onStart={handleStart}
          entered={pageRevealed}
          canStart={globeEntranceComplete}
          onHeroBottomChange={handleHeroBottomChange}
        />
      </div>

      <ExploreScreen
        activeSurface={activeSurface}
        onNavigate={navigate}
        selectedMarker={selectedMarker}
        onClosePreview={handleClosePreview}
        entered={entered}
      />

      {catalogStatus === "unavailable" && entered && activeSurface !== "news" && activeSurface !== "institutions" && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-6">
          <p role="alert" className="rounded-full border border-[var(--explore-line)] bg-white/85 px-4 py-2.5 text-center text-[12px] font-medium text-[var(--explore-ink-secondary)] shadow-sm backdrop-blur-xl">
            Opportunities couldn&rsquo;t be loaded right now. Please try again later.
          </p>
        </div>
      )}

      {/* onExit (not onComplete) drives the reveal: it fires the instant the
          preloader starts its own fade rather than after that fade finishes,
          so the Intro reveal runs in parallel with the preloader's exit
          instead of behind a serial hard cut. The heavy globe (`sceneReady` -
          see GlobeCanvas's SceneReadiness) is deliberately NOT part of this
          gate for the default flow: it doesn't even mount until after the
          Intro is visible (see earthMountReady above), so waiting on it here
          would just reintroduce the exact stall this is meant to avoid. Only
          direct entry (no Intro to defer behind - the World surface can be
          what's on screen the instant this exits) still waits on it. */}
      <PreloaderOverlay
        ready={fontsReady && (!directEntry || sceneReady)}
        onExit={() => {
          performance.mark("intro:revealed");
          setPageRevealed(true);
        }}
      />
    </div>
  );
}
