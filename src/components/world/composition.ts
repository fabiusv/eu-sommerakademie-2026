export const FOV_DEG = 38;
export const FOV_RAD = (FOV_DEG * Math.PI) / 180;
export const EFFECTIVE_RADIUS = 1.018; // sphere + atmosphere shell

// Fits the globe to whichever viewport dimension is limiting, deliberately over-filling
// it rather than containing the sphere with margin: a large, partially cropped planet
// reads as an immersive world-scale object, where a fully-contained one reads as a
// demo prop sitting on a page. Portrait crops harder than landscape — mobile should
// never feel like a shrunk desktop composition.
function coverageFor(aspect: number) {
  if (aspect < 0.85) return 1.58;
  if (aspect < 1.3) return 0.94;
  if (aspect < 1.6) return 1.02;
  return 1.06;
}

export function baseDistanceFor(width: number, height: number) {
  const aspect = width / height;
  const coverage = coverageFor(aspect);
  return EFFECTIVE_RADIUS / (coverage * Math.tan(FOV_RAD / 2) * Math.min(1, aspect));
}
