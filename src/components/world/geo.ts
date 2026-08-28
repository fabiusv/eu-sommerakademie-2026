import * as THREE from "three";
import { EARTH_RADIUS } from "./constants";

/**
 * Canonical geographic object space (right-handed):
 *
 *   +Y = geographic north
 *   +X = 0°N, 0°E
 *   -Z = 0°N, 90°E
 *   +Z = 0°N, 90°W
 *
 * Longitude is positive eastward. These vectors are local to the unrotated
 * Earth; the one Earth yaw/pitch transform maps them into scene space.
 */

export const EUROPE_FOCUS = { lat: 52, lon: 15 } as const;
export const INTRO_VIEW_TARGET = { lat: -8, lon: EUROPE_FOCUS.lon } as const;

export function latLonToUnitVector(
  latDeg: number,
  lonDeg: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const latitude = THREE.MathUtils.degToRad(latDeg);
  const longitude = THREE.MathUtils.degToRad(lonDeg);
  const cosLatitude = Math.cos(latitude);

  return out.set(
    cosLatitude * Math.cos(longitude),
    Math.sin(latitude),
    -cosLatitude * Math.sin(longitude)
  );
}
export function latLonToWorldPosition(
  latDeg: number,
  lonDeg: number,
  radius = EARTH_RADIUS,
  out = new THREE.Vector3()
): THREE.Vector3 {
  return latLonToUnitVector(latDeg, lonDeg, out).multiplyScalar(radius);
}

/** Yaw/pitch that place a geographic point on the camera-facing +Z axis. */
export function focusYaw(lonDeg: number): number {
  return -Math.PI / 2 - THREE.MathUtils.degToRad(lonDeg);
}

export function focusPitch(latDeg: number): number {
  return THREE.MathUtils.degToRad(latDeg);
}

export function shortestAngleTarget(current: number, target: number): number {
  const turn = Math.PI * 2;
  let delta = (target - current) % turn;
  if (delta > Math.PI) delta -= turn;
  if (delta < -Math.PI) delta += turn;
  return current + delta;
}

/**
 * Unit direction, from the (fixed, unrotated) Earth's center outward, for a
 * camera orbiting at the given yaw/pitch. This is the exact algebraic
 * inverse of the old "rotate the Earth by (pitch, yaw) under a camera fixed
 * on +Z" model: placing the camera at `orbitDirection(yaw, pitch) * distance`
 * and having it look at the origin reproduces, point for point, the same
 * on-screen framing that model produced - the Earth itself never needs to
 * move. See useGlobeControls.ts.
 */
export function orbitDirection(
  yaw: number,
  pitch: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const cosPitch = Math.cos(pitch);
  return out.set(-cosPitch * Math.sin(yaw), Math.sin(pitch), cosPitch * Math.cos(yaw));
}
