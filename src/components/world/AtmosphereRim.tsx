"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { EARTH_RADIUS } from "./constants";

// A supplementary limb-glow shell, layered outside the GLB's own baked-in
// "atmous" material (see docs/earth-model-integration.md) rather than
// replacing it - that shell is a fixed, low-key visual layer; this one is
// the dynamic, view/light-dependent rim called for in this pass. Kept very
// close to the Earth's own radius: a back-face Fresnel shell shows its glow
// across the whole annulus between its own radius and the Earth's (every
// point there sees a near-grazing back-face normal), so a shell noticeably
// larger than the Earth reads as a thick pale ring rather than a thin limb
// line - the opposite of "subtle."
const RIM_RADIUS = EARTH_RADIUS * 1.008;
const RIM_SEGMENTS = 64;

// Matches the app's own accent-bright/star tokens (--explore-accent-bright,
// --explore-star: #2457ff) so the rim reads as part of the same palette as
// the page chrome, not an invented sci-fi hue. Kept as the same hue as
// before; softness now comes from a much lower intensity and a tighter
// grazing band (below), not from diluting the color itself.
const RIM_COLOR = new THREE.Color("#2457ff");

// Directional light in GlobeCanvas sits at (-4, 3, 4.5) and never moves, so
// the "toward the light" direction is a one-time constant, not a per-frame
// uniform update.
const LIGHT_DIRECTION = new THREE.Vector3(-4, 3, 4.5).normalize();

const VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldPosition;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

// Classic back-face Fresnel glow (view-space normal vs. the view direction),
// extended with a light term so the rim is richer on the lit hemisphere's
// limb and dimmer/cooler on the shadow hemisphere's - the "physically
// plausible" behavior the brief asks for, at the cost of one extra dot
// product. The grazing term is reshaped with smoothstep (not just a higher
// pow exponent) so the band's width is an explicit, tunable edge rather
// than a long gradual tail - at this app's close hero-framing distance, a
// gradual falloff reads as a wide pale ring, not a thin limb line. Only
// alpha (never the color's own RGB) varies with the light term, since
// brightening the additive color itself on top of a white page washes the
// blue out toward lilac/white rather than reading as "richer near the
// light."
const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uLightDirection;
  uniform float uIntensity;

  varying vec3 vNormal;
  varying vec3 vWorldPosition;

  void main() {
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    float grazing = clamp(1.0 - dot(normalize(vNormal), viewDirection), 0.0, 1.0);
    // A tighter band (0.82-1.0, was 0.62-1.0) than before - only near-exact
    // grazing angles glow now, so the result reads as a thin limb line rather
    // than the thick pale ring a wide band produces at this hero-framing
    // camera distance.
    float rim = smoothstep(0.82, 1.0, grazing);

    vec3 outward = normalize(vWorldPosition);
    float lit = clamp(dot(outward, uLightDirection) * 0.5 + 0.5, 0.0, 1.0);
    float shade = mix(0.45, 1.0, lit);

    gl_FragColor = vec4(uColor, rim * uIntensity * shade);
  }
`;

/**
 * Soft, view/light-dependent atmospheric rim around the Earth. One thin
 * back-face shell, Fresnel-lit at the silhouette - deliberately not a
 * replacement for the GLB's own atmosphere material, just the extra
 * dynamic limb glow this pass calls for. Cheap: one low-segment sphere, one
 * short fragment shader, no per-frame uniform writes (the light is static).
 */
export default function AtmosphereRim() {
  const uniforms = useMemo(
    () => ({
      uColor: { value: RIM_COLOR },
      uLightDirection: { value: LIGHT_DIRECTION },
      // Much softer than before (was 0.85). The GLB's own baked "atmous"
      // shell already produces a soft halo on its own (visible with this
      // component disabled entirely) - this layer only needs to add a
      // faint, light-angle-dependent variation on top of that, not restate
      // the whole glow itself. Nudged up slightly (0.22 -> 0.27) alongside
      // this pass's lighting rebalance, for a touch more limb definition to
      // match the richer terminator shadow - still well inside the tight
      // 0.82-1.0 grazing band, so it stays a thin line, not a ring.
      uIntensity: { value: 0.27 },
    }),
    []
  );

  return (
    <mesh renderOrder={10}>
      <sphereGeometry args={[RIM_RADIUS, RIM_SEGMENTS, RIM_SEGMENTS / 2]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        transparent
        depthWrite={false}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}
