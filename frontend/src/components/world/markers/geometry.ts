import * as THREE from "three";
import type { FrameInfo } from "../GlobeCanvas";

// A marker is "front-facing" once the dot product of its outward surface normal and
// the globe-center-to-camera direction clears this floor; below it, it's on the far
// side of the sphere. The fade band above the threshold turns that into a soft
// disappearance at the grazing edge instead of a hard pop, matching the brief's "no
// floating-through-the-sphere artifacts."
export const OCCLUSION_THRESHOLD = 0.06;
const OCCLUSION_FADE = 0.16;

// Markers shrink slightly as their geographic point approaches the horizon, on top
// of (and over a much wider band than) the opacity fade above — this is what makes a
// marker read as spatially attached to the sphere's curvature rather than a flat
// label pasted over the page (brief: "horizon treatment").
const DEPTH_SCALE_MIN = 0.9;
const DEPTH_SCALE_FADE = 0.55;

export type ProjectedPoint = {
  screenX: number;
  screenY: number;
  /** Fully interactive (safely inside the visible face, not just barely peeking). */
  interactive: boolean;
  /** 0..1 — drives CSS opacity; already 0 once occluded. */
  opacity: number;
  /** DEPTH_SCALE_MIN..1 — a subtle extra CSS scale on top of any zoom-based scale. */
  depthScale: number;
};

// Scratch vectors, module-scoped and reused every call — this runs once per rendered
// marker per frame, so avoiding an allocation per marker per frame matters once the
// catalog (and therefore the visible cluster/pin count) grows.
const center = new THREE.Vector3();
const cameraPos = new THREE.Vector3();
const cameraDir = new THREE.Vector3();
const worldPos = new THREE.Vector3();
const outward = new THREE.Vector3();
const projected = new THREE.Vector3();

/** Projects a marker's local geographic position to screen
 *  coordinates for the current frame, and computes far-side occlusion. Pure CPU-side
 *  three.js vector/matrix math — no shader, no GPU uniform involved — deliberately,
 *  since this app's target WebGL environment has shown real bugs when a `normal`-like
 *  vector touches the GPU pipeline alongside a textured shader. This function never
 *  goes near that path. */
export function projectMarker(info: FrameInfo, local: THREE.Vector3, out: ProjectedPoint): void {
  const { camera, earthGroup, width, height } = info;
  if (!earthGroup || !earthGroup.parent) {
    out.interactive = false;
    out.opacity = 0;
    return;
  }

  earthGroup.getWorldPosition(center);
  camera.getWorldPosition(cameraPos);
  cameraDir.copy(cameraPos).sub(center).normalize();

  worldPos.copy(local).applyMatrix4(earthGroup.matrixWorld);
  outward.copy(worldPos).sub(center).normalize();

  const facing = outward.dot(cameraDir);
  out.opacity = THREE.MathUtils.smoothstep(facing, OCCLUSION_THRESHOLD, OCCLUSION_THRESHOLD + OCCLUSION_FADE);
  out.interactive = facing > OCCLUSION_THRESHOLD;
  out.depthScale = THREE.MathUtils.lerp(
    DEPTH_SCALE_MIN,
    1,
    THREE.MathUtils.smoothstep(facing, OCCLUSION_THRESHOLD, OCCLUSION_THRESHOLD + DEPTH_SCALE_FADE)
  );

  projected.copy(worldPos).project(camera);
  out.screenX = (projected.x * 0.5 + 0.5) * width;
  out.screenY = (-projected.y * 0.5 + 0.5) * height;
}

/** Current "how zoomed in vs the default framing" ratio — >1 further out, <1 closer. */
export function zoomRatioFromFrame(info: FrameInfo, baseDistance: number): number {
  info.earthGroup?.getWorldPosition(center);
  info.camera.getWorldPosition(cameraPos);
  return cameraPos.distanceTo(center) / baseDistance;
}
