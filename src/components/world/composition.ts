import { CAMERA_FOV_DEG, EARTH_RADIUS } from "./constants";

const FOV_RAD = (CAMERA_FOV_DEG * Math.PI) / 180;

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
