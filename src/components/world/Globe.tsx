"use client";

import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { ATMOSPHERE_FRAGMENT, ATMOSPHERE_VERTEX, GLOBE_FRAGMENT, GLOBE_VERTEX } from "./shaders";
import { EUROPE_FOCUS, focusPitch, focusYaw } from "./geo";

export const GLOBE_RADIUS = 1;
const SPHERE_SEGMENTS = 96;

// Tonal, restrained palette — no photographic texture, no neon. One cohesive
// navy/graphite family rather than a stark white-land-on-black-ocean split, with
// headroom between "lit" and "shadow" stops for a steep, modeled falloff.
const OCEAN_SHADOW = new THREE.Color("#070b18");
const OCEAN_LIT = new THREE.Color("#28468c");
const LAND_SHADOW = new THREE.Color("#242b4a");
const LAND_LIT = new THREE.Color("#c3cce6");
const SHADOW_FLOOR = 0.17;

// Inner rim reads as a crisp material edge; outer glow is the soft atmospheric
// halo. Two passes instead of one so the globe separates from the near-black
// background through light, not a drawn outline.
const RIM_COLOR = new THREE.Color("#8aa8f2");
const ATMOSPHERE_COLOR = new THREE.Color("#4d6fc4");

// Object-space key light direction (see shaders.ts for why it's object- rather than
// world-space). Tuned against the rig's initial Europe-focused orientation so the
// terminator falls across the Atlantic rather than washing out or backlighting the
// continent. Because it's object-space, the lit side stays fixed relative to the
// geography as the globe is dragged, rather than sweeping independently of it —
// this app's target rendering environment corrupts texture sampling whenever a
// vec3 uniform is updated on every frame, which a true independently-sweeping
// world-space light would require.
const LIGHT_DIR = new THREE.Vector3(0.45, 0.5, 0.6).normalize();

function GlobeSphere() {
  // Loaded (and configured) imperatively rather than via R3F's useLoader: the texture
  // this produces is a local variable inside our own effect, not a value handed back by
  // a hook, so setting its sampling params here doesn't touch anything the React
  // Compiler needs to treat as frozen. Suspense/caching aren't worth it for one texture
  // on a route that's already client-only and behind its own loading fallback.
  const [material, setMaterial] = useState<THREE.ShaderMaterial | null>(null);

  useEffect(() => {
    let cancelled = false;
    let texture: THREE.DataTexture | null = null;
    let shaderMaterial: THREE.ShaderMaterial | null = null;

    // Decoded via fetch + canvas2d + DataTexture rather than THREE.TextureLoader: in
    // this environment, uploading the PNG through TextureLoader's HTMLImageElement path
    // silently corrupted the mask's RGBA values on the GPU (verified against the raw
    // file bytes and a from-scratch DataTexture, both of which sample correctly) while
    // canvas2d's getImageData — which every browser must return as straight, untouched
    // alpha per spec — reads the same file correctly. Decoding it ourselves and handing
    // three.js a plain pixel buffer sidesteps that upload path entirely.
    (async () => {
      const response = await fetch("/world/land-mask.png");
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      if (cancelled) return;

      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      bitmap.close();
      if (cancelled) return;

      const bytes = Uint8Array.from(imageData.data);

      texture = new THREE.DataTexture(bytes, canvas.width, canvas.height, THREE.RGBAFormat);
      texture.flipY = false;
      texture.needsUpdate = true;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.colorSpace = THREE.NoColorSpace;

      shaderMaterial = new THREE.ShaderMaterial({
        vertexShader: GLOBE_VERTEX,
        fragmentShader: GLOBE_FRAGMENT,
        uniforms: {
          uLandMask: { value: texture },
          uLightDir: { value: LIGHT_DIR },
          uOceanShadow: { value: OCEAN_SHADOW },
          uOceanLit: { value: OCEAN_LIT },
          uLandShadow: { value: LAND_SHADOW },
          uLandLit: { value: LAND_LIT },
          uShadowFloor: { value: SHADOW_FLOOR },
        },
      });
      setMaterial(shaderMaterial);
    })();

    return () => {
      cancelled = true;
      texture?.dispose();
      shaderMaterial?.dispose();
    };
  }, []);

  if (!material) return null;

  return (
    <mesh material={material}>
      <sphereGeometry args={[GLOBE_RADIUS, SPHERE_SEGMENTS, SPHERE_SEGMENTS]} />
    </mesh>
  );
}

function RimShell({
  radius,
  color,
  intensity,
  power,
}: {
  radius: number;
  color: THREE.Color;
  intensity: number;
  power: number;
}) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ATMOSPHERE_VERTEX,
        fragmentShader: ATMOSPHERE_FRAGMENT,
        uniforms: {
          uColor: { value: color },
          uIntensity: { value: intensity },
          uPower: { value: power },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    [color, intensity, power]
  );

  return (
    <mesh material={material}>
      <sphereGeometry args={[radius, 64, 64]} />
    </mesh>
  );
}

function GlobeAtmosphere() {
  return (
    <>
      {/* Tight rim, close to the surface: reads as a crisp material edge. */}
      <RimShell radius={GLOBE_RADIUS * 1.004} color={RIM_COLOR} intensity={0.85} power={5.5} />
      {/* Wide, soft halo: the diffuse atmospheric glow that separates the globe
          from the background without a drawn outline. */}
      <RimShell radius={GLOBE_RADIUS * 1.045} color={ATMOSPHERE_COLOR} intensity={0.4} power={2.3} />
    </>
  );
}

export function GlobeRig({
  yawRef,
  pitchRef,
}: {
  yawRef: React.RefObject<THREE.Group | null>;
  pitchRef: React.RefObject<THREE.Group | null>;
}) {
  const initialPitch = focusPitch(EUROPE_FOCUS.lat);
  const initialYaw = focusYaw(EUROPE_FOCUS.lon);

  return (
    <>
      <group ref={pitchRef} rotation={[initialPitch, 0, 0]}>
        <group ref={yawRef} rotation={[0, initialYaw, 0]}>
          <GlobeSphere />
          {/* Future phases (event pins, clusters, selected-event highlight) mount here so
              they inherit the same rotating frame as the sphere surface they annotate. */}
          <group name="globe-layers" />
        </group>
      </group>
      <GlobeAtmosphere />
    </>
  );
}
