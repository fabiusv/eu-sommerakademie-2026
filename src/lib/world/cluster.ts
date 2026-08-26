import type { GeoMarker, MarkerCluster } from "./types";

// Lat/lon grid clustering rather than continuous screen-space clustering: cell
// membership only changes with zoom (cell size), not with rotation, so the globe's
// per-frame rotate loop never needs to re-cluster — only a discrete zoom-tier change
// does (see useMarkerProjection.ts). Simple and predictable at this app's scale (tens
// to low hundreds of markers), not meant to replace a real spatial index at
// map-application scale.
export function clusterMarkers(markers: GeoMarker[], cellSizeDeg: number): MarkerCluster[] {
  const cells = new Map<string, GeoMarker[]>();

  for (const marker of markers) {
    const gx = Math.floor(marker.lon / cellSizeDeg);
    const gy = Math.floor(marker.lat / cellSizeDeg);
    const key = `${gx}:${gy}`;
    const bucket = cells.get(key);
    if (bucket) bucket.push(marker);
    else cells.set(key, [marker]);
  }

  const clusters: MarkerCluster[] = [];
  for (const [key, group] of cells) {
    const lat = group.reduce((sum, m) => sum + m.lat, 0) / group.length;
    const lon = group.reduce((sum, m) => sum + m.lon, 0) / group.length;
    clusters.push({
      id: group.length === 1 ? `pin:${group[0].id}` : `cluster:${key}`,
      lat,
      lon,
      markers: group,
    });
  }
  return clusters;
}

export type ZoomTier = "far" | "mid" | "near";

// zoomRatio = current camera distance / the viewport's baseline distance (see
// composition.ts) — >1 means zoomed further out than the default framing, <1 means
// zoomed in past it.
export function zoomTierFor(zoomRatio: number): ZoomTier {
  if (zoomRatio > 1.15) return "far";
  if (zoomRatio < 0.95) return "near";
  return "mid";
}

export function cellSizeForTier(tier: ZoomTier): number {
  switch (tier) {
    case "far":
      return 6;
    case "mid":
      return 2.5;
    case "near":
      return 0.35;
  }
}
