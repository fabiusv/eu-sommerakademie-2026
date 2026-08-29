import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// The one real Earth asset (see AGENTS.md / model/earth.glb) - the exact
// Sketchfab "Earth" export by tamminen (CC-BY-4.0), served untouched via the
// /model/earth.glb route handler (src/app/model/earth.glb/route.ts), which
// streams the repo-root model/earth.glb file byte-for-byte. Do not point
// this at any other path or regenerated asset.
export const EARTH_MODEL_URL = "/model/earth.glb";

// This material name is authored in the source file (materials[0].name ===
// "earth" in model/earth.glb) and identifies the two mesh primitives that
// make up the sculpted landmass surface (split across two glTF primitives
// only because they exceed a single primitive's vertex limit - see
// docs/earth-model-integration.md). This is the one physical surface event
// anchors raycast against; the ocean/clouds/atmosphere/oceanFloor shells are
// visual-only layers already baked into the GLB's own scene graph.
const TERRAIN_MATERIAL_NAME = "earth";

// Constant one-time calibration: the GLB's authored terrain centroid,
// measured from the "earth" mesh's own accessor min/max (both primitives
// combined: min (-0.9649756550788879, -0.9943763613700867,
// -0.9684072136878967), max (0.9660433530807495, 0.9847390055656433,
// 0.9740570187568665)). Applied once here so scene-root local space (0,0,0)
// is the true sphere center - never recomputed at runtime, never a
// per-frame or per-city fudge. Orientation calibration is identity: the
// mesh's own UV/axis layout already matches this app's +Y-north,
// +X=0degN/0degE, -Z=90degE geographic convention (geo.ts) - see
// docs/earth-model-integration.md for how that was verified empirically.
const EARTH_MODEL_CENTER_CORRECTION = new THREE.Vector3(
  -0.0005338490009308,
  0.0048186779022217,
  -0.0028249025387849
);

export type EarthModel = {
  /** The untouched GLB scene: terrain + ocean + clouds + atmosphere + oceanFloor. */
  scene: THREE.Group;
  /** Merged terrain-only geometry, in the scene's local space, for raycasting. */
  terrainGeometry: THREE.BufferGeometry;
};

// Optimization pass (AGENTS.md: "after fidelity is correct, optimize
// carefully" / measure the raw baseline first, then compare). The on-disk
// model/earth.glb file is never touched - these three textures (the "earth"
// material's 8192x4096 albedo + normal, and the "clouds" material's
// 8192x4096 map) are resampled once, in memory, after decode, because the
// raw-GLB baseline measured zoom at 54.5fps (below the 60fps target) while
// idle/drag/inertia were already >58fps - GPU texture bandwidth at those
// three resolutions was the one scenario-specific bottleneck, not geometry
// (567k triangles cost nothing extra in the other four scenarios) or draw
// calls (unchanged). Halving these three to 4096x2048 was visually
// negligible at maximum zoom (see artifacts/earth-model/test6-*) and brought
// zoom to the same >58fps range as every other scenario.
const MAX_TEXTURE_DIMENSION = 4096;
const RESAMPLED_TEXTURE_SLOTS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "alphaMap",
  "clearcoatMap",
  "clearcoatNormalMap",
  "clearcoatRoughnessMap",
  "transmissionMap",
  "thicknessMap",
] as const;

// Prefers createImageBitmap's own resize option over a synchronous
// canvas.drawImage: a single 8192x4096 drawImage is 50-150ms of atomic,
// unpreemptible main-thread work (see downsampleOversizedTextures below),
// while createImageBitmap's decode+resize is at minimum promise-yielding and,
// in Chromium, commonly performed off the main thread entirely. Falls back to
// the old canvas path only where createImageBitmap's resize options aren't
// supported (or throw) - visually equivalent, just not preemptible there.
async function downsampleTextureImage(texture: THREE.Texture, maxDimension: number): Promise<void> {
  const image = texture.image as { width?: number; height?: number } | undefined;
  if (!image?.width || !image.height || image.width <= maxDimension) return;
  const scale = maxDimension / image.width;
  const targetWidth = Math.round(image.width * scale);
  const targetHeight = Math.round(image.height * scale);

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(image as ImageBitmapSource, {
        resizeWidth: targetWidth,
        resizeHeight: targetHeight,
        resizeQuality: "high",
      });
      texture.image = bitmap;
      texture.needsUpdate = true;
      return;
    } catch {
      // Fall through to the synchronous canvas path below.
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
}

function collectResampleTargets(scene: THREE.Group): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  scene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const record = material as unknown as Record<string, THREE.Texture | undefined>;
      for (const slot of RESAMPLED_TEXTURE_SLOTS) {
        const texture = record[slot];
        if (texture) seen.add(texture);
      }
    }
  });
  return [...seen];
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

// One texture at a time, each awaited individually and followed by a yield
// back to the browser - this was the dominant cause of preloader jank: the
// scene's own render loop (GlobeCanvas, frameloop="always" from mount) needs
// to keep landing frames while these run, and even createImageBitmap's
// better-behaved cost benefits from not overlapping three resamples
// back-to-back.
async function downsampleOversizedTextures(scene: THREE.Group): Promise<void> {
  const textures = collectResampleTargets(scene);
  for (const texture of textures) {
    await downsampleTextureImage(texture, MAX_TEXTURE_DIMENSION);
    await nextFrame();
  }
}

let modelPromise: Promise<EarthModel> | null = null;

/**
 * Loads (once, module-cached) the real Earth GLB. Shared by both the R3F
 * render tree (Globe.tsx, inside the Canvas) and the DOM marker overlay
 * (MarkersOverlay.tsx/GeoDebugOverlay.tsx, outside the Canvas) so there is
 * exactly one fetch/parse and exactly one scene graph instance.
 */
export function loadEarthModel(): Promise<EarthModel> {
  if (!modelPromise) {
    // Marks below are for real Chrome Performance-panel profiling of the
    // staged prep pipeline (network+parse vs. texture prep vs. later GPU
    // warm-up in GlobeCanvas's SceneReadiness) - negligible cost, no-ops if
    // this ever runs somewhere the Performance API is unavailable.
    performance.mark("earth:fetch-parse:start");
    const loader = new GLTFLoader();
    modelPromise = loader.loadAsync(EARTH_MODEL_URL).then(async (gltf) => {
      performance.mark("earth:fetch-parse:end");
      performance.measure("earth:fetch-parse", "earth:fetch-parse:start", "earth:fetch-parse:end");
      const scene = gltf.scene;
      // Applied once, at the top of the scene graph (above every layer's own
      // scale node), so all five layers (terrain/ocean/clouds/atmosphere/
      // oceanFloor) shift rigidly together instead of drifting apart by
      // their individual scale factors.
      scene.position.copy(EARTH_MODEL_CENTER_CORRECTION);
      await downsampleOversizedTextures(scene);
      performance.mark("earth:textures-ready");
      performance.measure("earth:texture-downsample", "earth:fetch-parse:end", "earth:textures-ready");

      const terrainGeometries: THREE.BufferGeometry[] = [];

      scene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material as THREE.Material | THREE.Material[];
        const name = Array.isArray(material) ? material[0]?.name : material?.name;
        if (name === TERRAIN_MATERIAL_NAME) {
          terrainGeometries.push(mesh.geometry);
        }
      });

      if (terrainGeometries.length === 0) {
        throw new Error(
          `Earth GLB at ${EARTH_MODEL_URL} has no "${TERRAIN_MATERIAL_NAME}" mesh`
        );
      }

      const terrainGeometry =
        terrainGeometries.length === 1
          ? terrainGeometries[0]
          : mergeGeometries(terrainGeometries, false);
      // The terrain node itself carries no scale (unlike the ocean/cloud
      // shells), so translating its geometry directly by the same
      // correction is exactly equivalent to the scene-level shift above -
      // keeping the raycast surface and the visible surface in agreement.
      terrainGeometry.translate(
        EARTH_MODEL_CENTER_CORRECTION.x,
        EARTH_MODEL_CENTER_CORRECTION.y,
        EARTH_MODEL_CENTER_CORRECTION.z
      );
      terrainGeometry.computeBoundingSphere();

      return { scene, terrainGeometry };
    });
  }
  return modelPromise;
}
