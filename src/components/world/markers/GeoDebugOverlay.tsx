"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { FrameInfo } from "../GlobeCanvas";
import { loadEarthModel } from "../earthModel";
import { projectMarker, type ProjectedPoint } from "./geometry";
import { buildSurfaceAnchorCache } from "./surfaceAnchors";
import type { MarkersFrameApi } from "./MarkersOverlay";

export const GEO_DEBUG_LOCATIONS: {
  id: string;
  label: string;
  lat: number;
  lon: number;
}[] = [
  { id: "north-pole", label: "North Pole", lat: 90, lon: 0 },
  { id: "south-pole", label: "South Pole", lat: -90, lon: 0 },
  { id: "origin", label: "0°N 0°E", lat: 0, lon: 0 },
  { id: "london", label: "London", lat: 51.5072, lon: -0.1276 },
  { id: "berlin", label: "Berlin", lat: 52.52, lon: 13.405 },
  { id: "paris", label: "Paris", lat: 48.8566, lon: 2.3522 },
  { id: "rome", label: "Rome", lat: 41.9028, lon: 12.4964 },
  { id: "madrid", label: "Madrid", lat: 40.4168, lon: -3.7038 },
  { id: "lisbon", label: "Lisbon", lat: 38.7223, lon: -9.1393 },
  { id: "helsinki", label: "Helsinki", lat: 60.1699, lon: 24.9384 },
  { id: "warsaw", label: "Warsaw", lat: 52.2297, lon: 21.0122 },
  { id: "athens", label: "Athens", lat: 37.9838, lon: 23.7275 },
  { id: "new-york", label: "New York", lat: 40.7128, lon: -74.006 },
  { id: "san-francisco", label: "San Francisco", lat: 37.7749, lon: -122.4194 },
  { id: "tokyo", label: "Tokyo", lat: 35.6762, lon: 139.6503 },
  { id: "sydney", label: "Sydney", lat: -33.8688, lon: 151.2093 },
  { id: "cape-town", label: "Cape Town", lat: -33.9249, lon: 18.4241 },
  { id: "buenos-aires", label: "Buenos Aires", lat: -34.6037, lon: -58.3816 },
];

export default function GeoDebugOverlay({
  frameApiRef,
}: {
  frameApiRef: React.RefObject<MarkersFrameApi | null>;
}) {
  const elementsRef = useRef(new Map<string, HTMLDivElement>());
  const scratchPoint = useRef<ProjectedPoint>({
    screenX: 0,
    screenY: 0,
    interactive: false,
    opacity: 0,
    depthScale: 1,
  });

  const [localPositions, setLocalPositions] = useState<Map<string, THREE.Vector3>>(
    () => new Map()
  );

  // Cached once, against the real sculpted mesh, after it loads - not
  // recomputed per frame or per city switch.
  useEffect(() => {
    let cancelled = false;
    loadEarthModel()
      .then(({ terrainGeometry }) => {
        if (cancelled) return;
        setLocalPositions(buildSurfaceAnchorCache(terrainGeometry, GEO_DEBUG_LOCATIONS));
      })
      .catch((error) => {
        console.error("Geo debug surface anchors failed to build", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFrame = useCallback(
    (info: FrameInfo) => {
      const projected = scratchPoint.current;
      for (const [id, local] of localPositions) {
        const element = elementsRef.current.get(id);
        if (!element) continue;
        projectMarker(info, local, projected);
        element.style.transform = `translate3d(${projected.screenX}px, ${projected.screenY}px, 0) translate(-50%, -50%)`;
        element.style.opacity = projected.opacity.toFixed(3);
      }
    },
    [localPositions]
  );

  useEffect(() => {
    frameApiRef.current = { handleFrame };
    return () => {
      frameApiRef.current = null;
    };
  }, [frameApiRef, handleFrame]);

  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden>
      {GEO_DEBUG_LOCATIONS.map((point) => (
        <div
          key={point.id}
          data-geo-debug-id={point.id}
          ref={(element) => {
            if (element) elementsRef.current.set(point.id, element);
            else elementsRef.current.delete(point.id);
          }}
          className="absolute left-0 top-0 flex flex-col items-center will-change-transform"
          style={{ transform: "translate(-100px, -100px)" }}
        >
          <span
            className="block h-2.5 w-2.5 rounded-full border-2 border-white bg-[#ff2ecb]"
            style={{ boxShadow: "0 0 0 1px #7a0057" }}
          />
          <span className="mt-1 whitespace-nowrap rounded bg-[#7a0057] px-1 py-0.5 text-[10px] font-semibold tracking-wide text-white uppercase">
            {point.label}
          </span>
        </div>
      ))}
    </div>
  );
}

