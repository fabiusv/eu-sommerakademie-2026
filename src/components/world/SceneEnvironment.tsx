"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// A bare directional + ambient pair can't make the GLB's clearcoat ocean
// shell or transmission material read as anything but flat/muddy - PBR
// materials like these need *some* image-based lighting to pick up believable
// reflections and depth. RoomEnvironment is a small procedural studio scene
// (no HDR file to fetch) baked once into a PMREM cubemap - a one-time cost on
// mount, not a per-frame one, so it's free at runtime after the initial
// generation.
export default function SceneEnvironment({ onReady }: { onReady?: () => void }) {
  const { gl, scene } = useThree();
  const pmrem = useMemo(() => new THREE.PMREMGenerator(gl), [gl]);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  // Three's scene environment has no declarative setter; this effect owns the
  // full assign/dispose lifecycle for that imperative renderer resource.
  // eslint-disable-next-line react-hooks/immutability
  useEffect(() => {
    performance.mark("earth:env-bake:start");
    const room = new RoomEnvironment();
    const renderTarget = pmrem.fromScene(room, 0.04);
    performance.mark("earth:env-bake:end");
    performance.measure("earth:env-bake", "earth:env-bake:start", "earth:env-bake:end");
    // Three.js's Scene has no setter method for environment/environmentIntensity
    // - direct property assignment is the only API it exposes, same as this
    // file's camera.position/.up mutation elsewhere in the globe code.
    // eslint-disable-next-line react-hooks/immutability
    scene.environment = renderTarget.texture;
    // Kept low - this is fill/reflection richness, not a light source of its
    // own. Too high washes the directional "sun" contrast out and flattens
    // the day/night terminator the brief wants preserved. Trimmed slightly
    // further (0.5 -> 0.4) alongside GlobeCanvas's light rebalance, for a
    // touch more shadow-side richness without losing the clearcoat/
    // transmission reflections this exists for.
    scene.environmentIntensity = 0.4;
    // Environment generation is synchronous, but it is a required part of
    // the ocean's clearcoat/transmission appearance. Expose its completion to
    // the canvas readiness coordinator instead of letting model fetch alone
    // unlock the preloader.
    onReadyRef.current?.();
    room.dispose();
    return () => {
      renderTarget.dispose();
      if (scene.environment === renderTarget.texture) scene.environment = null;
    };
  }, [pmrem, scene]);

  useEffect(() => () => pmrem.dispose(), [pmrem]);

  return null;
}
