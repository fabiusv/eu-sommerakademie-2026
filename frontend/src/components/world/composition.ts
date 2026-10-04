import {
  CAMERA_FOV_DEG,
  EARTH_RADIUS,
  MAX_CAMERA_DISTANCE,
  MIN_CAMERA_DISTANCE,
} from "./constants";

const FOV_RAD = (CAMERA_FOV_DEG * Math.PI) / 180;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Bumped ~11-12% across the board (was 0.94-1.08) so the Earth reads as a
// larger, closer, more dominant compositional hero, per the "too far away /
// too small" brief note - kept as a moderate increase, not a huge one, since
// coverage sits in the denominator of baseDistanceFor: push it too far and
// the sphere's angular diameter approaches/exceeds the camera's vertical FOV
// and starts clipping the top/bottom of frame instead of just looking bigger.
function coverageFor(aspect: number): number {
  if (aspect < 0.85) return 1.2;
  if (aspect < 1.3) return 1.05;
  if (aspect < 1.6) return 1.14;
  return 1.18;
}
/** Camera distance that preserves the existing immersive Explore composition. */
export function baseDistanceFor(width: number, height: number): number {
  const aspect = width / Math.max(1, height);
  return (
    EARTH_RADIUS /
    (coverageFor(aspect) * Math.tan(FOV_RAD / 2) * Math.min(1, aspect))
  );
}

/**
 * Solves for the vertical `camera.setViewOffset` fraction that lands the
 * Earth's visible top edge a fixed pixel gap below a given screen anchor
 * (e.g. the intro hero copy's measured bottom edge), using the exact same
 * distance/FOV math the render loop applies every frame. This is what lets
 * the DOM hero block and the globe's on-screen position stay derived from
 * one real measurement instead of two independently-tuned constants that
 * drift apart across viewport heights.
 */
export function introOffsetYFraction({
  width,
  height,
  baseZoom,
  anchorBottomPx,
  gapPx,
}: {
  width: number;
  height: number;
  baseZoom: number;
  anchorBottomPx: number;
  gapPx: number;
}): number {
  const distance = clamp(
    baseDistanceFor(width, height) * baseZoom,
    MIN_CAMERA_DISTANCE,
    MAX_CAMERA_DISTANCE
  );
  const angularRadius = Math.asin(clamp(EARTH_RADIUS / distance, -1, 1));
  const radiusPx = (Math.tan(angularRadius) / Math.tan(FOV_RAD / 2)) * (height / 2);
  const centerY = anchorBottomPx + gapPx + radiusPx;
  return 1 - (2 * centerY) / height;
}
