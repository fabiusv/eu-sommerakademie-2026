"use client";

import { useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

// Three depth tiers rather than a flat field: farther stars sit on the outer
// shell, are smaller, more numerous, paler, and less saturated (closer to the
// page's own near-white, so they recede); nearer stars sit on the inner
// shell, are fewer, larger, and a richer, more saturated gold so they anchor
// the depth cue against a white page — the inverse of a star painted on
// black, where "brighter" reads as "closer." The camera now genuinely orbits
// the Earth (useGlobeControls.ts) while this field stays fixed in world
// space, so swinging the camera around produces real parallax between tiers
// on top of each tier's own slow independent drift.
//
// Each tier also splits its stars across a few size buckets (see
// SizeBucket/sizeBuckets below) so a given depth reads as "some tiny, some
// slightly larger" rather than one uniform dot size - real starfields aren't
// perfectly even, and that variation is a big part of what makes a field
// read as "intentional" rather than "wallpaper pattern."
type SizeBucket = { size: number; weight: number };

type Tier = {
  count: number;
  radiusMin: number;
  radiusMax: number;
  sizeBuckets: SizeBucket[];
  saturationMin: number;
  saturationMax: number;
  lightnessMin: number;
  lightnessMax: number;
  opacity: number;
  driftRadPerSec: number;
  texture: "star" | "haze";
};

// Halved on narrow/phone viewports (see DEVICE_SCALE) — this is WebGL points,
// not DOM nodes, so even the full desktop count is cheap, but weaker mobile
// GPUs still get a lighter field per the brief's performance note.
const DEVICE_SCALE = typeof window !== "undefined" && window.innerWidth < 768 ? 0.5 : 1;
const scaleCount = (count: number) => Math.round(count * DEVICE_SCALE);

// ~48°, matching --explore-signal (#ffcc00) — every star tier is built from
// this one golden hue, varying only saturation/lightness per depth, so the
// field reads as "elegant yellow/gold stars," not white/silver with rare
// yellow flecks.
const GOLD_HUE = 0.1333;

// A follow-up pass found the *previous* fix (lightness 0.68-0.95 -> 0.42-0.8,
// this file's own earlier comment) still read as "almost invisible" in
// practice — the real bug wasn't color/contrast, it was geometry: the camera
// (max distance 5.8, constants.ts) sits deep *inside* these shells, which
// used to start at radius 20/13/7. Three.js's point size-attenuation formula
// is `size * (0.5*canvasHeight) / distance` (PointsNodeMaterial's `scale`
// uniform) — at radius ~25-34 that put the farthest, most numerous tier
// (60% of all stars) at ~1px, i.e. genuinely sub-pixel and gone, not just
// "subtle." Shrinking every shell radius (closer -> larger apparent size for
// the same world `size`, and stronger parallax as a bonus) and raising `size`
// itself on top is what actually fixes visibility; the radii below are kept
// unchanged from that prior pass (they're the hard-won, camera-clearance-
// checked numbers) — this pass instead replaces the sprite texture (soft
// uniform blob -> crisp hard core + faint halo, see starTexture()) and
// deepens the color range, since a blurry silhouette was still the dominant
// remaining complaint even once points were technically "visible."
const TIERS: Tier[] = [
  {
    count: scaleCount(1850),
    radiusMin: 14,
    radiusMax: 22,
    sizeBuckets: [
      { size: 0.12, weight: 0.72 },
      { size: 0.2, weight: 0.28 },
    ],
    saturationMin: 0.5,
    saturationMax: 0.66,
    lightnessMin: 0.56,
    lightnessMax: 0.67,
    opacity: 0.72,
    driftRadPerSec: (Math.PI * 2) / 5200,
    texture: "star",
  },
  {
    count: scaleCount(780),
    radiusMin: 9.5,
    radiusMax: 14,
    sizeBuckets: [
      { size: 0.17, weight: 0.68 },
      { size: 0.27, weight: 0.32 },
    ],
    saturationMin: 0.62,
    saturationMax: 0.78,
    lightnessMin: 0.46,
    lightnessMax: 0.57,
    opacity: 0.84,
    driftRadPerSec: (Math.PI * 2) / 3400,
    texture: "star",
  },
  {
    count: scaleCount(300),
    // Must clear MAX_CAMERA_DISTANCE (5.8, constants.ts) with real margin so
    // the camera never noses through the innermost shell at full zoom-out.
    radiusMin: 6.4,
    radiusMax: 9.5,
    sizeBuckets: [
      { size: 0.24, weight: 0.62 },
      { size: 0.38, weight: 0.38 },
    ],
    saturationMin: 0.74,
    saturationMax: 0.9,
    lightnessMin: 0.34,
    lightnessMax: 0.45,
    opacity: 0.94,
    driftRadPerSec: (Math.PI * 2) / 2000,
    texture: "star",
  },
];

// A sparse, very soft, oversized "haze" tier — faint dust/nebula per the brief,
// a pale, low-saturation gold (never a saturated sci-fi glow) at low opacity
// so it reads as atmosphere rather than a fourth layer of stars. Uses the
// pure-soft hazeTexture(), not the crisp starTexture(), since a hard core
// here would just read as an oversized, out-of-place star.
const HAZE_TIER: Tier = {
  count: scaleCount(40),
  radiusMin: 16,
  radiusMax: 24,
  sizeBuckets: [{ size: 1.6, weight: 1 }],
  saturationMin: 0.2,
  saturationMax: 0.32,
  lightnessMin: 0.8,
  lightnessMax: 0.87,
  opacity: 0.09,
  driftRadPerSec: (Math.PI * 2) / 7400,
  texture: "haze",
};

let sharedStarTexture: THREE.Texture | null = null;
let sharedHazeTexture: THREE.Texture | null = null;

// Crisp star sprite: a small, near-opaque hard core (what actually reads as
// "point," not "stain") with a much fainter, wider halo layered underneath -
// the "combine crisp points + softer glow" direction from the brief, baked
// into one sprite (one texture, one draw call) rather than two separate
// point systems. Both gradients paint in plain white; color comes entirely
// from vertex colors (see buildBucketGeometry) multiplying against this
// texture's alpha.
function starTexture(): THREE.Texture {
  if (sharedStarTexture) return sharedStarTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, size / 2);
    glow.addColorStop(0, "rgba(255,255,255,0.42)");
    glow.addColorStop(0.42, "rgba(255,255,255,0.14)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.17);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(0.55, "rgba(255,255,255,0.92)");
    core.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  sharedStarTexture = texture;
  return texture;
}

// Broad, soft, coreless — deliberately the old uniform-blob shape, reserved
// now just for the sparse dust/haze tier where "diffuse" is the point.
function hazeTexture(): THREE.Texture {
  if (sharedHazeTexture) return sharedHazeTexture;
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,0.9)");
    gradient.addColorStop(0.5, "rgba(255,255,255,0.32)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  sharedHazeTexture = texture;
  return texture;
}

// Uniform random point on a sphere shell between radiusMin and radiusMax —
// rejection-free, so the distribution stays even (no pole clustering).
function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomShellPoint(
  radiusMin: number,
  radiusMax: number,
  random: () => number
): [number, number, number] {
  const u = random();
  const v = random();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  const r = radiusMin + random() * (radiusMax - radiusMin);
  return [r * Math.sin(phi) * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi)];
}

type BucketGeometry = { size: number; positions: Float32Array; colors: Float32Array };
type LayerGeometry = { tier: Tier; buckets: BucketGeometry[] };

// Reused across the loop below — this runs once at module load, not per
// frame, but there's still no reason to allocate one THREE.Color per star.
const scratchColor = new THREE.Color();

function buildBucketGeometry(
  tier: Tier,
  count: number,
  random: () => number
): { positions: Float32Array; colors: Float32Array } {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = randomShellPoint(tier.radiusMin, tier.radiusMax, random);
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    const saturation = tier.saturationMin + random() * (tier.saturationMax - tier.saturationMin);
    const lightness = tier.lightnessMin + random() * (tier.lightnessMax - tier.lightnessMin);
    scratchColor.setHSL(GOLD_HUE, saturation, lightness);
    colors[i * 3] = scratchColor.r;
    colors[i * 3 + 1] = scratchColor.g;
    colors[i * 3 + 2] = scratchColor.b;
  }
  return { positions, colors };
}

function buildLayerGeometry(tier: Tier, tierIndex: number): LayerGeometry {
  const random = seededRandom(0x4555524f + tierIndex * 977);
  let assigned = 0;
  const buckets: BucketGeometry[] = tier.sizeBuckets.map((bucket, bucketIndex) => {
    const isLast = bucketIndex === tier.sizeBuckets.length - 1;
    const count = isLast ? tier.count - assigned : Math.round(tier.count * bucket.weight);
    assigned += count;
    const { positions, colors } = buildBucketGeometry(tier, Math.max(0, count), random);
    return { size: bucket.size, positions, colors };
  });
  return { tier, buckets };
}

// All four tiers (three star depths + haze), generated once at module scope,
// not during render — there's exactly one Starfield in the app, so there's no
// benefit to per-instance memoization, and computing it here (rather than in a
// useMemo) keeps the random point generation out of the render path entirely.
const ALL_TIERS: Tier[] = [...TIERS, HAZE_TIER];
const LAYER_GEOMETRY: LayerGeometry[] = ALL_TIERS.map(buildLayerGeometry);

function StarLayer({ layer }: { layer: LayerGeometry }) {
  const { tier, buckets } = layer;
  const groupRef = useRef<THREE.Group>(null);
  const map = tier.texture === "haze" ? hazeTexture() : starTexture();

  useFrame((_, rawDelta) => {
    if (!groupRef.current) return;
    const delta = Math.min(rawDelta, 1 / 20);
    groupRef.current.rotation.y += tier.driftRadPerSec * delta;
  });

  return (
    <group ref={groupRef}>
      {buckets.map((bucket, index) => (
        <points key={index}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[bucket.positions, 3]} />
            <bufferAttribute attach="attributes-color" args={[bucket.colors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={bucket.size}
            map={map}
            vertexColors
            transparent
            opacity={tier.opacity}
            depthWrite={false}
            sizeAttenuation
          />
        </points>
      ))}
    </group>
  );
}

export default function Starfield() {
  return (
    <>
      {LAYER_GEOMETRY.map((layer, index) => (
        <StarLayer key={index} layer={layer} />
      ))}
    </>
  );
}
