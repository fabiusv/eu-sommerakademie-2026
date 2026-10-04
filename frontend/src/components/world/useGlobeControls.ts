"use client";

import { useCallback, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { baseDistanceFor } from "./composition";
import {
  MAX_CAMERA_DISTANCE,
  MAX_PITCH_RAD,
  MIN_CAMERA_DISTANCE,
} from "./constants";
import {
  focusPitch,
  focusYaw,
  INTRO_VIEW_TARGET,
  orbitDirection,
  shortestAngleTarget,
} from "./geo";

export type GlobeControlsDebugState = {
  targetYaw: number;
  targetPitch: number;
  renderYaw: number;
  renderPitch: number;
  renderRoll: number;
  targetDistance: number;
  renderDistance: number;
  yawVelocity: number;
  pitchVelocity: number;
};

export type GlobeControlsHandle = {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
  onWheel: (event: React.WheelEvent<HTMLElement>) => void;
  flyTo: (lat: number, lon: number, zoom?: number) => void;
  /**
   * Live Intro->World scroll/swipe gesture override, in the same
   * offset-fraction/zoom units as `offsetTarget`/`baseZoom`. Non-null takes
   * over the offset/distance damping targets every frame (see useFrame
   * below) so the camera tracks the gesture directly instead of the phase's
   * static resting values; null hands control straight back to those static
   * values, and the existing per-frame damp glides the camera the rest of
   * the way home - no separate tween needed for the release/cancel case.
   */
  setIntroGesture: (value: { offsetX: number; offsetY: number; zoom: number } | null) => void;
  shouldSuppressClick: () => boolean;
  getDebugState: () => GlobeControlsDebugState;
};

const DRAG_THRESHOLD_PX = 5;
const DRAG_SENSITIVITY = 0.0048;
const MAX_RELEASE_VELOCITY = 4.2;
const INERTIA_FRICTION = 4.8;
const INERTIA_STOP_SPEED = 0.002;
const ORIENTATION_RESPONSE = 24; // ~42ms exponential time constant
const DISTANCE_RESPONSE = 12;
const OFFSET_RESPONSE = 5.5;
// Snappier than OFFSET_RESPONSE: while the Intro->World gesture is live, the
// camera should read as directly connected to the scroll/swipe rather than
// trailing it the same way an ordinary phase change eases in.
const GESTURE_OFFSET_RESPONSE = 9.5;
const WHEEL_SENSITIVITY = 0.001;
// Was a 540s (9-minute) revolution - imperceptible in any normal viewing
// window, which is what read as "dead" rather than "calm." 150s is still an
// unhurried, premium drift, just one you can actually see happening.
const IDLE_YAW_SPEED = (Math.PI * 2) / 150;
// A small sinusoidal pitch drift layered on top of the constant yaw drift
// while idle - the brief's "idle motion should not look dead" / "slightly
// more dramatic." Amplitude is small and always re-centered on whatever
// pitch idle started from (see idleBasePitch below), so it never fights the
// existing pitch clamp or introduces a discontinuity when idle starts/stops.
const IDLE_PITCH_SWAY_AMPLITUDE = THREE.MathUtils.degToRad(2.4);
const IDLE_PITCH_SWAY_SPEED = (Math.PI * 2) / 34; // ~34s per sway cycle
const IDLE_RESUME_DELAY_MS = 1400;
const ENTRANCE_Y_DELTA_FRACTION = -1.45;
const FLIGHT_DURATION_S = 1.15;
const TRANSITION_DURATION_S = 1.48;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
function smootherStep(value: number): number {
  const x = clamp(value, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// setPointerCapture/releasePointerCapture can throw NotFoundError in edge
// cases (pointer already released, some browsers' handling of synthetic/
// stylus input) - best-effort only, mirrors ExploreExperience's
// safeSetPointerCapture/safeReleasePointerCapture for the same reason.
function safeSetPointerCapture(target: Element | null | undefined, pointerId: number): void {
  try {
    target?.setPointerCapture?.(pointerId);
  } catch {
    // Best-effort - a failed capture doesn't invalidate the gesture.
  }
}

function safeReleasePointerCapture(target: Element | null | undefined, pointerId: number): void {
  try {
    target?.releasePointerCapture?.(pointerId);
  } catch {
    // Best-effort - a failed release doesn't invalidate the gesture.
  }
}

export function GlobeControls({
  ref,
  offsetTarget,
  baseZoom,
  idleRotation,
  entranceStarted,
  transitioning,
  transitionFocus,
  reducedMotion,
  onEntranceComplete,
  onTransitionComplete,
}: {
  ref?: React.Ref<GlobeControlsHandle>;
  offsetTarget: { xFraction: number; yFraction: number };
  baseZoom: number;
  idleRotation: boolean;
  entranceStarted: boolean;
  transitioning: boolean;
  transitionFocus?: { lat: number; lon: number };
  reducedMotion: boolean;
  onEntranceComplete?: () => void;
  onTransitionComplete?: () => void;
}) {
  const { camera, size } = useThree();

  const initialYaw = focusYaw(INTRO_VIEW_TARGET.lon);
  const initialPitch = focusPitch(INTRO_VIEW_TARGET.lat);
  const initialDistance = clamp(
    baseDistanceFor(size.width, size.height) * baseZoom,
    MIN_CAMERA_DISTANCE,
    MAX_CAMERA_DISTANCE
  );

  // The entire physical model is these target/render pairs. The Earth itself
  // never moves - every frame, the camera is placed on the orbit sphere at
  // this yaw/pitch/distance and pointed at the Earth's center, with roll
  // fixed to zero (see orbitDirection() in geo.ts).
  const targetYaw = useRef(initialYaw);
  const targetPitch = useRef(initialPitch);
  const renderYaw = useRef(initialYaw);
  const renderPitch = useRef(initialPitch);
  const targetDistance = useRef(initialDistance);
  const renderDistance = useRef(initialDistance);
  const desiredBaseDistance = useRef(initialDistance);
  const orbitDirectionScratch = useRef(new THREE.Vector3());

  const renderOffsetX = useRef(offsetTarget.xFraction);
  const renderOffsetY = useRef(
    offsetTarget.yFraction + (entranceStarted ? 0 : ENTRANCE_Y_DELTA_FRACTION)
  );
  const entranceReported = useRef(entranceStarted);

  const yawVelocity = useRef(0);
  const pitchVelocity = useRef(0);
  // Starts eligible (0, not +Infinity) so idle orbit can kick in on first
  // mount without waiting for a prior drag/wheel/flight to arm it - the
  // hero/intro globe should already feel alive before anyone touches it.
  const idleResumeAt = useRef(0);
  const idleSwayActive = useRef(false);
  const idleSwayElapsed = useRef(0);
  const idleBasePitch = useRef(initialPitch);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pressed = useRef(false);
  const dragging = useRef(false);
  const dragStartX = useRef(0);
  const dragStartY = useRef(0);
  const lastX = useRef(0);
  const lastY = useRef(0);
  const lastMoveTime = useRef(0);
  const suppressClick = useRef(false);
  const captureTarget = useRef<Element | null>(null);
  const capturePointerId = useRef<number | null>(null);
  const pinchStartSeparation = useRef(0);
  const pinchStartDistance = useRef(initialDistance);

  // flyTo and the intro→Explore transition animate the same canonical targets.
  const flightActive = useRef(false);
  const flightIsTransition = useRef(false);
  const flightElapsed = useRef(0);
  const flightDuration = useRef(FLIGHT_DURATION_S);
  const flightStartYaw = useRef(initialYaw);
  const flightStartPitch = useRef(initialPitch);
  const flightStartDistance = useRef(initialDistance);
  const flightEndYaw = useRef(initialYaw);
  const flightEndPitch = useRef(initialPitch);
  const flightEndDistance = useRef(initialDistance);
  const transitionAwaitingSettle = useRef(false);
  const transitionReported = useRef(false);

  // See GlobeControlsHandle.setIntroGesture - null while no gesture is live.
  const liveIntroGesture = useRef<{ offsetX: number; offsetY: number; zoom: number } | null>(null);

  const onEntranceCompleteRef = useRef(onEntranceComplete);
  const onTransitionCompleteRef = useRef(onTransitionComplete);

  useEffect(() => {
    onEntranceCompleteRef.current = onEntranceComplete;
    onTransitionCompleteRef.current = onTransitionComplete;
  }, [onEntranceComplete, onTransitionComplete]);

  const stopFlight = useCallback(() => {
    flightActive.current = false;
    flightIsTransition.current = false;
    transitionAwaitingSettle.current = false;
  }, []);

  const beginFlight = useCallback(
    (
      lat: number,
      lon: number,
      distance: number,
      duration: number,
      isTransition: boolean
    ) => {
      flightStartYaw.current = targetYaw.current;
      flightStartPitch.current = targetPitch.current;
      flightStartDistance.current = targetDistance.current;
      flightEndYaw.current = shortestAngleTarget(targetYaw.current, focusYaw(lon));
      flightEndPitch.current = clamp(focusPitch(lat), -MAX_PITCH_RAD, MAX_PITCH_RAD);
      flightEndDistance.current = clamp(
        distance,
        MIN_CAMERA_DISTANCE,
        MAX_CAMERA_DISTANCE
      );
      flightElapsed.current = 0;
      flightDuration.current = reducedMotion ? Math.min(duration, 0.32) : duration;
      flightIsTransition.current = isTransition;
      flightActive.current = true;
      transitionAwaitingSettle.current = false;
      yawVelocity.current = 0;
      pitchVelocity.current = 0;
      idleSwayActive.current = false;
    },
    [reducedMotion]
  );

  useEffect(() => {
    const nextDistance = clamp(
      baseDistanceFor(size.width, size.height) * baseZoom,
      MIN_CAMERA_DISTANCE,
      MAX_CAMERA_DISTANCE
    );
    desiredBaseDistance.current = nextDistance;
    if (!transitioning) targetDistance.current = nextDistance;
  }, [baseZoom, size.height, size.width, transitioning]);

  useEffect(() => {
    if (!transitioning || transitionReported.current) return;
    beginFlight(
      transitionFocus?.lat ?? 0,
      transitionFocus?.lon ?? 0,
      desiredBaseDistance.current,
      TRANSITION_DURATION_S,
      true
    );
  }, [beginFlight, transitionFocus?.lat, transitionFocus?.lon, transitioning]);

  useEffect(() => {
    if (transitioning) return;
    transitionReported.current = false;
    transitionAwaitingSettle.current = false;
  }, [transitioning]);

  useEffect(() => {
    const resetPointers = () => {
      pointers.current.clear();
      pressed.current = false;
      dragging.current = false;
      yawVelocity.current = 0;
      pitchVelocity.current = 0;
    };
    window.addEventListener("blur", resetPointers);
    return () => window.removeEventListener("blur", resetPointers);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      onPointerDown: (event) => {
        if (transitioning || (event.pointerType === "mouse" && event.button !== 0)) return;

        stopFlight();
        idleSwayActive.current = false;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        suppressClick.current = false;

        if (pointers.current.size === 1) {
          pressed.current = true;
          dragging.current = false;
          dragStartX.current = event.clientX;
          dragStartY.current = event.clientY;
          lastX.current = event.clientX;
          lastY.current = event.clientY;
          lastMoveTime.current = performance.now();
          yawVelocity.current = 0;
          pitchVelocity.current = 0;
          captureTarget.current = event.currentTarget;
          capturePointerId.current = event.pointerId;
        } else if (pointers.current.size === 2) {
          const [first, second] = [...pointers.current.values()];
          pinchStartSeparation.current = Math.hypot(
            first.x - second.x,
            first.y - second.y
          );
          pinchStartDistance.current = targetDistance.current;
          dragging.current = true;
          suppressClick.current = true;
          safeSetPointerCapture(event.currentTarget, event.pointerId);
        }
      },

      onPointerMove: (event) => {
        if (!pointers.current.has(event.pointerId)) return;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

        if (pointers.current.size >= 2) {
          const [first, second] = [...pointers.current.values()];
          const separation = Math.hypot(first.x - second.x, first.y - second.y);
          if (pinchStartSeparation.current > 0) {
            targetDistance.current = clamp(
              pinchStartDistance.current *
                (pinchStartSeparation.current / Math.max(1, separation)),
              MIN_CAMERA_DISTANCE,
              MAX_CAMERA_DISTANCE
            );
          }
          event.preventDefault();
          return;
        }

        if (!pressed.current) return;
        if (!dragging.current) {
          const travelled = Math.hypot(
            event.clientX - dragStartX.current,
            event.clientY - dragStartY.current
          );
          if (travelled < DRAG_THRESHOLD_PX) return;
          dragging.current = true;
          suppressClick.current = true;
          if (capturePointerId.current === event.pointerId) {
            safeSetPointerCapture(captureTarget.current, event.pointerId);
          }
        }

        const now = performance.now();
        const dt = Math.max((now - lastMoveTime.current) / 1000, 1 / 240);
        const dx = event.clientX - lastX.current;
        const dy = event.clientY - lastY.current;
        lastX.current = event.clientX;
        lastY.current = event.clientY;
        lastMoveTime.current = now;

        const yawDelta = dx * DRAG_SENSITIVITY;
        const pitchDelta = dy * DRAG_SENSITIVITY;
        targetYaw.current += yawDelta;
        const nextPitch = clamp(
          targetPitch.current + pitchDelta,
          -MAX_PITCH_RAD,
          MAX_PITCH_RAD
        );
        targetPitch.current = nextPitch;

        const rawYawVelocity = clamp(
          yawDelta / dt,
          -MAX_RELEASE_VELOCITY,
          MAX_RELEASE_VELOCITY
        );
        const rawPitchVelocity =
          nextPitch === -MAX_PITCH_RAD || nextPitch === MAX_PITCH_RAD
            ? 0
            : clamp(
                pitchDelta / dt,
                -MAX_RELEASE_VELOCITY,
                MAX_RELEASE_VELOCITY
              );
        yawVelocity.current = THREE.MathUtils.lerp(
          yawVelocity.current,
          rawYawVelocity,
          0.46
        );
        pitchVelocity.current = THREE.MathUtils.lerp(
          pitchVelocity.current,
          rawPitchVelocity,
          0.46
        );
        event.preventDefault();
      },

      onPointerUp: (event) => {
        pointers.current.delete(event.pointerId);
        safeReleasePointerCapture(event.currentTarget, event.pointerId);

        if (pointers.current.size === 0) {
          const velocityWeight = clamp(
            1 - (performance.now() - lastMoveTime.current) / 140,
            0,
            1
          );
          yawVelocity.current *= velocityWeight;
          pitchVelocity.current *= velocityWeight;
          pressed.current = false;
          dragging.current = false;
          idleResumeAt.current = performance.now() + IDLE_RESUME_DELAY_MS;
        } else if (pointers.current.size === 1) {
          const [remaining] = [...pointers.current.values()];
          pressed.current = true;
          dragging.current = false;
          dragStartX.current = remaining.x;
          dragStartY.current = remaining.y;
          lastX.current = remaining.x;
          lastY.current = remaining.y;
          lastMoveTime.current = performance.now();
        }
      },

      onWheel: (event) => {
        if (transitioning) return;
        stopFlight();
        targetDistance.current = clamp(
          targetDistance.current * Math.exp(event.deltaY * WHEEL_SENSITIVITY),
          MIN_CAMERA_DISTANCE,
          MAX_CAMERA_DISTANCE
        );
        // Deliberately does NOT push idleResumeAt forward, unlike drag-release
        // and flyTo below: zoom only ever touches targetDistance, never yaw/
        // pitch, so there's no reason for it to interrupt the idle orbit - the
        // brief's "orbit + zoom = one coherent camera system," not orbit
        // pausing for the duration of every scroll gesture plus a cooldown.
        event.preventDefault();
      },

      flyTo: (lat, lon, zoom) => {
        if (transitioning) return;
        pointers.current.clear();
        pressed.current = false;
        dragging.current = false;
        const distance =
          zoom === undefined
            ? targetDistance.current
            : baseDistanceFor(size.width, size.height) * zoom;
        beginFlight(lat, lon, distance, FLIGHT_DURATION_S, false);
        idleResumeAt.current = performance.now() + IDLE_RESUME_DELAY_MS;
      },

      setIntroGesture: (value) => {
        liveIntroGesture.current = value;
      },

      shouldSuppressClick: () => suppressClick.current,
      getDebugState: () => ({
        targetYaw: targetYaw.current,
        targetPitch: targetPitch.current,
        renderYaw: renderYaw.current,
        renderPitch: renderPitch.current,
        renderRoll: 0,
        targetDistance: targetDistance.current,
        renderDistance: renderDistance.current,
        yawVelocity: yawVelocity.current,
        pitchVelocity: pitchVelocity.current,
      }),
    }),
    [beginFlight, size.height, size.width, stopFlight, transitioning]
  );

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);
    const now = performance.now();

    if (flightActive.current) {
      flightElapsed.current += dt;
      const progress = clamp(flightElapsed.current / flightDuration.current, 0, 1);
      const eased = smootherStep(progress);
      targetYaw.current = THREE.MathUtils.lerp(
        flightStartYaw.current,
        flightEndYaw.current,
        eased
      );
      targetPitch.current = THREE.MathUtils.lerp(
        flightStartPitch.current,
        flightEndPitch.current,
        eased
      );
      targetDistance.current = THREE.MathUtils.lerp(
        flightStartDistance.current,
        flightEndDistance.current,
        eased
      );

      if (progress >= 1) {
        flightActive.current = false;
        if (flightIsTransition.current) transitionAwaitingSettle.current = true;
        flightIsTransition.current = false;
        idleResumeAt.current = now + IDLE_RESUME_DELAY_MS;
      }
    } else if (!pressed.current) {
      if (
        Math.abs(yawVelocity.current) > INERTIA_STOP_SPEED ||
        Math.abs(pitchVelocity.current) > INERTIA_STOP_SPEED
      ) {
        targetYaw.current += yawVelocity.current * dt;
        const proposedPitch = targetPitch.current + pitchVelocity.current * dt;
        const clampedPitch = clamp(proposedPitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);
        targetPitch.current = clampedPitch;
        if (proposedPitch !== clampedPitch) pitchVelocity.current = 0;

        const friction = Math.exp(-INERTIA_FRICTION * dt);
        yawVelocity.current *= friction;
        pitchVelocity.current *= friction;
        idleSwayActive.current = false;
      } else {
        yawVelocity.current = 0;
        pitchVelocity.current = 0;
        if (idleRotation && !reducedMotion && now >= idleResumeAt.current) {
          if (!idleSwayActive.current) {
            idleSwayActive.current = true;
            idleSwayElapsed.current = 0;
            idleBasePitch.current = targetPitch.current;
          }
          idleSwayElapsed.current += dt;
          targetYaw.current += IDLE_YAW_SPEED * dt;
          const sway = Math.sin(idleSwayElapsed.current * IDLE_PITCH_SWAY_SPEED) * IDLE_PITCH_SWAY_AMPLITUDE;
          targetPitch.current = clamp(
            idleBasePitch.current + sway,
            -MAX_PITCH_RAD,
            MAX_PITCH_RAD
          );
        } else {
          idleSwayActive.current = false;
        }
      }
    }

    renderYaw.current = THREE.MathUtils.damp(
      renderYaw.current,
      targetYaw.current,
      ORIENTATION_RESPONSE,
      dt
    );
    renderPitch.current = THREE.MathUtils.damp(
      renderPitch.current,
      targetPitch.current,
      ORIENTATION_RESPONSE,
      dt
    );
    renderDistance.current = THREE.MathUtils.damp(
      renderDistance.current,
      targetDistance.current,
      DISTANCE_RESPONSE,
      dt
    );
    const gesture = liveIntroGesture.current;
    if (gesture) {
      targetDistance.current = clamp(
        baseDistanceFor(size.width, size.height) * gesture.zoom,
        MIN_CAMERA_DISTANCE,
        MAX_CAMERA_DISTANCE
      );
    }
    const effectiveOffsetX = gesture ? gesture.offsetX : offsetTarget.xFraction;
    const effectiveOffsetY = gesture ? gesture.offsetY : offsetTarget.yFraction;

    renderOffsetX.current = THREE.MathUtils.damp(
      renderOffsetX.current,
      effectiveOffsetX,
      gesture ? GESTURE_OFFSET_RESPONSE : OFFSET_RESPONSE,
      dt
    );
    renderOffsetY.current = THREE.MathUtils.damp(
      renderOffsetY.current,
      effectiveOffsetY,
      gesture ? GESTURE_OFFSET_RESPONSE : reducedMotion ? 24 : OFFSET_RESPONSE,
      dt
    );

    // The Earth itself never rotates - orbitDirection() places the camera at
    // the point on the orbit sphere that reproduces the exact same framing
    // the old "rotate the Earth under a fixed camera" model did (see geo.ts),
    // so the whole yaw/pitch/inertia/zoom state above is unchanged; only how
    // it gets applied to the scene differs. World up stays fixed, so roll
    // stays exactly zero and the horizon can never flip, matching the
    // existing pitch clamp.
    const direction = orbitDirection(
      renderYaw.current,
      renderPitch.current,
      orbitDirectionScratch.current
    );

    if (camera instanceof THREE.PerspectiveCamera) {
      camera.setViewOffset(
        size.width,
        size.height,
        (-renderOffsetX.current * size.width) / 2,
        (renderOffsetY.current * size.height) / 2,
        size.width,
        size.height
      );
    }
    camera.position.copy(direction).multiplyScalar(renderDistance.current);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);

    if (
      entranceStarted &&
      !entranceReported.current &&
      Math.abs(renderOffsetY.current - offsetTarget.yFraction) < 0.004
    ) {
      entranceReported.current = true;
      onEntranceCompleteRef.current?.();
    }

    if (
      transitionAwaitingSettle.current &&
      !transitionReported.current &&
      Math.abs(renderYaw.current - targetYaw.current) < 0.002 &&
      Math.abs(renderPitch.current - targetPitch.current) < 0.002 &&
      Math.abs(renderDistance.current - targetDistance.current) < 0.008 &&
      Math.abs(renderOffsetX.current - offsetTarget.xFraction) < 0.004 &&
      Math.abs(renderOffsetY.current - offsetTarget.yFraction) < 0.004
    ) {
      transitionAwaitingSettle.current = false;
      transitionReported.current = true;
      onTransitionCompleteRef.current?.();
    }
  });

  return null;
}
