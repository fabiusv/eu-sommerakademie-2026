"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EARTH_MODEL_URL } from "./earthModel";

declare global {
  interface Window {
    __earthModelDebug?: {
      setView: (azimuthDeg: number, elevationDeg: number, distanceScale?: number) => void;
    };
  }
}

/**
 * Test 1 from AGENTS.md: render model/earth.glb completely untouched via
 * native Three.js/R3F - no markers, no manual clouds/atmosphere, no custom
 * shader, no texture replacement, no geometry optimization. Deliberately
 * does NOT go through earthModel.ts's loadEarthModel() (which applies the
 * production center calibration and in-memory texture downsample) - this
 * stays a permanent, independent fidelity-verification tool, not just a
 * one-time check, so it always shows literally what's inside the GLB file.
 * A fresh, uncached GLTFLoader call is intentional here for that reason.
 */
function RawEarthModel() {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const { camera } = useThree();
  const radiusRef = useRef(1);
  const centerRef = useRef(new THREE.Vector3());

  const frame = (distanceScale: number) => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return radiusRef.current;
    const radius = radiusRef.current;
    return (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) / 2 + radius * 1.6) * distanceScale;
  };

  useEffect(() => {
    let cancelled = false;
    new GLTFLoader()
      .loadAsync(EARTH_MODEL_URL)
      .then((gltf) => {
        if (cancelled) return;
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        centerRef.current.copy(center);
        radiusRef.current = Math.max(size.x, size.y, size.z) / 2;
        setScene(gltf.scene);
        if (camera instanceof THREE.PerspectiveCamera) {
          const distance = frame(1);
          camera.position.set(center.x, center.y, center.z + distance);
          camera.near = Math.max(distance / 200, 0.01);
          camera.far = distance * 20;
          camera.updateProjectionMatrix();
          camera.lookAt(center);
        }
      })
      .catch((error) => {
        console.error("Raw earth.glb debug load failed", error);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.__earthModelDebug = {
      setView: (azimuthDeg, elevationDeg, distanceScale = 1) => {
        if (!(camera instanceof THREE.PerspectiveCamera)) return;
        const distance = frame(distanceScale);
        const az = THREE.MathUtils.degToRad(azimuthDeg);
        const el = THREE.MathUtils.degToRad(elevationDeg);
        const center = centerRef.current;
        camera.position.set(
          center.x + distance * Math.cos(el) * Math.sin(az),
          center.y + distance * Math.sin(el),
          center.z + distance * Math.cos(el) * Math.cos(az)
        );
        camera.lookAt(center);
      },
    };
    return () => {
      delete window.__earthModelDebug;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  if (!scene) return null;
  return <primitive object={scene} />;
}

export default function EarthModelDebugCanvas() {
  return (
    <div className="fixed inset-0 bg-black" data-earth-model-debug="1">
      <Canvas
        camera={{ fov: 45, near: 0.1, far: 1000, position: [0, 0, 3] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
      >
        <ambientLight intensity={0.6} />
        <directionalLight position={[-4, 3, 4.5]} intensity={2} />
        <RawEarthModel />
      </Canvas>
      <div className="pointer-events-none fixed left-4 top-4 rounded bg-black/70 px-3 py-2 font-mono text-xs text-white">
        earthModelDebug=1 - raw model/earth.glb, native GLTFLoader, no markers/controls/manual
        clouds
      </div>
    </div>
  );
}
