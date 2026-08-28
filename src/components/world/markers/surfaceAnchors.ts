import * as THREE from "three";
import { latLonToUnitVector } from "../geo";

// How far outside the actual mesh surface a marker sits, along the surface
// normal at the hit point - just enough to clear z-fighting against the
// sculpted terrain, never a radius-based fudge (see module doc below).
const MARKER_SURFACE_GAP = 0.004;

const raycaster = new THREE.Raycaster();
const ORIGIN = new THREE.Vector3(0, 0, 0);
const scratchDirection = new THREE.Vector3();

let raycastMesh: THREE.Mesh | null = null;
let raycastMeshGeometry: THREE.BufferGeometry | null = null;

// A dedicated, never-rendered, never-parented Mesh wrapping the same
// geometry the visible Earth uses. Its matrixWorld is always identity, so a
// ray fired from the origin along a plain geographic direction intersects it
// in the same local space the visible EarthGroup rotates every frame - the
// cached hit only ever needs `earthGroup.matrixWorld` applied per frame,
// never re-raycast. DoubleSide because the ray starts inside the mesh (at
// its center) and travels outward, so the first triangle it meets is
// approached from "inside" - winding-based front-face culling would
// otherwise reject every hit.
function getRaycastMesh(geometry: THREE.BufferGeometry): THREE.Mesh {
  if (!raycastMesh || raycastMeshGeometry !== geometry) {
    raycastMesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    );
    raycastMeshGeometry = geometry;
  }
  return raycastMesh;
}

/**
 * Casts one ray from the Earth's center along a calibrated geographic
 * direction and returns the point where it meets the real sculpted surface
 * (plus a small gap along the hit normal). This is the ONLY place lat/lon
 * ever turns into a position on the actual mesh - everything downstream
 * (MarkersOverlay, GeoDebugOverlay, clustering) consumes the cached result of
 * this call, never re-raycasts per frame.
 */
export function surfaceAnchorForLatLon(
  geometry: THREE.BufferGeometry,
  latDeg: number,
  lonDeg: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const mesh = getRaycastMesh(geometry);
  latLonToUnitVector(latDeg, lonDeg, scratchDirection);
  raycaster.set(ORIGIN, scratchDirection);
  raycaster.far = 4;
  raycaster.near = 0;

  const hits = raycaster.intersectObject(mesh, false);
  const hit = hits[0];
  if (!hit || !hit.face) {
    // The mesh is a closed, star-shaped-from-center surface, so this should
    // never happen - fall back to the nominal unit direction rather than an
    // undefined marker position if it somehow does.
    return out.copy(scratchDirection);
  }

  return out.copy(hit.point).addScaledVector(hit.face.normal, MARKER_SURFACE_GAP);
}

export type SurfaceAnchorPoint = { id: string; lat: number; lon: number };

/** Raycasts every point once and caches the result, keyed by id. */
export function buildSurfaceAnchorCache(
  geometry: THREE.BufferGeometry,
  points: readonly SurfaceAnchorPoint[]
): Map<string, THREE.Vector3> {
  const cache = new Map<string, THREE.Vector3>();
  for (const point of points) {
    cache.set(
      point.id,
      surfaceAnchorForLatLon(geometry, point.lat, point.lon, new THREE.Vector3())
    );
  }
  return cache;
}
