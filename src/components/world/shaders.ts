// Democratic Pulse globe shading: a tonal, lit info-graphic sphere rather than a
// photographic Earth texture — land/ocean contrast plus a single key light, no
// per-pixel photographic detail to fight the UI for attention.
//
// Lighting deliberately avoids the `normal` vertex attribute. In this app's target
// WebGL environment (verified by bisection), reading `normal` in the vertex shader —
// via mat3(modelMatrix), normalMatrix, whatever transform — corrupted the fragment
// shader's unrelated texture2D() land-mask sample, even with the two computations
// having no data dependency on each other. Since this is a unit sphere centered at
// the origin, the object-space normal is just normalize(position), which sidesteps
// the bug entirely. A second, unrelated instance of the same class of bug also rules
// out updating uLightDir per frame (even via plain vector math with no `normal`
// involved at all) to keep the terminator swept toward a moving world-space sun —
// any per-frame mutation of this vec3 uniform reintroduced the corruption. uLightDir
// is therefore a fixed object-space direction, tuned once against the rig's initial
// orientation (see Globe.tsx) rather than recomputed as the globe rotates. Surface
// "pop" instead comes from a steep lit/shadow falloff plus two separate rim-light
// shells (see ATMOSPHERE_* below) — both proven-safe patterns that never touch the
// `normal` attribute or a per-frame uniform.
export const GLOBE_VERTEX = /* glsl */ `
  uniform vec3 uLightDir;

  varying vec2 vUv;
  varying float vLight;

  void main() {
    vUv = uv;
    float ndl = max(dot(normalize(position), uLightDir), 0.0);
    // A steep, off-center curve reads as a modeled terminator rather than a flat
    // wash: the lit face ramps to full brightness quickly, the shadow face settles
    // to a low (not black) floor, per the brief's "brighter focal side, softer
    // shadow side, visible curvature."
    vLight = smoothstep(-0.05, 0.55, ndl);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const GLOBE_FRAGMENT = /* glsl */ `
  uniform sampler2D uLandMask;
  uniform vec3 uOceanShadow;
  uniform vec3 uOceanLit;
  uniform vec3 uLandShadow;
  uniform vec3 uLandLit;
  uniform float uShadowFloor;

  varying vec2 vUv;
  varying float vLight;

  // Cheap value-noise (no textures, no extra attributes) for restrained surface
  // grain — continental-scale mottling on land, near-invisible film grain overall.
  // Deliberately simple: this is texture in the "material" sense, not a second
  // data layer, so it stays under the land-mask read in visual weight.
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
  }

  void main() {
    vec2 maskUv = vec2(vUv.x, 1.0 - vUv.y);
    float land = texture2D(uLandMask, maskUv).a;
    float light = max(vLight, uShadowFloor);

    vec3 ocean = mix(uOceanShadow, uOceanLit, light);
    vec3 ground = mix(uLandShadow, uLandLit, light);
    vec3 color = mix(ocean, ground, land);

    // Continental-scale mottling, land only — a hint of terrain variation without
    // reading as satellite noise.
    float terrain = valueNoise(maskUv * 42.0) * 0.6 + valueNoise(maskUv * 97.0) * 0.4;
    color *= 1.0 + (terrain - 0.5) * 0.09 * land;

    // Whole-sphere film grain, uniform and tiny — material grain, not a data layer.
    float grain = valueNoise(vUv * 480.0) - 0.5;
    color += grain * 0.014;

    gl_FragColor = vec4(color, 1.0);
  }
`;

// Rim-light shell: a slightly larger back-face sphere, additive blended, glowing
// only where the view grazes the silhouette (fresnel). Used twice with different
// radii/params (see Globe.tsx) — a tight inner rim that reads as a material edge
// and a softer, wider outer atmosphere — rather than one uniform glow, so the
// globe's silhouette separates cleanly from the dark background without a hard
// outline.
export const ATMOSPHERE_VERTEX = /* glsl */ `
  varying vec3 vViewNormal;

  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const ATMOSPHERE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uPower;

  varying vec3 vViewNormal;

  void main() {
    float fresnel = pow(1.0 - clamp(dot(vViewNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), uPower);
    gl_FragColor = vec4(uColor, fresnel * uIntensity);
  }
`;
