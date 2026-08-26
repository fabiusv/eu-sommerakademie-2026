"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { GlobeRig } from "./Globe";
import { GlobeControls, type GlobeControlsHandle } from "./useGlobeControls";
import { FOV_DEG } from "./composition";

// What a per-frame subscriber (the marker overlay, rendered as a DOM sibling outside
// the <Canvas>) needs to project a marker's lat/lon onto the screen this frame. Handed
// out via a callback rather than a shared ref-object: see useGlobeControls.ts for why
// this codebase avoids passing a mutable "state bag" across a component boundary.
export type FrameInfo = {
  camera: THREE.Camera;
  yawGroup: THREE.Group | null;
  pitchGroup: THREE.Group | null;
  width: number;
  height: number;
};

export type GlobeCanvasHandle = {
  flyTo: (lat: number, lon: number, zoom?: number) => void;
};

function GlobeComposition({
  yawRef,
  pitchRef,
}: {
  yawRef: React.RefObject<THREE.Group | null>;
  pitchRef: React.RefObject<THREE.Group | null>;
}) {
  const { size } = useThree();
  const isPortrait = size.width / size.height < 0.85;

  // Slight off-center composition on desktop (globe sits left-of-center, leaving the
  // right side for future UI/copy); mobile keeps it centered but lowered so the top of
  // the sphere clears the brand mark and the horizon settles toward the safe area.
  const offsetX = isPortrait ? 0 : size.width / size.height > 1.6 ? -0.34 : -0.27;
  const offsetY = isPortrait ? -0.1 : -0.015;

  return (
    <group position={[offsetX, offsetY, 0]}>
      <GlobeRig yawRef={yawRef} pitchRef={pitchRef} />
    </group>
  );
}

function FrameNotifier({
  yawRef,
  pitchRef,
  onFrame,
}: {
  yawRef: React.RefObject<THREE.Group | null>;
  pitchRef: React.RefObject<THREE.Group | null>;
  onFrame?: (info: FrameInfo) => void;
}) {
  useFrame((state) => {
    onFrame?.({
      camera: state.camera,
      yawGroup: yawRef.current,
      pitchGroup: pitchRef.current,
      width: state.size.width,
      height: state.size.height,
    });
  });
  return null;
}

export default function GlobeCanvas({
  active = true,
  onFrame,
  onControlsReady,
}: {
  /** false when the World panel is off-screen (Feed is active) — stops the R3F render
   *  loop entirely (no GPU work, no useFrame calls) without unmounting anything, so
   *  rotation/zoom/selection state survives the pause untouched (Phase 3 brief §19,
   *  §20: preserve state, but don't keep rendering what nobody can see). */
  active?: boolean;
  onFrame?: (info: FrameInfo) => void;
  /** Fired once the imperative flyTo API is available. A callback instead of a
   *  forwarded ref: this component is loaded via next/dynamic, and ref-forwarding
   *  through that boundary isn't a guarantee worth relying on — a callback is. */
  onControlsReady?: (handle: GlobeCanvasHandle) => void;
}) {
  const yawRef = useRef<THREE.Group>(null);
  const pitchRef = useRef<THREE.Group>(null);
  const controlsRef = useRef<GlobeControlsHandle>(null);

  useEffect(() => {
    onControlsReady?.({
      flyTo: (lat, lon, zoom) => controlsRef.current?.flyTo(lat, lon, zoom),
    });
    // Intentionally runs once on mount — flyTo closes over controlsRef, not over any
    // value that changes across renders, so there's nothing to resubscribe for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Canvas
      dpr={[1, 2]}
      frameloop={active ? "always" : "never"}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: FOV_DEG, near: 0.1, far: 10, position: [0, 0, 3] }}
      style={{ touchAction: "none" }}
      onPointerDown={(e) => controlsRef.current?.onPointerDown(e)}
      onPointerMove={(e) => controlsRef.current?.onPointerMove(e)}
      onPointerUp={(e) => controlsRef.current?.onPointerUp(e)}
      onPointerCancel={(e) => controlsRef.current?.onPointerUp(e)}
      onPointerLeave={(e) => controlsRef.current?.onPointerUp(e)}
      onWheel={(e) => controlsRef.current?.onWheel(e)}
    >
      <GlobeComposition yawRef={yawRef} pitchRef={pitchRef} />
      <GlobeControls ref={controlsRef} yawRef={yawRef} pitchRef={pitchRef} />
      <FrameNotifier yawRef={yawRef} pitchRef={pitchRef} onFrame={onFrame} />
    </Canvas>
  );
}
