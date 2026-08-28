"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { GlobeRig } from "./Globe";
import SceneEnvironment from "./SceneEnvironment";
import {
  GlobeControls,
  type GlobeControlsDebugState,
  type GlobeControlsHandle,
} from "./useGlobeControls";
import { CAMERA_FOV_DEG } from "./constants";

export type GlobeOffsetTarget = { xFraction: number; yFraction: number };

export type FrameInfo = {
  camera: THREE.Camera;
  earthGroup: THREE.Group | null;
  width: number;
  height: number;
};

export type GlobeCanvasHandle = {
  flyTo: (lat: number, lon: number, zoom?: number) => void;
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
  onWheel: (event: React.WheelEvent<HTMLElement>) => void;
  shouldSuppressClick: () => boolean;
  getDebugState: () => GlobeControlsDebugState;
};

function FrameNotifier({
  earthRef,
  onFrame,
}: {
  earthRef: React.RefObject<THREE.Group | null>;
  onFrame?: (info: FrameInfo) => void;
}) {
  useFrame((state) => {
    onFrame?.({
      camera: state.camera,
      earthGroup: earthRef.current,
      width: state.size.width,
      height: state.size.height,
    });
  });
  return null;
}

function collectSceneTextures(scene: THREE.Scene): THREE.Texture[] {
  const textures = new Set<THREE.Texture>();

  scene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        const texture = value as THREE.Texture | undefined;
        if (texture?.isTexture) textures.add(texture);
      }
    }
  });

  if (scene.environment?.isTexture) textures.add(scene.environment);
  if (scene.background instanceof THREE.Texture) textures.add(scene.background);
  return [...textures];
}

/**
 * Turns "the GLB promise resolved" into a real display-readiness signal.
 * The coordinator waits for the Earth to be committed and the PMREM
 * environment to exist, explicitly initializes every material texture,
 * compiles all visible shaders, then lets a complete Canvas frame land before
 * releasing the page preloader. This includes the ocean, clouds, atmosphere,
 * starfield, and their lighting resources in one gate.
 */
function SceneReadiness({
  earthMounted,
  environmentReady,
  onReady,
}: {
  earthMounted: boolean;
  environmentReady: boolean;
  onReady?: () => void;
}) {
  const { gl, scene, camera } = useThree();
  const warmupStarted = useRef(false);
  const warmupComplete = useRef(false);
  const renderedFrames = useRef(0);
  const reported = useRef(false);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    if (!earthMounted || !environmentReady || warmupStarted.current) return;
    warmupStarted.current = true;
    let cancelled = false;

    const warmScene = async () => {
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      // initTexture forces decoded GLB images (including ocean normal and
      // clearcoat inputs) plus the PMREM cubemap onto the GPU now, while the
      // hyperspace loader still covers the canvas.
      for (const texture of collectSceneTextures(scene)) gl.initTexture(texture);

      try {
        await gl.compileAsync(scene, camera);
      } catch (error) {
        // Some WebGL implementations cannot use parallel shader compilation;
        // the synchronous compiler is a safe warm-up fallback, not a reason to
        // reveal a partially initialized Earth.
        console.warn("Parallel scene warm-up unavailable; using synchronous compilation", error);
        gl.compile(scene, camera);
      }

      if (!cancelled) warmupComplete.current = true;
    };

    void warmScene();
    return () => {
      cancelled = true;
    };
  }, [camera, earthMounted, environmentReady, gl, scene]);

  useFrame(() => {
    if (!warmupComplete.current || reported.current) return;
    renderedFrames.current += 1;
    // useFrame callbacks run immediately before R3F renders. Reaching the
    // second callback proves one full warm scene frame has already landed.
    if (renderedFrames.current < 2) return;
    reported.current = true;
    onReadyRef.current?.();
  });

  return null;
}

export default function GlobeCanvas({
  active = true,
  offsetTarget = { xFraction: -0.3, yFraction: 0 },
  idleRotation = false,
  baseZoom = 1,
  entranceStarted = true,
  transitioning = false,
  transitionFocus,
  reducedMotion = false,
  dprMax = 1.5,
  onEntranceComplete,
  onTransitionComplete,
  onSceneReady,
  onFrame,
  onControlsReady,
  children,
}: {
  active?: boolean;
  offsetTarget?: GlobeOffsetTarget;
  idleRotation?: boolean;
  baseZoom?: number;
  entranceStarted?: boolean;
  transitioning?: boolean;
  transitionFocus?: { lat: number; lon: number };
  reducedMotion?: boolean;
  dprMax?: number;
  onEntranceComplete?: () => void;
  onTransitionComplete?: () => void;
  onSceneReady?: () => void;
  onFrame?: (info: FrameInfo) => void;
  onControlsReady?: (handle: GlobeCanvasHandle) => void;
  children?: React.ReactNode;
}) {
  const earthRef = useRef<THREE.Group>(null);
  const controlsRef = useRef<GlobeControlsHandle>(null);
  const [earthMounted, setEarthMounted] = useState(false);
  const [environmentReady, setEnvironmentReady] = useState(false);
  const handleEarthMounted = useCallback(() => setEarthMounted(true), []);
  const handleEnvironmentReady = useCallback(() => setEnvironmentReady(true), []);

  useEffect(() => {
    onControlsReady?.({
      flyTo: (lat, lon, zoom) => controlsRef.current?.flyTo(lat, lon, zoom),
      onPointerDown: (event) => controlsRef.current?.onPointerDown(event),
      onPointerMove: (event) => controlsRef.current?.onPointerMove(event),
      onPointerUp: (event) => controlsRef.current?.onPointerUp(event),
      onWheel: (event) => controlsRef.current?.onWheel(event),
      shouldSuppressClick: () => controlsRef.current?.shouldSuppressClick() ?? false,
      getDebugState: () =>
        controlsRef.current?.getDebugState() ?? {
          targetYaw: 0,
          targetPitch: 0,
          renderYaw: 0,
          renderPitch: 0,
          renderRoll: 0,
          targetDistance: 0,
          renderDistance: 0,
          yawVelocity: 0,
          pitchVelocity: 0,
        },
    });
  }, [onControlsReady]);

  return (
    <Canvas
      dpr={[1, dprMax]}
      frameloop={active ? "always" : "never"}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.2,
      }}
      camera={{
        fov: CAMERA_FOV_DEG,
        near: 0.1,
        far: 60,
        position: [0, 0, 3],
      }}
      style={{ pointerEvents: "none" }}
    >
      {children}
      <SceneEnvironment onReady={handleEnvironmentReady} />
      {/* Soft warm-white sky / cool deep-blue ground fill, on top of the PMREM
          environment - this is what keeps the terminator's shadow side legible
          (never pure black) without flattening the day side's contrast the way
          cranking ambient alone would. Rebalanced toward more contrast: the
          ground color is deepened (more shadow-side richness) and both this
          and the flat ambient term are dialed back a notch, while the
          directional "sun" is nudged up - the previous mix's total fill
          (hemisphere 0.7 + ambient 0.35 + env 0.5) was flattening the
          day/night terminator more than intended. */}
      <hemisphereLight args={["#fff7ec", "#0e1836", 0.55]} />
      <ambientLight intensity={0.22} />
      <directionalLight position={[-4, 3, 4.5]} intensity={2.3} />
      <GlobeRig earthRef={earthRef} onEarthMounted={handleEarthMounted} />
      <GlobeControls
        ref={controlsRef}
        offsetTarget={offsetTarget}
        baseZoom={baseZoom}
        idleRotation={idleRotation}
        entranceStarted={entranceStarted}
        transitioning={transitioning}
        transitionFocus={transitionFocus}
        reducedMotion={reducedMotion}
        onEntranceComplete={onEntranceComplete}
        onTransitionComplete={onTransitionComplete}
      />
      <FrameNotifier earthRef={earthRef} onFrame={onFrame} />
      <SceneReadiness
        earthMounted={earthMounted}
        environmentReady={environmentReady}
        onReady={onSceneReady}
      />
    </Canvas>
  );
}
