"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { GeoMarker, MarkerCluster } from "@/lib/world/types";
import { cellSizeForTier, clusterMarkers, zoomTierFor, type ZoomTier } from "@/lib/world/cluster";
import type { FrameInfo } from "../GlobeCanvas";
import { GLOBE_RADIUS } from "../Globe";
import { latLonToLocalPosition } from "../geo";
import { baseDistanceFor } from "../composition";
import { projectMarker, zoomRatioFromFrame, type ProjectedPoint } from "./geometry";
import Pin from "./Pin";
import ClusterMarker from "./ClusterMarker";

export type MarkersFrameApi = { handleFrame: (info: FrameInfo) => void };

const CLUSTER_ZOOM_IN = 0.66;

export default function MarkersOverlay({
  markers,
  selectedId,
  onSelectPin,
  frameApiRef,
  flyTo,
}: {
  markers: GeoMarker[];
  selectedId: string | null;
  onSelectPin: (marker: GeoMarker) => void;
  frameApiRef: React.RefObject<MarkersFrameApi | null>;
  flyTo: (lat: number, lon: number, zoom?: number) => void;
}) {
  const [clusters, setClusters] = useState<MarkerCluster[]>(() => clusterMarkers(markers, cellSizeForTier("mid")));

  const tierRef = useRef<ZoomTier>("mid");
  const elementsRef = useRef(new Map<string, HTMLButtonElement>());
  const localPositionsRef = useRef(new Map<string, THREE.Vector3>());
  const interactiveRef = useRef(new Map<string, boolean>());
  const scratchPoint = useRef<ProjectedPoint>({ screenX: 0, screenY: 0, interactive: false, opacity: 0 });

  // Data changed (new fetch, fixtures toggled) — recluster at whatever tier the
  // camera currently sits at.
  useEffect(() => {
    setClusters(clusterMarkers(markers, cellSizeForTier(tierRef.current)));
  }, [markers]);

  // Rendered cluster/pin list changed — rebuild the local (sphere object-space)
  // position each one needs projecting from. Happens on data or tier change only,
  // never per frame.
  useEffect(() => {
    const next = new Map<string, THREE.Vector3>();
    for (const cluster of clusters) {
      const [x, y, z] = latLonToLocalPosition(cluster.lat, cluster.lon, GLOBE_RADIUS);
      next.set(cluster.id, new THREE.Vector3(x, y, z));
    }
    localPositionsRef.current = next;
  }, [clusters]);

  const handleFrame = useCallback(
    (info: FrameInfo) => {
      const ratio = zoomRatioFromFrame(info, baseDistanceFor(info.width, info.height));
      const tier = zoomTierFor(ratio);
      if (tier !== tierRef.current) {
        tierRef.current = tier;
        setClusters(clusterMarkers(markers, cellSizeForTier(tier)));
      }

      const point = scratchPoint.current;
      for (const [id, local] of localPositionsRef.current) {
        const el = elementsRef.current.get(id);
        if (!el) continue;

        projectMarker(info, local, point);
        el.style.transform = `translate(${point.screenX}px, ${point.screenY}px) translate(-50%, -50%)`;
        el.style.opacity = point.opacity.toFixed(3);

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
          ? `${cluster.markers.length} opportunities near ${marker.city ?? "this area"} — zoom in`
          : `${marker.title}${marker.city ? ` — ${marker.city}` : ""}`;

        return (
          <button
            key={cluster.id}
            ref={(el) => {
              if (el) elementsRef.current.set(cluster.id, el);
              else elementsRef.current.delete(cluster.id);
            }}
            type="button"
            aria-label={ariaLabel}
            className="group pointer-events-auto absolute left-0 top-0 outline-none will-change-transform"
            style={{ transform: "translate(-100px, -100px)" }}
            onClick={() => {
              if (isCluster) {
                flyTo(cluster.lat, cluster.lon, CLUSTER_ZOOM_IN);
              } else {
                onSelectPin(marker);
              }
            }}
          >
            <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#0a1128]/90 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
              {isCluster ? `${cluster.markers.length} opportunities` : marker.title}
            </span>
            {isCluster ? (
              <ClusterMarker count={cluster.markers.length} />
            ) : (
              <Pin selected={marker.id === selectedId} />
            )}
          </button>
        );
      })}
    </div>
  );
}
