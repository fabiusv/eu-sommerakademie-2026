"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { GeoMarker, MarkerCluster } from "@/lib/world/types";
import { cellSizeForTier, clusterMarkers, zoomTierFor, type ZoomTier } from "@/lib/world/cluster";
import type { FrameInfo } from "../GlobeCanvas";
import { EARTH_RADIUS } from "../constants";
import { loadEarthModel } from "../earthModel";
import { latLonToWorldPosition } from "../geo";
import { baseDistanceFor } from "../composition";
import { projectMarker, zoomRatioFromFrame, type ProjectedPoint } from "./geometry";
import { buildSurfaceAnchorCache } from "./surfaceAnchors";
import Pin from "./Pin";
import ClusterMarker from "./ClusterMarker";

export type MarkersFrameApi = { handleFrame: (info: FrameInfo) => void };

const CLUSTER_ZOOM_IN = 0.66;

// Marker *screen size* stays close to constant regardless of how large the globe
// itself renders during zoom (brief: "DOM marker size should remain mostly
// screen-space stable") — only a subtle nudge, not proportional growth. zoomRatio is
// exactly the live camera-distance zoom multiplier (see composition.ts/geometry.ts):
// 1 is the app's neutral reference, ZOOM_MIN/ZOOM_MAX are the closest/farthest a user
// can actually zoom to.
const ZOOM_SCALE_NEAR = 1.08;
const ZOOM_SCALE_FAR = 0.9;
const ZOOM_RATIO_NEAR = 0.72;
const ZOOM_RATIO_FAR = 1.7;

function markerZoomScale(zoomRatio: number): number {
  if (zoomRatio <= 1) {
    const t = THREE.MathUtils.clamp((1 - zoomRatio) / (1 - ZOOM_RATIO_NEAR), 0, 1);
    return THREE.MathUtils.lerp(1, ZOOM_SCALE_NEAR, t);
  }
  const t = THREE.MathUtils.clamp((zoomRatio - 1) / (ZOOM_RATIO_FAR - 1), 0, 1);
  return THREE.MathUtils.lerp(1, ZOOM_SCALE_FAR, t);
}

export default function MarkersOverlay({
  markers,
  selectedId,
  onSelectPin,
  frameApiRef,
  flyTo,
  shouldSuppressClick,
}: {
  markers: GeoMarker[];
  selectedId: string | null;
  onSelectPin: (marker: GeoMarker) => void;
  frameApiRef: React.RefObject<MarkersFrameApi | null>;
  flyTo: (lat: number, lon: number, zoom?: number) => void;
  shouldSuppressClick?: () => boolean;
}) {
  const [clusters, setClusters] = useState<MarkerCluster[]>(() => clusterMarkers(markers, cellSizeForTier("mid")));
  const [earthGeometry, setEarthGeometry] = useState<THREE.BufferGeometry | null>(null);

  const tierRef = useRef<ZoomTier>("mid");
  const elementsRef = useRef(new Map<string, HTMLButtonElement>());
  const localPositionsRef = useRef(new Map<string, THREE.Vector3>());
  const interactiveRef = useRef(new Map<string, boolean>());
  const scratchPoint = useRef<ProjectedPoint>({ screenX: 0, screenY: 0, interactive: false, opacity: 0, depthScale: 1 });

  // Per-marker surface anchor, raycast once against the real sculpted mesh
  // and cached by marker id. This is the only raycasting that ever happens —
  // cluster centroids below are a cheap vector average of these, never a
  // fresh raycast, and the per-frame projection loop only ever reads from
  // localPositionsRef.
  const anchorCacheRef = useRef(new Map<string, THREE.Vector3>());

  useEffect(() => {
    let cancelled = false;
    loadEarthModel()
      .then(({ terrainGeometry }) => {
        if (!cancelled) setEarthGeometry(terrainGeometry);
      })
      .catch((error) => {
        console.error("Marker surface anchors failed to build", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Data changed (new fetch, fixtures toggled) — recluster at whatever tier the
  // camera currently sits at.
  useEffect(() => {
    setClusters(clusterMarkers(markers, cellSizeForTier(tierRef.current)));
  }, [markers]);

  // Marker data or the real mesh (whichever loads later) changed — rebuild
  // every marker's cached surface anchor in one pass.
  useEffect(() => {
    if (!earthGeometry) return;
    anchorCacheRef.current = buildSurfaceAnchorCache(earthGeometry, markers);
  }, [markers, earthGeometry]);

  // Rendered cluster/pin list changed — rebuild the local (real Earth
  // object-space) position each one needs projecting from. Happens on data,
  // mesh-load, or tier change only, never per frame. A cluster's anchor is
  // the average of its members' cached surface anchors (cheap vector math,
  // not a raycast) — clusters only ever group nearby markers, so the small
  // chord-vs-arc shrinkage from averaging is negligible.
  useEffect(() => {
    const next = new Map<string, THREE.Vector3>();
    const anchors = anchorCacheRef.current;
    for (const cluster of clusters) {
      const sum = new THREE.Vector3();
      let hits = 0;
      for (const marker of cluster.markers) {
        const anchor = anchors.get(marker.id);
        if (anchor) {
          sum.add(anchor);
          hits += 1;
        }
      }
      next.set(
        cluster.id,
        hits > 0
          ? sum.divideScalar(hits)
          : latLonToWorldPosition(cluster.lat, cluster.lon, EARTH_RADIUS)
      );
    }
    localPositionsRef.current = next;
  }, [clusters, earthGeometry]);

  const handleFrame = useCallback(
    (info: FrameInfo) => {
      const ratio = zoomRatioFromFrame(info, baseDistanceFor(info.width, info.height));
      const tier = zoomTierFor(ratio);
      if (tier !== tierRef.current) {
        tierRef.current = tier;
        setClusters(clusterMarkers(markers, cellSizeForTier(tier)));
      }

      const zoomScale = markerZoomScale(ratio);
      const point = scratchPoint.current;
      for (const [id, local] of localPositionsRef.current) {
        const el = elementsRef.current.get(id);
        if (!el) continue;

        projectMarker(info, local, point);
        el.style.transform = `translate3d(${point.screenX}px, ${point.screenY}px, 0) translate(-50%, -50%)`;
        el.style.opacity = point.opacity.toFixed(3);
        el.style.setProperty("--marker-depth-scale", (point.depthScale * zoomScale).toFixed(3));

        const wasInteractive = interactiveRef.current.get(id) ?? true;
        if (point.interactive !== wasInteractive) {
          interactiveRef.current.set(id, point.interactive);
          el.style.pointerEvents = point.interactive ? "" : "none";
          el.tabIndex = point.interactive ? 0 : -1;
          el.setAttribute("aria-hidden", point.interactive ? "false" : "true");
        }
      }
    },
    [markers]
  );

  useEffect(() => {
    frameApiRef.current = { handleFrame };
    return () => {
      frameApiRef.current = null;
    };
  }, [frameApiRef, handleFrame]);

  return (
    <div className="pointer-events-none absolute inset-0">
      {clusters.map((cluster) => {
        const isCluster = cluster.markers.length > 1;
        const marker = cluster.markers[0];
        const ariaLabel = isCluster
          ? `${cluster.markers.length} opportunities near ${marker.locationLabel} — zoom in`
          : `${marker.title}${marker.locationLabel ? ` — ${marker.locationLabel}` : ""}`;

        return (
          <button
            key={cluster.id}
            ref={(el) => {
              if (el) elementsRef.current.set(cluster.id, el);
              else elementsRef.current.delete(cluster.id);
            }}
            type="button"
            aria-label={ariaLabel}
            className="world-marker-button group pointer-events-auto absolute left-0 top-0 outline-none will-change-transform"
            style={{ transform: "translate(-100px, -100px)" }}
            onClick={() => {
              if (shouldSuppressClick?.()) return;
              if (isCluster) {
                flyTo(cluster.lat, cluster.lon, CLUSTER_ZOOM_IN);
              } else {
                onSelectPin(marker);
              }
            }}
          >
            {/* The button's own aria-label above is already the full, correct accessible
                name (an explicit aria-label wins over text content in the accessible-name
                computation, so this doesn't concatenate into it) - aria-hidden here just
                keeps the visual-only tooltip text and count badge out of the accessibility
                tree too, so tooling that reads raw textContent doesn't see them duplicated. */}
            <span aria-hidden="true">
              <span className="world-marker-tooltip pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                {isCluster ? `${cluster.markers.length} opportunities` : marker.title}
              </span>
              {isCluster ? (
                <ClusterMarker count={cluster.markers.length} />
              ) : (
                <Pin selected={marker.id === selectedId} />
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
