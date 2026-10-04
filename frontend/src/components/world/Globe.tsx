"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { loadEarthModel } from "./earthModel";
import AtmosphereRim from "./AtmosphereRim";

// Material names authored in model/earth.glb (see
// docs/earth-model-integration.md's scene hierarchy) - "ocean" is the
// clearcoat/transmission glass shell just under the terrain, "clouds" is the
// separate, slightly larger shell above it. Both are visual-only layers, not
// the raycast/terrain surface, so animating them can never touch geographic
// calibration or marker attachment.
const OCEAN_MATERIAL_NAME = "ocean";
const CLOUDS_MATERIAL_NAME = "clouds";

// Only the normal-map family, not the base albedo/roughness - scrolling just
// the bump detail is what reads as "moving water" (it drags the specular
// highlight and shading across the surface every frame), while leaving color
// untouched keeps the ocean's overall tint stable instead of visibly
// swimming. Two slots because glTF's KHR_materials_clearcoat can point a
// separate clearcoatNormalTexture at the same underlying image; when it does,
// GLTFLoader gives both slots the *same* THREE.Texture instance, so the Set
// below naturally dedupes and still only writes one offset per frame.
const OCEAN_ANIMATED_SLOTS = ["normalMap", "clearcoatNormalMap", "bumpMap"] as const;

// Slow, dt-based, independent per-axis periods (not a single diagonal speed)
// so the scroll doesn't read as one uniform "sliding sheet" - two mismatched
// periods beating against each other looks closer to organic water drift
// without needing a second blended UV layer/custom shader.
const OCEAN_SCROLL_SPEED = new THREE.Vector2(1 / 46, 1 / 63);

// A full rotation roughly every 4 minutes - deliberately slower than the
// ocean's ~50s cycle per the brief ("slower than the ocean detail"), but
// still fast enough to visibly drift within a normal viewing session, in the
// same "calm but not dead" register as the existing 150s idle-yaw drift
// (useGlobeControls.ts's IDLE_YAW_SPEED).
const CLOUDS_DRIFT_RAD_PER_SEC = (Math.PI * 2) / 240;

// The one Earth surface. model/earth.glb's own scene graph already contains
// the terrain, ocean, clouds, atmosphere, and oceanFloor shells - this
// component adds no manual cloud layer duplicating the GLB's own. (GlobeRig
// below does add one supplementary layer, AtmosphereRim - a dynamic
// view/light-dependent limb glow, not a stand-in for the GLB's own baked
// atmosphere material.)
type AnimatedOceanTexture = { texture: THREE.Texture; baseOffsetX: number; baseOffsetY: number };

function Earth({ onMounted }: { onMounted?: () => void }) {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const mountedReported = useRef(false);
  const oceanTexturesRef = useRef<AnimatedOceanTexture[]>([]);
  const cloudsMeshesRef = useRef<THREE.Object3D[]>([]);
  const oceanDrift = useRef(new THREE.Vector2());

  useEffect(() => {
    let cancelled = false;
    loadEarthModel()
      .then((model) => {
        if (cancelled) return;
        performance.mark("earth:primitive-mount-requested");
        setScene(model.scene);

        const oceanTextures = new Set<THREE.Texture>();
        const cloudsMeshes: THREE.Object3D[] = [];
        model.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            if (material?.name === CLOUDS_MATERIAL_NAME) {
              cloudsMeshes.push(mesh);
            }
            if (material?.name === OCEAN_MATERIAL_NAME) {
              const record = material as unknown as Record<string, THREE.Texture | undefined>;
              for (const slot of OCEAN_ANIMATED_SLOTS) {
                const texture = record[slot];
                if (texture) oceanTextures.add(texture);
              }
            }
          }
        });
        // Captures each texture's own KHR_texture_transform-baked offset
        // (the 20x20 tiling's authored offset, if any) once, up front, so
        // the per-frame drift below can be added on top of it instead of
        // clobbering it.
        oceanTexturesRef.current = [...oceanTextures].map((texture) => ({
          texture,
          baseOffsetX: texture.offset.x,
          baseOffsetY: texture.offset.y,
        }));
        cloudsMeshesRef.current = cloudsMeshes;
      })
      .catch((error) => {
        console.error("Real Earth model failed to load", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Report only from a post-commit effect. The old callback ran from the GLB
  // promise immediately after setScene(), which meant the preloader could
  // consider the scene ready before <primitive> existed in Three's scene
  // graph. This signal deliberately means "mounted", while GlobeCanvas's
  // readiness coordinator performs the stricter GPU warm-up afterward.
  useEffect(() => {
    if (!scene || mountedReported.current) return;
    mountedReported.current = true;
    performance.mark("earth:primitive-mounted");
    performance.measure("earth:primitive-attach", "earth:primitive-mount-requested", "earth:primitive-mounted");
    onMounted?.();
  }, [onMounted, scene]);

  // Ref-driven, dt-based (frame-rate independent), never touches React state
  // or the terrain/marker geometry - just per-frame uniform-equivalent
  // texture-matrix and transform writes, exactly as GlobeControls already
  // does for camera motion.
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);

    const oceanEntries = oceanTexturesRef.current;
    if (oceanEntries.length > 0) {
      oceanDrift.current.x = (oceanDrift.current.x + dt * OCEAN_SCROLL_SPEED.x) % 1;
      oceanDrift.current.y = (oceanDrift.current.y + dt * OCEAN_SCROLL_SPEED.y) % 1;
      for (const entry of oceanEntries) {
        entry.texture.offset.set(
          entry.baseOffsetX + oceanDrift.current.x,
          entry.baseOffsetY + oceanDrift.current.y
        );
      }
    }

    const cloudsMeshes = cloudsMeshesRef.current;
    for (const mesh of cloudsMeshes) {
      // Same imperative-Three.js-mutation pattern as camera.position/.up in
      // useGlobeControls.ts and scene.environment in SceneEnvironment.tsx -
      // Object3D has no immutable-update API, only direct property mutation.
      // eslint-disable-next-line react-hooks/immutability
      mesh.rotation.y += dt * CLOUDS_DRIFT_RAD_PER_SEC;
    }
  });

  if (!scene) return null;
  return <primitive object={scene} />;
}

export function GlobeRig({
  earthRef,
  onEarthMounted,
  revealed = true,
}: {
  earthRef: React.RefObject<THREE.Group | null>;
  onEarthMounted?: () => void;
  /**
   * Starts `false` on this group's very first render (default parameter,
   * not a later effect) so there is no frame - not even one - where it
   * exists with the default `visible=true` before GlobeCanvas's
   * SceneReadiness has explicitly initialized every texture/shader it owns.
   * Flipping this via a post-mount effect instead would leave exactly that
   * gap: the ordinary per-frame render() call runs on every rAF regardless
   * of any of this app's own state, so even a single frame of default
   * visibility is enough for three's uncontrolled lazy-compile-on-first-draw
   * path to fire for the whole Earth (terrain/ocean/clouds/atmosphere) plus
   * this rim glow at once - a real, profiled ~500ms main-thread frame this
   * exact mechanism used to produce. Once true, this never goes false again
   * for the lifetime of this mount - the "rise from below" is a camera
   * view-offset animation (see useGlobeControls.ts), not an object-visible
   * toggle, so revealing here only means "now safe to actually draw."
   */
  revealed?: boolean;
}) {
  // The Earth group is now permanently unrotated - useGlobeControls.ts moves
  // the camera around it (see orbitDirection() in geo.ts) instead of
  // spinning the globe under a fixed camera, so this group only ever exists
  // to give markers/frame consumers a stable matrixWorld to project through.
  return (
    <group ref={earthRef} name="earth" visible={revealed}>
      <Earth onMounted={onEarthMounted} />
      <AtmosphereRim />
    </group>
  );
}
