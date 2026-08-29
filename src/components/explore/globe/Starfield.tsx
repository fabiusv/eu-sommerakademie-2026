"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

// "Signals in Space" — the spatial field behind the Earth reads as Democratic
// Pulse's own civic network rather than generic astronomy: three depth tiers
// of crisp gold stars (Layers A-C), a handful of thin tilted orbit rings with
// traveling signal points drifting along them (Layer D, "connections in
// motion"), and a sparse two-tone haze tier for soft atmospheric depth
// separation (Layer E). Everything here is Points/Line geometry rendered once
// at module scope and animated only via refs/uniforms in useFrame — no React
// state per frame, no DOM nodes, negligible cost next to the Earth itself.
//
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
// read as "intentional" rather than "wallpaper pattern." A small sparkle
// bucket per tier swaps the round core for a soft four-point cross sprite,
// so a few stars per depth read as "deliberate signal," not just dots.
//
// "Richer sky" pass, layered on top of the above (same architecture, more
// tiers/lines, nothing rebuilt): a sparse near-field BEACON_TIER (a handful
// of noticeably larger, brighter cross-sprite points just outside camera
// range for the strongest parallax of any layer), two additional orbit
// arcs at a greater radius than the original three close rings (extending
// Layer D's lines further out for genuine depth layering rather than one
// close cluster), a sparse ConstellationLines layer (a few short, faint
// connecting segments among the mid-depth stars - "soft constellations" per
// the brief), and a SkyDome (a huge, very-low-alpha gradient shell - warm
// near the world's real equator, cool near its poles - for the "atmospheric
// depth field" the brief calls Layer F). Cross-sprite buckets everywhere
// also get a slow, per-layer-phased opacity shimmer in StarLayer's useFrame
// below - a uniform-level sine multiply, not a per-vertex shader, so it
// stays in the "cheap" column.
type SizeBucket = { size: number; weight: number; texture?: "star" | "cross" };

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
  /** "mixed" alternates the gold signal hue with the app's civic blue, used only by the haze tier. */
  hueMode?: "gold" | "mixed";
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

// ~217°, matching --explore-accent-bright (#2457ff) — the civic-blue half of
// the "signals in space" palette, used only by the mixed-hue haze tier and
// the orbit rings, so blue reads as "connection" against gold "signal."
const BLUE_HUE = 0.6083;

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
// checked numbers). Opacity and size are bumped a further notch here — the
// "signals in space" pass found the field still read as too restrained once
// seen against the intended premium/spatial brief, not just technically
// visible.
const TIERS: Tier[] = [
  {
    count: scaleCount(1850),
    radiusMin: 14,
    radiusMax: 22,
    sizeBuckets: [
      { size: 0.14, weight: 0.66 },
      { size: 0.22, weight: 0.26 },
      { size: 0.3, weight: 0.08, texture: "cross" },
    ],
    saturationMin: 0.5,
    saturationMax: 0.66,
    lightnessMin: 0.56,
    lightnessMax: 0.67,
    opacity: 0.82,
    driftRadPerSec: (Math.PI * 2) / 5200,
    texture: "star",
  },
  {
    count: scaleCount(780),
    radiusMin: 9.5,
    radiusMax: 14,
    sizeBuckets: [
      { size: 0.19, weight: 0.62 },
      { size: 0.29, weight: 0.3 },
      { size: 0.4, weight: 0.08, texture: "cross" },
    ],
    saturationMin: 0.62,
    saturationMax: 0.78,
    lightnessMin: 0.46,
    lightnessMax: 0.57,
    opacity: 0.9,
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
      { size: 0.27, weight: 0.62 },
      { size: 0.42, weight: 0.38 },
    ],
    saturationMin: 0.74,
    saturationMax: 0.9,
    lightnessMin: 0.34,
    lightnessMax: 0.45,
    opacity: 0.97,
    driftRadPerSec: (Math.PI * 2) / 2000,
    texture: "star",
  },
];

// A sparse, soft, two-tone "haze" tier — faint dust/nebula per the brief,
// alternating a pale gold and a pale civic-blue (never a saturated sci-fi
// glow) at low opacity so it reads as atmosphere/depth-separation rather
// than a fourth layer of stars. Several size buckets read as loose,
// irregular volumes rather than one repeated blob size — the thing that
// tips a soft sprite field over into looking like "dirty stains" is
// uniformity, not softness. Uses the pure-soft hazeTexture(), not the crisp
// starTexture(), and its gradient reaches true zero alpha at the edge so
// there is never a visible boundary.
const HAZE_TIER: Tier = {
  count: scaleCount(18),
  radiusMin: 10,
  radiusMax: 25,
  sizeBuckets: [
    { size: 2.4, weight: 0.5 },
    { size: 3.8, weight: 0.32 },
    { size: 5.2, weight: 0.18 },
  ],
  saturationMin: 0.22,
  saturationMax: 0.34,
  lightnessMin: 0.76,
  lightnessMax: 0.88,
  opacity: 0.075,
  driftRadPerSec: (Math.PI * 2) / 9000,
  texture: "haze",
  hueMode: "mixed",
};

// Layer C2 — sparse, bright, near-field "signal beacons." A small number of
// noticeably larger gold cross-sprite points sitting just outside camera
// range (radius 5.9-7.2, clearing MAX_CAMERA_DISTANCE 5.8 with the same
// margin the closest star tier above uses) so this layer carries the
// strongest parallax of anything in the scene as the orbit camera moves -
// the brief's "occasional brighter signal-like stars," kept to a low count
// so it reads as a rare accent, not a fourth full star tier.
const BEACON_TIER: Tier = {
  count: scaleCount(16),
  radiusMin: 5.9,
  radiusMax: 7.2,
  sizeBuckets: [
    { size: 0.52, weight: 0.55, texture: "cross" },
    { size: 0.68, weight: 0.45, texture: "cross" },
  ],
  saturationMin: 0.78,
  saturationMax: 0.92,
  lightnessMin: 0.4,
  lightnessMax: 0.5,
  opacity: 0.85,
  driftRadPerSec: (Math.PI * 2) / 1500,
  texture: "star",
};

let sharedStarTexture: THREE.Texture | null = null;
let sharedCrossTexture: THREE.Texture | null = null;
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

// Sparkle sprite for the small "deliberate signal" bucket in each star tier —
// a soft four-point cross (two crossed, edge-feathered gradient arms) plus a
// bright core, not a hard sci-fi asterisk. Reserved for a small minority of
// stars per tier so it reads as "some of these are special," not a pattern.
function crossTexture(): THREE.Texture {
  if (sharedCrossTexture) return sharedCrossTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const arm = size * 0.46;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineWidth = size * 0.045;

    const horizontal = ctx.createLinearGradient(-arm, 0, arm, 0);
    horizontal.addColorStop(0, "rgba(255,255,255,0)");
    horizontal.addColorStop(0.5, "rgba(255,255,255,0.8)");
    horizontal.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = horizontal;
    ctx.beginPath();
    ctx.moveTo(-arm, 0);
    ctx.lineTo(arm, 0);
    ctx.stroke();

    const vertical = ctx.createLinearGradient(0, -arm, 0, arm);
    vertical.addColorStop(0, "rgba(255,255,255,0)");
    vertical.addColorStop(0.5, "rgba(255,255,255,0.8)");
    vertical.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = vertical;
    ctx.beginPath();
    ctx.moveTo(0, -arm);
    ctx.lineTo(0, arm);
    ctx.stroke();
    ctx.restore();

    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.15);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(0.6, "rgba(255,255,255,0.85)");
    core.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  sharedCrossTexture = texture;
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

type BucketGeometry = { size: number; texture: "star" | "cross" | "haze"; positions: Float32Array; colors: Float32Array };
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
    const hue = tier.hueMode === "mixed" ? (random() > 0.5 ? GOLD_HUE : BLUE_HUE) : GOLD_HUE;
    const saturation = tier.saturationMin + random() * (tier.saturationMax - tier.saturationMin);
    const lightness = tier.lightnessMin + random() * (tier.lightnessMax - tier.lightnessMin);
    scratchColor.setHSL(hue, saturation, lightness);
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
    return { size: bucket.size, texture: bucket.texture ?? tier.texture, positions, colors };
  });
  return { tier, buckets };
}

// All four tiers (three star depths + haze), generated once at module scope,
// not during render — there's exactly one Starfield in the app, so there's no
// benefit to per-instance memoization, and computing it here (rather than in a
// useMemo) keeps the random point generation out of the render path entirely.
const ALL_TIERS: Tier[] = [...TIERS, BEACON_TIER, HAZE_TIER];
const LAYER_GEOMETRY: LayerGeometry[] = ALL_TIERS.map(buildLayerGeometry);

function textureFor(kind: "star" | "cross" | "haze"): THREE.Texture {
  if (kind === "cross") return crossTexture();
  if (kind === "haze") return hazeTexture();
  return starTexture();
}

function StarLayer({
  layer,
  layerIndex,
  intensityRef,
  reducedMotion,
}: {
  layer: LayerGeometry;
  layerIndex: number;
  intensityRef: React.RefObject<number>;
  reducedMotion: boolean;
}) {
  const { tier, buckets } = layer;
  const groupRef = useRef<THREE.Group>(null);
  const materialRefs = useRef<(THREE.PointsMaterial | null)[]>([]);
  // Distinct, slow, non-synchronized phase/speed per layer so the shimmer
  // below reads as several independent stars catching the light, not one
  // pulsing field - deterministic from layerIndex, no extra random state.
  const shimmerPhase = layerIndex * 1.74;
  const shimmerSpeed = 0.55 + layerIndex * 0.11;

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    if (groupRef.current && !reducedMotion) {
      groupRef.current.rotation.y += tier.driftRadPerSec * delta;
    }
    const opacity = tier.opacity * intensityRef.current;
    // A restrained shimmer, reserved for cross-sprite "sparkle" buckets only
    // (never the plain round core buckets) - "occasional tiny shimmer from a
    // few stars," not a glitter field. +/-14% opacity, well short of a full
    // twinkle-off, keeps it premium rather than gimmicky.
    const shimmer = reducedMotion
      ? 1
      : 0.86 + 0.14 * Math.sin(state.clock.elapsedTime * shimmerSpeed + shimmerPhase);
    buckets.forEach((bucket, index) => {
      const material = materialRefs.current[index];
      if (!material) return;
      material.opacity = bucket.texture === "cross" ? opacity * shimmer : opacity;
    });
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
            ref={(material) => {
              materialRefs.current[index] = material;
            }}
            size={bucket.size}
            map={textureFor(bucket.texture)}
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

// ---------- Layer D: orbital signals ----------
// Thin, low-opacity tilted rings close around the Earth with a couple of
// small bright points drifting along each one — the "network/connections in
// motion" read from the brief, kept abstract (plain rings, not literal
// lat/lon lines or a sci-fi HUD). Each ring sits well inside the innermost
// star shell (radius 6.4+) and outside the camera's minimum distance isn't
// required since these are flat loops, not spheres the camera could clip
// through. Rendered as a single lineLoop + a tiny Points cloud per ring, so
// three rings cost three draw-call pairs total, not a particle system.
type RingConfig = {
  radius: number;
  tiltX: number;
  tiltZ: number;
  color: THREE.Color;
  opacity: number;
  rotationSpeed: number;
  signalCount: number;
  signalSpeed: number;
  /**
   * Angular span in radians. Omitted (or a full 2*PI) draws a closed loop, as
   * before. Anything less draws an open arc/trajectory instead of a
   * planetary ring - "elegant lines" rather than "rings around the Earth" -
   * and its traveling signal points bounce back and forth along the arc
   * (see pingPong below) instead of orbiting through the missing gap.
   */
  arcSpan?: number;
};

const FULL_TURN = Math.PI * 2;

const RING_CONFIGS: RingConfig[] = [
  {
    radius: 1.64,
    tiltX: 0.52,
    tiltZ: -0.18,
    color: new THREE.Color().setHSL(BLUE_HUE, 0.72, 0.56),
    opacity: 0.16,
    rotationSpeed: FULL_TURN / 640,
    signalCount: 2,
    signalSpeed: FULL_TURN / 15,
  },
  {
    radius: 2.08,
    tiltX: -0.34,
    tiltZ: 0.63,
    color: new THREE.Color().setHSL(GOLD_HUE, 0.7, 0.58),
    opacity: 0.13,
    rotationSpeed: FULL_TURN / 900,
    signalCount: 2,
    signalSpeed: FULL_TURN / 19,
  },
  {
    radius: 2.64,
    tiltX: 0.14,
    tiltZ: -0.78,
    color: new THREE.Color().setHSL(BLUE_HUE, 0.68, 0.6),
    opacity: 0.1,
    rotationSpeed: FULL_TURN / 1150,
    signalCount: 3,
    signalSpeed: FULL_TURN / 24,
  },
  // Two further-out open arcs - sit between the close ring cluster above and
  // the BEACON_TIER/inner star shell, so Layer D's lines read as occupying
  // several depths rather than one close band around the Earth.
  {
    radius: 3.35,
    tiltX: 0.7,
    tiltZ: 0.3,
    arcSpan: FULL_TURN * 0.58,
    color: new THREE.Color().setHSL(GOLD_HUE, 0.66, 0.55),
    opacity: 0.085,
    rotationSpeed: FULL_TURN / 1500,
    signalCount: 1,
    signalSpeed: FULL_TURN / 34,
  },
  {
    radius: 4.05,
    tiltX: -0.56,
    tiltZ: -0.42,
    arcSpan: FULL_TURN * 0.42,
    color: new THREE.Color().setHSL(BLUE_HUE, 0.64, 0.58),
    opacity: 0.065,
    rotationSpeed: FULL_TURN / 1900,
    signalCount: 1,
    signalSpeed: FULL_TURN / 40,
  },
];

function buildArcPositions(radius: number, span: number, segments: number): Float32Array {
  const positions = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * span;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
  }
  return positions;
}

// Bounces a monotonically increasing value back and forth across [0, length]
// - used so an open arc's traveling signal point reverses direction at each
// end instead of jumping across the arc's missing gap.
function pingPong(value: number, length: number): number {
  if (length <= 0) return 0;
  const wrapped = value % (length * 2);
  const positive = wrapped < 0 ? wrapped + length * 2 : wrapped;
  return positive <= length ? positive : length * 2 - positive;
}

function OrbitRing({
  config,
  intensityRef,
  reducedMotion,
}: {
  config: RingConfig;
  intensityRef: React.RefObject<number>;
  reducedMotion: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const lineMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const signalsRef = useRef<THREE.Points>(null);
  const span = config.arcSpan ?? FULL_TURN;
  const isArc = span < FULL_TURN * 0.999;
  const anglesRef = useRef<number[]>(
    Array.from({ length: config.signalCount }, (_, i) => (i / config.signalCount) * span)
  );
  const segments = Math.max(24, Math.round(96 * (span / FULL_TURN)));
  const arcPositions = useMemo(
    () => buildArcPositions(config.radius, span, segments),
    [config.radius, span, segments]
  );
  const signalPositions = useMemo(() => new Float32Array(config.signalCount * 3), [config.signalCount]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    if (groupRef.current && !reducedMotion) {
      groupRef.current.rotation.y += config.rotationSpeed * delta;
    }

    const intensity = intensityRef.current;
    if (lineMaterialRef.current) {
      lineMaterialRef.current.opacity = config.opacity * intensity;
    }

    const signalMesh = signalsRef.current;
    if (signalMesh) {
      const attribute = signalMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < config.signalCount; i++) {
        if (!reducedMotion) anglesRef.current[i] += config.signalSpeed * delta;
        const angle = isArc ? pingPong(anglesRef.current[i], span) : anglesRef.current[i];
        attribute.setXYZ(i, Math.cos(angle) * config.radius, 0, Math.sin(angle) * config.radius);
      }
      attribute.needsUpdate = true;
      const material = signalMesh.material as THREE.PointsMaterial;
      material.opacity = Math.min(0.95, config.opacity * 3.4) * intensity;
    }
  });

  return (
    <group ref={groupRef} rotation={[config.tiltX, 0, config.tiltZ]}>
      <line>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[arcPositions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          ref={lineMaterialRef}
          color={config.color}
          transparent
          opacity={config.opacity}
          depthWrite={false}
        />
      </line>
      <points ref={signalsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[signalPositions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          size={0.05}
          color={config.color}
          map={starTexture()}
          transparent
          depthWrite={false}
          sizeAttenuation
          opacity={config.opacity * 3}
        />
      </points>
    </group>
  );
}

// ---------- Layer E: abstract constellation / signal routes ----------
// A handful of short, faint segments pairing nearby points on a mid-depth
// shell (radius 11-16, inside Layer A/B's own range) plus tiny node dots at
// their endpoints - "occasional dotted paths / soft constellations" per the
// brief, deliberately sparse (six segments) and low-opacity so it reads as a
// faint suggestion of a network, not an infographic. Endpoints are picked as
// a random anchor plus a small angular jitter (not two independent random
// points) so each segment stays a short, plausible "connection" rather than
// a long chord slicing across the visible sky. Generated once at module
// scope, like LAYER_GEOMETRY, then only rotated/faded per frame.
const CONSTELLATION_SEGMENT_COUNT = Math.max(3, scaleCount(6));
const CONSTELLATION_RADIUS_MIN = 11;
const CONSTELLATION_RADIUS_MAX = 16;
const CONSTELLATION_JITTER_RAD = 0.32;

function buildConstellationGeometry(): { linePositions: Float32Array; lineColors: Float32Array; nodePositions: Float32Array; nodeColors: Float32Array } {
  const random = seededRandom(0x434f4e53);
  const linePositions = new Float32Array(CONSTELLATION_SEGMENT_COUNT * 2 * 3);
  const lineColors = new Float32Array(CONSTELLATION_SEGMENT_COUNT * 2 * 3);
  const nodePositions = new Float32Array(CONSTELLATION_SEGMENT_COUNT * 2 * 3);
  const nodeColors = new Float32Array(CONSTELLATION_SEGMENT_COUNT * 2 * 3);

  for (let i = 0; i < CONSTELLATION_SEGMENT_COUNT; i++) {
    const anchor = randomShellPoint(CONSTELLATION_RADIUS_MIN, CONSTELLATION_RADIUS_MAX, random);
    const anchorVec = new THREE.Vector3(...anchor);
    const radius = anchorVec.length();
    // Small random axis, orthogonal-ish rotation of the anchor by a modest
    // angle - cheap way to get a "nearby point on the same shell" without
    // rejection sampling.
    const axis = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    const jitter = (random() - 0.5) * 2 * CONSTELLATION_JITTER_RAD;
    const otherVec = anchorVec.clone().applyAxisAngle(axis, jitter).setLength(radius);

    const hue = random() > 0.5 ? GOLD_HUE : BLUE_HUE;
    scratchColor.setHSL(hue, 0.55, 0.62);

    for (const [pointIndex, vec] of [[0, anchorVec], [1, otherVec]] as const) {
      const base = (i * 2 + pointIndex) * 3;
      linePositions[base] = vec.x;
      linePositions[base + 1] = vec.y;
      linePositions[base + 2] = vec.z;
      lineColors[base] = scratchColor.r;
      lineColors[base + 1] = scratchColor.g;
      lineColors[base + 2] = scratchColor.b;
      nodePositions[base] = vec.x;
      nodePositions[base + 1] = vec.y;
      nodePositions[base + 2] = vec.z;
      nodeColors[base] = scratchColor.r;
      nodeColors[base + 1] = scratchColor.g;
      nodeColors[base + 2] = scratchColor.b;
    }
  }

  return { linePositions, lineColors, nodePositions, nodeColors };
}

const CONSTELLATION_GEOMETRY = buildConstellationGeometry();
const CONSTELLATION_DRIFT_RAD_PER_SEC = FULL_TURN / 7200;

function ConstellationLines({
  intensityRef,
  reducedMotion,
}: {
  intensityRef: React.RefObject<number>;
  reducedMotion: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const lineMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const nodeMaterialRef = useRef<THREE.PointsMaterial>(null);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    if (groupRef.current && !reducedMotion) {
      groupRef.current.rotation.y += CONSTELLATION_DRIFT_RAD_PER_SEC * delta;
    }
    const intensity = intensityRef.current;
    if (lineMaterialRef.current) lineMaterialRef.current.opacity = 0.09 * intensity;
    if (nodeMaterialRef.current) nodeMaterialRef.current.opacity = 0.5 * intensity;
  });

  return (
    <group ref={groupRef}>
      <lineSegments>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[CONSTELLATION_GEOMETRY.linePositions, 3]} />
          <bufferAttribute attach="attributes-color" args={[CONSTELLATION_GEOMETRY.lineColors, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          ref={lineMaterialRef}
          vertexColors
          transparent
          opacity={0.09}
          depthWrite={false}
        />
      </lineSegments>
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[CONSTELLATION_GEOMETRY.nodePositions, 3]} />
          <bufferAttribute attach="attributes-color" args={[CONSTELLATION_GEOMETRY.nodeColors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={nodeMaterialRef}
          size={0.16}
          map={starTexture()}
          vertexColors
          transparent
          opacity={0.5}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
}

// ---------- Layer F: atmospheric depth (sky dome) ----------
// A single huge (radius 34, well outside every other layer's radius and
// comfortably inside the camera's far=60 plane), very-low-alpha gradient
// shell - the brief's "soft haze / gradients / diffuse depth field." The
// gradient is tied to world-space Y (the globe's real polar axis, which
// never rotates - see Globe.tsx), so it reads as a settled "warmer near the
// horizon, cooler toward the poles" sky rather than something that swims as
// the camera orbits. A little cheap hash-noise breaks the two flat bands up
// so it doesn't read as a CSS gradient. Colors are pale variants of the
// app's own palette (warm sky-light cream / cool page-background blue, see
// GlobeCanvas's hemisphereLight and globals.css's --explore-bg-deep) so this
// stays "white/airy," never a dark space skybox.
const DOME_RADIUS = 34;
const DOME_VERTEX_SHADER = /* glsl */ `
  varying vec3 vPosition;
  void main() {
    vPosition = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const DOME_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uHorizonColor;
  uniform vec3 uPoleColor;
  uniform float uIntensity;
  varying vec3 vPosition;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vPosition);
    float t = clamp(abs(dir.y), 0.0, 1.0);
    float horizonBand = smoothstep(1.0, 0.0, t);
    float poleBand = smoothstep(0.35, 1.0, t);
    vec3 color = mix(uHorizonColor, uPoleColor, poleBand);

    float grain = hash(floor(dir * 42.0)) * 0.5 + hash(floor(dir * 97.0 + 11.0)) * 0.5;
    float grainTerm = (grain - 0.5) * 0.05;

    float alpha = clamp(horizonBand * 0.16 + poleBand * 0.09 + grainTerm, 0.0, 1.0) * uIntensity;
    gl_FragColor = vec4(color, alpha);
  }
`;

function SkyDome({
  intensityRef,
  reducedMotion,
}: {
  intensityRef: React.RefObject<number>;
  reducedMotion: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uHorizonColor: { value: new THREE.Color("#ffffff") },
      uPoleColor: { value: new THREE.Color("#f8faff") },
      uIntensity: { value: 1 },
    }),
    []
  );

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    if (groupRef.current && !reducedMotion) {
      groupRef.current.rotation.y += (FULL_TURN / 12000) * delta;
    }
    // Written through the mounted material's own uniforms (a ref), not the
    // useMemo-returned object directly - matches this file's established
    // "mutate via ref inside useFrame" pattern (see StarLayer/OrbitRing)
    // rather than reassigning a hook-owned value after render.
    if (materialRef.current) {
      materialRef.current.uniforms.uIntensity.value = intensityRef.current;
    }
  });

  return (
    <group ref={groupRef}>
      <mesh renderOrder={-10}>
        <sphereGeometry args={[DOME_RADIUS, 32, 16]} />
        <shaderMaterial
          ref={materialRef}
          uniforms={uniforms}
          vertexShader={DOME_VERTEX_SHADER}
          fragmentShader={DOME_FRAGMENT_SHADER}
          transparent
          depthWrite={false}
          side={THREE.BackSide}
        />
      </mesh>
    </group>
  );
}

export default function Starfield({
  intensity = 1,
  reducedMotion = false,
}: {
  /** 0-1 overall opacity multiplier — Intro renders a calmer field than World/Feed. */
  intensity?: number;
  reducedMotion?: boolean;
}) {
  // A ref, not React state: the target can change every render (Intro vs.
  // World), but the actual smoothing happens once per frame here so the
  // transition reads as a fade, not a cut — the same ref is handed down to
  // every layer/ring below so they all animate off one shared, already-
  // smoothed value instead of each layer re-deriving it.
  const targetRef = useRef(intensity);
  const smoothedRef = useRef(intensity);

  useLayoutEffect(() => {
    targetRef.current = intensity;
  }, [intensity]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    smoothedRef.current += (targetRef.current - smoothedRef.current) * Math.min(1, delta * 2.2);
  });

  return (
    <>
      <SkyDome intensityRef={smoothedRef} reducedMotion={reducedMotion} />
      {LAYER_GEOMETRY.map((layer, index) => (
        <StarLayer
          key={index}
          layer={layer}
          layerIndex={index}
          intensityRef={smoothedRef}
          reducedMotion={reducedMotion}
        />
      ))}
      <ConstellationLines intensityRef={smoothedRef} reducedMotion={reducedMotion} />
      {RING_CONFIGS.map((config, index) => (
        <OrbitRing key={index} config={config} intensityRef={smoothedRef} reducedMotion={reducedMotion} />
      ))}
    </>
  );
}
