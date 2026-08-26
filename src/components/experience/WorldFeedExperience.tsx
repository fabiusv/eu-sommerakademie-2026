"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GeoMarker } from "@/lib/world/types";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import type { CommunityFeedItem } from "@/lib/feed/types";
import type { ExperienceCatalogStatus } from "@/lib/experience/loadExperienceData";
import WorldPanel from "@/components/world/WorldPanel";
import FeedPanel from "@/components/feed/FeedPanel";
import ExperienceChrome from "./ExperienceChrome";
import { baseTranslateVw, clampDragOffset, resolveSwipeTarget, type ExperienceMode } from "./swipeMath";

const DEADZONE_PX = 6;
const WHEEL_MIN_DELTA = 2;
const WHEEL_AXIS_RATIO = 1.3;
const WHEEL_SETTLE_MS = 140;
const TRANSITION = "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)";

type PointerDragState = {
  pointerId: number | null;
  locked: "x" | "y" | null;
  startX: number;
  startY: number;
  lastX: number;
  lastT: number;
  velocity: number;
  offset: number;
};

// The two-panel continuous shell described in Phase 3 brief §2/§3: World and Feed are
// both always mounted, laid out side by side on one 200vw track, and switching modes
// translates the track rather than navigating — see the file-level comment in
// swipeMath.ts for the gesture-resolution rules, and WorldPanel/GlobeCanvas for why
// World survives a switch with its rotation/zoom/selection intact (it's simply
// translated off-screen, never unmounted).
export default function WorldFeedExperience({
  initialMode,
  interactive = true,
  catalogStatus,
  markers,
  opportunities,
  communityItems,
}: {
  initialMode: ExperienceMode;
  /** False only while the primary-entry Hyperspace layer still covers this shell. */
  interactive?: boolean;
  catalogStatus: ExperienceCatalogStatus;
  markers: GeoMarker[];
  opportunities: OpportunityViewModel[];
  communityItems: CommunityFeedItem[];
}) {
  const [mode, setModeState] = useState<ExperienceMode>(initialMode);
  const modeRef = useRef(initialMode);
  const shellRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const reducedMotionRef = useRef(false);
  const worldIndicatorRef = useRef<HTMLButtonElement>(null);
  const feedIndicatorRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<PointerDragState>({
    pointerId: null,
    locked: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastT: 0,
    velocity: 0,
    offset: 0,
  });
  const wheelOffset = useRef(0);
  const wheelEndTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = query.matches;
    const onChange = () => {
      reducedMotionRef.current = query.matches;
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  // This shell is a fullscreen application mode, not a page in the normal scroll
  // document — override the root layout's light page background/scroll for as long as
  // it's mounted (same treatment World alone used pre-Phase-3).
  useEffect(() => {
    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousBackground = body.style.backgroundColor;
    body.style.overflow = "hidden";
    body.style.backgroundColor = "#070911";
    return () => {
      body.style.overflow = previousOverflow;
      body.style.backgroundColor = previousBackground;
    };
  }, []);

  const animateTrackTo = useCallback((nextMode: ExperienceMode) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = reducedMotionRef.current ? "none" : TRANSITION;
    track.style.transform = `translate3d(${baseTranslateVw(nextMode)}vw, 0, 0)`;
  }, []);

  const switchTo = useCallback(
    (next: ExperienceMode) => {
      if (!interactive) return;
      animateTrackTo(next);
      if (modeRef.current === next) return;
      modeRef.current = next;
      setModeState(next);
      const path = next === "feed" ? "/feed" : "/world";
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
      // Meaningful focus behaviour on a deliberate switch (click/keyboard/settled
      // gesture) — land on the now-active mode's own indicator, a stable, always-
      // visible target rather than guessing at content inside the panel.
      (next === "world" ? worldIndicatorRef : feedIndicatorRef).current?.focus();
    },
    [animateTrackTo, interactive]
  );

  // Keeps the shell in sync if the user navigates with the browser's own back/forward
  // buttons (each deliberate switchTo() pushes a history entry).
  useEffect(() => {
    function onPopState() {
      const next: ExperienceMode = window.location.pathname.startsWith("/feed") ? "feed" : "world";
      modeRef.current = next;
      setModeState(next);
      animateTrackTo(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [animateTrackTo]);

  useEffect(() => {
    if (!interactive) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key === "ArrowRight") switchTo("feed");
      else if (event.key === "ArrowLeft") switchTo("world");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [interactive, switchTo]);

  const setLiveOffset = useCallback((offsetPx: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = "none";
    track.style.transform = `translate3d(calc(${baseTranslateVw(modeRef.current)}vw + ${offsetPx}px), 0, 0)`;
  }, []);

  // Shared by both drag surfaces: the World-side edge zone and the Feed panel's own
  // scrollable content. Axis intent is resolved once per gesture (deadzone, then
  // whichever axis moved further wins) and never revisited — see swipeMath.ts and the
  // Phase 3 brief §6/§17 for why this must be robust rather than probabilistic.
  const onPointerDown = useCallback((event: React.PointerEvent) => {
    if (!interactive || drag.current.pointerId !== null) return;
    // Captured immediately, not deferred until axis-lock: the World-side edge zone is
    // only ~28px wide, and a normal-speed drag can move the pointer clear past it
    // between two consecutive move samples — without capture, those later events
    // retarget to whatever now sits under the cursor (the globe canvas, with no swipe
    // handler at all) and the gesture goes dead. Capturing doesn't affect whether
    // native scrolling can still happen (that's governed separately by touch-action
    // and by preventDefault(), which stays conditional on axis-lock below) — it only
    // guarantees these pointer events keep reaching this handler.
    (event.target as Element).setPointerCapture?.(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      locked: null,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
      offset: 0,
    };
  }, [interactive]);

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      const s = drag.current;
      if (s.pointerId !== event.pointerId) return;

      const dx = event.clientX - s.startX;
      const dy = event.clientY - s.startY;

      if (s.locked === null) {
        if (Math.abs(dx) < DEADZONE_PX && Math.abs(dy) < DEADZONE_PX) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          s.locked = "x";
        } else {
          // Vertical (or ambiguous) intent — hand control back to the browser's
          // native scroll (touch-action: pan-y already permitted it to start without
          // waiting for this decision) by releasing the capture taken in
          // onPointerDown, then stop tracking this gesture entirely.
          (event.target as Element).releasePointerCapture?.(event.pointerId);
          s.pointerId = null;
          return;
        }
      }

      if (s.locked !== "x") return;

      event.preventDefault();
      const now = performance.now();
      const dt = Math.max(now - s.lastT, 1);
      s.velocity = (event.clientX - s.lastX) / dt;
      s.lastX = event.clientX;
      s.lastT = now;

      s.offset = clampDragOffset(modeRef.current, dx, window.innerWidth);
      setLiveOffset(s.offset);
    },
    [setLiveOffset]
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent) => {
      const s = drag.current;
      if (s.pointerId !== event.pointerId) return;
      const wasLockedX = s.locked === "x";
      s.pointerId = null;
      s.locked = null;

      if (!wasLockedX) return;

      const target = resolveSwipeTarget(modeRef.current, s.offset, s.velocity, window.innerWidth);
      switchTo(target);
    },
    [switchTo]
  );

  // Trackpad horizontal swipe (Phase 3 brief §5). A *native* listener, not React's
  // onWheel/onWheelCapture prop: React attaches wheel listeners as passive by default
  // (a deliberate scroll-perf optimization), which silently no-ops preventDefault()
  // inside it — confirmed via the browser's own "Unable to preventDefault inside
  // passive event listener invocation" warning during testing. Registered on the
  // capture phase directly via addEventListener so it runs before the globe's own
  // onWheel (zoom) or the Feed panel's native vertical scroll — and, symmetrically, a
  // vertical-dominant wheel is left completely alone (brief §5: "do not hijack normal
  // vertical mouse-wheel scrolling").
  useEffect(() => {
    if (!interactive) return;

    const root = shellRef.current;
    if (!root) return;

    function onWheel(event: WheelEvent) {
      const { deltaX, deltaY } = event;
      if (Math.abs(deltaX) < WHEEL_MIN_DELTA || Math.abs(deltaX) <= Math.abs(deltaY) * WHEEL_AXIS_RATIO) return;

      event.preventDefault();
      event.stopPropagation();

      wheelOffset.current = clampDragOffset(modeRef.current, wheelOffset.current - deltaX, window.innerWidth);
      setLiveOffset(wheelOffset.current);

      window.clearTimeout(wheelEndTimer.current);
      wheelEndTimer.current = window.setTimeout(() => {
        const target = resolveSwipeTarget(modeRef.current, wheelOffset.current, 0, window.innerWidth);
        wheelOffset.current = 0;
        switchTo(target);
      }, WHEEL_SETTLE_MS);
    }

    root.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => root.removeEventListener("wheel", onWheel, { capture: true });
  }, [interactive, setLiveOffset, switchTo]);

  return (
    <div
      ref={shellRef}
      inert={!interactive}
      aria-hidden={!interactive}
      className="experience-shell world-atmosphere fixed inset-0 overflow-hidden text-white select-none"
    >
      <div
        ref={trackRef}
        className="flex h-full"
        style={{ width: "200vw", transform: `translate3d(${baseTranslateVw(initialMode)}vw, 0, 0)` }}
      >
        <div className="h-full w-screen shrink-0">
          <WorldPanel markers={markers} active={mode === "world"} />
        </div>
        <div
          className="h-full w-screen shrink-0 overflow-y-auto overscroll-y-contain"
          style={{ touchAction: "pan-y" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <FeedPanel
            catalogStatus={catalogStatus}
            opportunities={opportunities}
            communityItems={communityItems}
          />
        </div>
      </div>

      {/* Edge-swipe zone: the World panel's canvas already owns pointer-drag for globe
          rotation (brief §6 — "interaction beginning directly on the globe prioritizes
          globe rotation"), so World -> Feed swipe-initiation is deliberately confined
          to a narrow strip at the screen edge, on top of the canvas, rather than
          fighting it for the same gesture. Feed -> World has no such conflict, so it
          can start from anywhere on the Feed panel (handlers above). */}
      {interactive && mode === "world" && (
        <div
          className="fixed right-0 top-0 z-30 h-full w-7"
          style={{ touchAction: "none" }}
          aria-hidden="true"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      )}

      {catalogStatus === "unavailable" && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-6 sm:top-24">
          <p
            role="alert"
            className="experience-status max-w-md px-4 py-2.5 text-center text-[12px] font-medium"
          >
            Opportunities couldn&rsquo;t be loaded right now. Please try again later.
          </p>
        </div>
      )}

      <ExperienceChrome mode={mode} onSwitch={switchTo} worldRef={worldIndicatorRef} feedRef={feedIndicatorRef} />
    </div>
  );
}
