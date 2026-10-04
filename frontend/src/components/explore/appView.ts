export const APP_SURFACES = ["world", "feed", "news", "institutions"] as const;

export type AppSurface = (typeof APP_SURFACES)[number];

export function surfaceIndex(surface: AppSurface): number {
  return APP_SURFACES.indexOf(surface);
}

export function surfaceForPath(pathname: string): AppSurface | null {
  if (pathname === "/") return null;
  return APP_SURFACES.find((surface) => pathname === `/${surface}`) ?? null;
}

export function pathForSurface(surface: AppSurface): string {
  return `/${surface}`;
}

export function adjacentSurface(surface: AppSurface, direction: -1 | 1): AppSurface {
  const index = surfaceIndex(surface);
  return APP_SURFACES[Math.max(0, Math.min(APP_SURFACES.length - 1, index + direction))];
}

const EDGE_RESISTANCE = 0.3;
const DISTANCE_COMMIT_FRACTION = 0.2;
const FLING_VELOCITY_PX_MS = 0.5;
const MIN_FLING_DISTANCE_PX = 22;

export function clampSurfaceDrag(surface: AppSurface, offsetPx: number, viewportWidth: number): number {
  const index = surfaceIndex(surface);
  const min = index < APP_SURFACES.length - 1 ? -viewportWidth : 0;
  const max = index > 0 ? viewportWidth : 0;

  if (offsetPx < min) return min + (offsetPx - min) * EDGE_RESISTANCE;
  if (offsetPx > max) return max + (offsetPx - max) * EDGE_RESISTANCE;
  return offsetPx;
}

export function resolveSurfaceSwipe(
  surface: AppSurface,
  offsetPx: number,
  velocityPxPerMs: number,
  viewportWidth: number
): AppSurface {
  const distance = viewportWidth * DISTANCE_COMMIT_FRACTION;
  if (
    offsetPx < -distance ||
    (offsetPx < -MIN_FLING_DISTANCE_PX && velocityPxPerMs < -FLING_VELOCITY_PX_MS)
  ) {
    return adjacentSurface(surface, 1);
  }
  if (
    offsetPx > distance ||
    (offsetPx > MIN_FLING_DISTANCE_PX && velocityPxPerMs > FLING_VELOCITY_PX_MS)
  ) {
    return adjacentSurface(surface, -1);
  }
  return surface;
}
