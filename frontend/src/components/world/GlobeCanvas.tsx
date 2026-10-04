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
  setIntroGesture: (value: { offsetX: number; offsetY: number; zoom: number } | null) => void;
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

// Every renderable that can own its own shader program - the same set
// WebGLRenderer.compile()'s internal scene.traverse() gathers materials
// from. Compiling these one at a time (see the warm-up loop below) instead
// of handing the whole scene to compile()/compileAsync() in one call is
// what actually spreads the compile cost across frames.
function collectSceneRenderables(scene: THREE.Scene): THREE.Object3D[] {
  const renderables: THREE.Object3D[] = [];
  scene.traverse((child) => {
    const flags = child as unknown as {
      isMesh?: boolean;
      isPoints?: boolean;
      isLine?: boolean;
      isSprite?: boolean;
    };
    if (flags.isMesh || flags.isPoints || flags.isLine || flags.isSprite) {
      renderables.push(child);
    }
  });
  return renderables;
}

function nextRenderFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

// Leaves headroom in a ~16.6ms (60fps) frame for the preloader's own rAF
// canvas paint to still land - see the warm-up loop below.
const WARMUP_FRAME_BUDGET_MS = 8;

// Post-warm-up settle gate: once every texture/shader is compiled, don't
// report ready off the very next frame - a single fast frame proves nothing
// about whether the scene has actually settled (a pending React commit, a
// still-resolving compileAsync poll, or GC from the warm-up allocations can
// all still be one frame away). Require several *consecutive* frames under
// budget instead of a bare counter, so any one slow frame - the actual
// signal that something is still going on - resets the count rather than
// being averaged away.
const STABLE_FRAMES_REQUIRED = 8;
// ~16.7ms is the 60Hz budget; doubled gives slack for the odd unrelated
// hiccup (GC, compositor) without accepting a scene that's genuinely still
// dropping frames.
const STABLE_FRAME_BUDGET_MS = 33.4;

// Hard ceiling on the stable-frame gate above: on a machine that never
// sustains 8 consecutive sub-33.4ms frames - a background/throttled tab, a
// software-rendered GPU (no hardware acceleration, e.g. some VMs/sandboxes),
// or a genuinely low-end device - `consecutiveStableFrames` can reset to 0
// forever even though the scene finished warming up (`warmupComplete`
// true). Without a ceiling that's an infinite wait behind
// PreloaderOverlay for every route this mounts under (every page renders
// ExploreExperience), not just World. This only ever fires the *late* path;
// the normal case still reports on the first 8 genuinely stable frames,
// same as before.
const STABLE_GATE_MAX_WAIT_MS = 5000;

/**
 * Turns "the GLB promise resolved" into a real display-readiness signal.
 * The coordinator waits for the Earth to be committed and the PMREM
 * environment to exist, explicitly initializes every material texture,
 * compiles all visible shaders, then requires several consecutive
 * under-budget frames (STABLE_FRAMES_REQUIRED) before releasing the page
 * preloader/entrance - not just one, so a scene that's still settling (a
 * late React commit, a still-draining compileAsync poll) can't slip through
 * on a single lucky frame. This includes the ocean, clouds, atmosphere,
 * starfield, and their lighting resources in one gate.
 */
function SceneReadiness({
  earthMounted,
  environmentReady,
  onReady,
  onWarmed,
}: {
  earthMounted: boolean;
  environmentReady: boolean;
  onReady?: () => void;
  onWarmed?: () => void;
}) {
  const { gl, scene, camera } = useThree();
  const warmupStarted = useRef(false);
  const warmupComplete = useRef(false);
  const warmupCompletedAt = useRef(0);
  const consecutiveStableFrames = useRef(0);
  const reported = useRef(false);
  const onReadyRef = useRef(onReady);
  const onWarmedRef = useRef(onWarmed);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    onWarmedRef.current = onWarmed;
  }, [onWarmed]);

  useEffect(() => {
    if (!earthMounted || !environmentReady || warmupStarted.current) return;
    warmupStarted.current = true;
    let cancelled = false;

    // The Canvas has frameloop="always" from the moment it mounts (it keeps
    // rendering behind the preloader so idle motion is already live) - so
    // R3F's own regular per-frame render() call is racing this warm-up the
    // entire time. The instant the Earth's <primitive> commits, that
    // regular render() will be asked to draw it for the first time and,
    // per three's normal lazy-compile-on-first-draw behavior, will compile
    // every one of its materials right there in a single uncontrolled
    // frame - stealing the compile work this loop exists to spread out
    // from underneath it. Hiding each renderable until *this* loop has
    // explicitly compiled it closes that race: an invisible object is
    // skipped by render()'s scene walk entirely, so it can never be
    // force-compiled ahead of its turn.
    const hidden = new Map<THREE.Object3D, boolean>();

    const warmScene = async () => {
      performance.mark("earth:gpu-warmup:start");
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      // Upload GLB textures (ocean/clearcoat normals, PMREM cubemap, ...)
      // and compile every renderable's shader program under a per-frame
      // time budget instead of handing the whole scene to gl.compile()/
      // compileAsync() in one call. That single call was the actual
      // multi-second stall between the preloader and the Intro: it runs
      // one scene.traverse() that calls initTexture/compileShader/
      // linkProgram for every texture and material back to back with no
      // yielding in between (see WebGLRenderer.compile in
      // three/src/renderers/WebGLRenderer.js - compileAsync's "async" part
      // is only the KHR_parallel_shader_compile *readiness poll*
      // afterward, not the compile call itself). With the Earth's
      // clearcoat/transmission material, the ocean/clouds/atmosphere/
      // oceanFloor shells, AtmosphereRim's fresnel shader, and the
      // starfield's several custom materials + per-tier point clouds all
      // initializing in that one call, this measured (Chrome trace,
      // production build) as a single ~5.2s main-thread task - long enough
      // to stall the preloader's own rAF canvas animation and make it look
      // frozen right before the Intro suddenly appeared.
      //
      // Budgeted rather than strictly one-item-per-frame: most of these
      // textures/programs are cheap enough that several fit in one frame's
      // headroom, while any one genuinely expensive item (a large texture
      // upload, a complex shader link) still gets to spend the whole
      // budget and, if needed, run past it alone rather than being starved
      // by a fixed per-item cap.
      let frameDeadline = performance.now() + WARMUP_FRAME_BUDGET_MS;
      const spend = async () => {
        if (performance.now() < frameDeadline) return;
        await nextRenderFrame();
        if (cancelled) return;
        frameDeadline = performance.now() + WARMUP_FRAME_BUDGET_MS;
      };

      for (const texture of collectSceneTextures(scene)) {
        gl.initTexture(texture);
        await spend();
        if (cancelled) return;
      }

      const renderables = collectSceneRenderables(scene);
      for (const object of renderables) {
        hidden.set(object, object.visible);
        object.visible = false;
      }

      for (const object of renderables) {
        gl.compile(object, camera, scene);
        object.visible = hidden.get(object) ?? true;
        await spend();
        if (cancelled) return;
      }

      // Every program and texture is now already warmed/cached, so this
      // call is cheap (cache lookups, no new compiles or uploads) - it's
      // only being used here for its real job: polling
      // KHR_parallel_shader_compile so no still-compiling program is ever
      // bound on the first real frame.
      try {
        await gl.compileAsync(scene, camera);
      } catch (error) {
        // Some WebGL implementations cannot use parallel shader compilation;
        // the synchronous compiler is a safe warm-up fallback, not a reason to
        // reveal a partially initialized Earth.
        console.warn("Parallel scene warm-up unavailable; using synchronous compilation", error);
        gl.compile(scene, camera);
      }

      if (!cancelled) {
        warmupComplete.current = true;
        warmupCompletedAt.current = performance.now();
        performance.mark("earth:gpu-warmup:end");
        performance.measure("earth:gpu-warmup", "earth:gpu-warmup:start", "earth:gpu-warmup:end");
        // Reveal only now - every texture/program this scene owns has just
        // been explicitly initialized/compiled by the loop above under a
        // controlled per-frame budget. The earth group (see GlobeRig) starts
        // `visible={false}` on its very first render and has stayed that way
        // through this entire effect, so there is no frame - not even one -
        // where the ordinary per-frame render() call could have drawn it
        // with cold textures/shaders and triggered three's uncontrolled
        // lazy-compile-on-first-draw path (WebGLTextures' onFirstUse) in a
        // single uninterrupted burst. Confirmed via a real V8 CPU profile
        // that this exact path (onFirstUse -> texSubImage2D) was previously
        // responsible for a ~500ms frame right at this point in the timeline.
        onWarmedRef.current?.();
      }
    };

    void warmScene();
    return () => {
      cancelled = true;
      // Unmount/re-run mid warm-up (e.g. dev Strict Mode) must not leave any
      // object permanently hidden.
      for (const [object, wasVisible] of hidden) object.visible = wasVisible;
    };
  }, [camera, earthMounted, environmentReady, gl, scene]);

  useFrame((_, delta) => {
    if (!warmupComplete.current || reported.current) return;
    const frameMs = delta * 1000;
    consecutiveStableFrames.current =
      frameMs <= STABLE_FRAME_BUDGET_MS ? consecutiveStableFrames.current + 1 : 0;
    const timedOut = performance.now() - warmupCompletedAt.current >= STABLE_GATE_MAX_WAIT_MS;
    if (consecutiveStableFrames.current < STABLE_FRAMES_REQUIRED && !timedOut) return;
    reported.current = true;
    performance.mark("earth:ready");
    performance.measure("earth:stabilization", "earth:gpu-warmup:end", "earth:ready");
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
  // Starts false on the earth group's very first render (see GlobeRig's
  // `visible={earthRevealed}`) - not flipped true by a later effect reacting
  // to the mount, which would leave a real gap of at least one frame where
  // the group defaults to visible with cold textures/shaders. See
  // SceneReadiness's onWarmed callback for why that gap matters.
  const [earthRevealed, setEarthRevealed] = useState(false);
  const handleEarthMounted = useCallback(() => setEarthMounted(true), []);
  const handleEnvironmentReady = useCallback(() => setEnvironmentReady(true), []);
  const handleEarthWarmed = useCallback(() => setEarthRevealed(true), []);

  useEffect(() => {
    onControlsReady?.({
      flyTo: (lat, lon, zoom) => controlsRef.current?.flyTo(lat, lon, zoom),
      onPointerDown: (event) => controlsRef.current?.onPointerDown(event),
      onPointerMove: (event) => controlsRef.current?.onPointerMove(event),
      onPointerUp: (event) => controlsRef.current?.onPointerUp(event),
      onWheel: (event) => controlsRef.current?.onWheel(event),
      setIntroGesture: (value) => controlsRef.current?.setIntroGesture(value),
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
      onCreated={() => performance.mark("earth:canvas-created")}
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
      <GlobeRig earthRef={earthRef} onEarthMounted={handleEarthMounted} revealed={earthRevealed} />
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
        onWarmed={handleEarthWarmed}
      />
    </Canvas>
  );
}
