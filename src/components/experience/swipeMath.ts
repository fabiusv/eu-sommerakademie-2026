export type ExperienceMode = "world" | "feed";

// Once a drag pushes past the valid range (there's nothing before World or after
// Feed), extra movement is heavily damped rather than hard-clamped — the standard
// "rubber band" feel or Phase 3 brief §4's "avoid crude translateX snapping with no
// physical feel."
const RUBBER_BAND_RESISTANCE = 0.32;

export function rubberBandExcess(pxPastEdge: number): number {
  return pxPastEdge * RUBBER_BAND_RESISTANCE;
}

/** Clamps a live drag offset against the valid range for the current mode, applying
 *  rubber-band resistance beyond it. `offsetPx` is relative to the current mode's
 *  settled position (negative = toward Feed, positive = toward World). */
export function clampDragOffset(mode: ExperienceMode, offsetPx: number, viewportWidth: number): number {
  if (mode === "world") {
    // Valid: 0 (World) down to -viewportWidth (fully revealing Feed). Positive drag
    // (would-be "before World") gets rubber-banded.
    if (offsetPx > 0) return rubberBandExcess(offsetPx);
    if (offsetPx < -viewportWidth) return -viewportWidth + rubberBandExcess(offsetPx + viewportWidth);
    return offsetPx;
  }
  // mode === "feed": valid 0 (Feed) up to +viewportWidth (fully revealing World).
  if (offsetPx < 0) return rubberBandExcess(offsetPx);
  if (offsetPx > viewportWidth) return viewportWidth + rubberBandExcess(offsetPx - viewportWidth);
  return offsetPx;
}

const DISTANCE_COMMIT_FRACTION = 0.22;
const FLING_VELOCITY_PX_MS = 0.55;
const MIN_FLING_DISTANCE_PX = 24;

/** Decides, at gesture release, whether the drag should commit to switching modes or
 *  settle back to the current one — combining a distance threshold with a
 *  velocity-based "fling" allowance (Phase 3 brief §4: "sensible velocity/distance
 *  threshold logic... cancellation if the gesture is too small"). */
export function resolveSwipeTarget(
  mode: ExperienceMode,
  offsetPx: number,
  velocityPxPerMs: number,
  viewportWidth: number
): ExperienceMode {
  const distanceThreshold = viewportWidth * DISTANCE_COMMIT_FRACTION;

  if (mode === "world") {
    const pastDistance = offsetPx < -distanceThreshold;
    const flung = offsetPx < -MIN_FLING_DISTANCE_PX && velocityPxPerMs < -FLING_VELOCITY_PX_MS;
    return pastDistance || flung ? "feed" : "world";
  }

  const pastDistance = offsetPx > distanceThreshold;
  const flung = offsetPx > MIN_FLING_DISTANCE_PX && velocityPxPerMs > FLING_VELOCITY_PX_MS;
  return pastDistance || flung ? "world" : "feed";
}

export function baseTranslateVw(mode: ExperienceMode): number {
  return mode === "world" ? 0 : -100;
}
