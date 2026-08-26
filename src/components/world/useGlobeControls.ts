"use client";

import { useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { baseDistanceFor } from "./composition";
import { focusPitch, focusYaw } from "./geo";

// Every mutable value below is its own ref, created and only ever mutated inside this
// single component. That's deliberate: the React Compiler's immutability check flags
// writes to nested fields of a plain object that arrived as a prop (a "shared mutable
// state bag" pattern that's common in imperative/game-loop code but breaks the
// compiler's memoization assumptions) — so instead of building one ControlsState object
// and passing it to a sibling for the useFrame integration, the DOM pointer handlers
// (exposed upward via useImperativeHandle, since <Canvas>'s event props are set by the
// parent that renders it) and the per-frame rotation/zoom integration both live here.
export type GlobeControlsHandle = {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onWheel: (e: React.WheelEvent) => void;
  /** Smoothly rotates the globe so (lat, lon) faces the camera, optionally easing
   *  toward a zoom multiplier too (see ZOOM_MIN/MAX below). Used for cluster-click
   *  "zoom toward this region" and the gentle nudge on individual pin selection. */
  flyTo: (lat: number, lon: number, zoom?: number) => void;
};

const IDLE_YAW_SPEED = (Math.PI * 2) / 540; // one calm turn every ~9 minutes at rest
const DRAG_SENSITIVITY = 0.0052; // rad rotated per pixel dragged — direct 1:1 tracking
const PITCH_ABS_LIMIT = 1.2; // ~69°, keeps the poles out of view at max tilt
const ZOOM_MIN = 0.58;
const ZOOM_MAX = 1.55;
const WHEEL_SENSITIVITY = 0.0012;
const ZOOM_DAMP_LAMBDA = 4.5;
const MIN_DT = 1 / 240;
const FLY_DAMP_LAMBDA = 2.6;
const FLY_SETTLE_EPSILON = 0.002; // rad — below this, hand control back to idle/inertia

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

// Resolves the shortest absolute rotation.y target equivalent to `targetMod` (which is
// itself unbounded-but-small, from focusYaw) given the *current*, possibly
// far-accumulated rotation — so a multi-minute-old idle drift never causes a flyTo to
// spin the long way around.
function shortestAngleTarget(current: number, targetMod: number): number {
  const twoPi = Math.PI * 2;
  let delta = (targetMod - current) % twoPi;
  if (delta > Math.PI) delta -= twoPi;
  else if (delta < -Math.PI) delta += twoPi;
  return current + delta;
}

export function GlobeControls({
  ref,
  yawRef,
  pitchRef,
}: {
  ref?: React.Ref<GlobeControlsHandle>;
  yawRef: React.RefObject<THREE.Group | null>;
  pitchRef: React.RefObject<THREE.Group | null>;
}) {
  const { camera, size } = useThree();

  const dragging = useRef(false);
  const lastX = useRef(0);
  const lastY = useRef(0);
  const lastMoveTime = useRef(0);
  const yawVelocity = useRef(0);
  const pitchVelocity = useRef(0);
  const pointerCount = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStartDistance = useRef(0);
  const pinchStartZoom = useRef(1);
  const zoomTarget = useRef(1);
  const distance = useRef(baseDistanceFor(size.width, size.height));

  const flying = useRef(false);
  const flyYawTarget = useRef(0);
  const flyPitchTarget = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      onPointerDown: (e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        pointerCount.current = pointers.current.size;
        flying.current = false;

        if (pointerCount.current === 1) {
          dragging.current = true;
          lastX.current = e.clientX;
          lastY.current = e.clientY;
          lastMoveTime.current = performance.now();
          yawVelocity.current = 0;
          pitchVelocity.current = 0;
        } else if (pointerCount.current === 2) {
          dragging.current = false;
          const pts = [...pointers.current.values()];
          pinchStartDistance.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          pinchStartZoom.current = zoomTarget.current;
        }
      },

      onPointerMove: (e) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (pointers.current.size >= 2) {
          const pts = [...pointers.current.values()];
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (pinchStartDistance.current > 0) {
            const ratio = dist / pinchStartDistance.current;
            zoomTarget.current = clamp(pinchStartZoom.current / ratio, ZOOM_MIN, ZOOM_MAX);
          }
          return;
        }

        if (!dragging.current) return;

        const now = performance.now();
        const dt = Math.max((now - lastMoveTime.current) / 1000, MIN_DT);
        const dx = e.clientX - lastX.current;
        const dy = e.clientY - lastY.current;
        lastX.current = e.clientX;
        lastY.current = e.clientY;
        lastMoveTime.current = now;

        const yawDelta = dx * DRAG_SENSITIVITY;
        const pitchDelta = dy * DRAG_SENSITIVITY;

        if (yawRef.current) yawRef.current.rotation.y += yawDelta;
        if (pitchRef.current) {
          pitchRef.current.rotation.x = clamp(
            pitchRef.current.rotation.x + pitchDelta,
            -PITCH_ABS_LIMIT,
            PITCH_ABS_LIMIT
          );
        }

        yawVelocity.current = yawDelta / dt;
        pitchVelocity.current = pitchDelta / dt;
      },

      onPointerUp: (e) => {
        pointers.current.delete(e.pointerId);
        pointerCount.current = pointers.current.size;

        if (pointerCount.current === 0) {
          dragging.current = false;
        } else if (pointerCount.current === 1) {
          const [remaining] = [...pointers.current.values()];
          dragging.current = true;
          lastX.current = remaining.x;
          lastY.current = remaining.y;
          lastMoveTime.current = performance.now();
        }
      },

      onWheel: (e) => {
        flying.current = false;
        zoomTarget.current = clamp(zoomTarget.current + e.deltaY * WHEEL_SENSITIVITY, ZOOM_MIN, ZOOM_MAX);
      },

      flyTo: (lat, lon, zoom) => {
        if (!yawRef.current || !pitchRef.current) return;
        dragging.current = false;
        pointers.current.clear();
        pointerCount.current = 0;
        flying.current = true;
        flyYawTarget.current = shortestAngleTarget(yawRef.current.rotation.y, focusYaw(lon));
        flyPitchTarget.current = clamp(focusPitch(lat), -PITCH_ABS_LIMIT, PITCH_ABS_LIMIT);
        if (zoom !== undefined) zoomTarget.current = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
      },
    }),
    [yawRef, pitchRef]
  );

  useFrame((_, rawDelta) => {
    // Clamped defensive against any large first-frame delta — most notably, this
    // Canvas's frameloop pauses entirely while the World panel is off-screen (see
    // GlobeCanvas's `active` prop), so the frame right after it resumes would
    // otherwise report a multi-second delta and every damp()/velocity-integration
    // below would jump instead of animate.
    const delta = Math.min(rawDelta, 1 / 20);

    if (flying.current) {
      if (yawRef.current && pitchRef.current) {
        yawRef.current.rotation.y = THREE.MathUtils.damp(
          yawRef.current.rotation.y,
          flyYawTarget.current,
          FLY_DAMP_LAMBDA,
          delta
        );
        pitchRef.current.rotation.x = THREE.MathUtils.damp(
          pitchRef.current.rotation.x,
          flyPitchTarget.current,
          FLY_DAMP_LAMBDA,
          delta
        );
        const settled =
          Math.abs(yawRef.current.rotation.y - flyYawTarget.current) < FLY_SETTLE_EPSILON &&
          Math.abs(pitchRef.current.rotation.x - flyPitchTarget.current) < FLY_SETTLE_EPSILON;
        if (settled) flying.current = false;
      }
    } else if (dragging.current || pointerCount.current > 0) {
      // Rotation is already applied 1:1 inside the pointer-move handler while an input
      // is active; only the idle/inertia/zoom integration below needs a frame tick.
    } else {
      yawVelocity.current = THREE.MathUtils.damp(yawVelocity.current, IDLE_YAW_SPEED, 0.55, delta);
      pitchVelocity.current = THREE.MathUtils.damp(pitchVelocity.current, 0, 3.2, delta);

      if (yawRef.current) yawRef.current.rotation.y += yawVelocity.current * delta;
      if (pitchRef.current) {
        pitchRef.current.rotation.x = clamp(
          pitchRef.current.rotation.x + pitchVelocity.current * delta,
          -PITCH_ABS_LIMIT,
          PITCH_ABS_LIMIT
        );
      }
    }

    const targetDistance = baseDistanceFor(size.width, size.height) * zoomTarget.current;
    distance.current = THREE.MathUtils.damp(distance.current, targetDistance, ZOOM_DAMP_LAMBDA, delta);
    camera.position.set(0, 0, distance.current);
    camera.lookAt(0, 0, 0);
  });

  return null;
}
