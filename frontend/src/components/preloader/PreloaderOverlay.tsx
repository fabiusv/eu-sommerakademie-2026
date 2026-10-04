"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./preloader.module.css";

// readyToExit = minimumDurationElapsed && criticalAppReady. `ready` is the
// caller's single combined readiness signal (e.g. ExploreExperience's
// `sceneReady && fontsReady`, where `sceneReady` already folds together the
// Earth, ocean, clouds, atmosphere, background, and shader warm-up into one
// gate - see GlobeCanvas's SceneReadiness). The floor below exists only so a
// fast/cached load still reads as a deliberate brand moment instead of a
// one-frame flash; it never blocks past the moment `ready` actually goes true.
export const MIN_PRELOAD_MS = 2500;
const EXIT_MS = 300;

// LOADING -> EXITING -> DONE. ("READY" is the instant `ready` and the
// minimum-duration floor are both satisfied - it has no duration of its own,
// so it's the trigger that flips LOADING straight to EXITING rather than a
// fourth state to hold.)
type LoaderState = "loading" | "exiting" | "done";

export default function PreloaderOverlay({
  ready = true,
  onExit,
  onComplete,
}: {
  ready?: boolean;
  onExit?: () => void;
  onComplete?: () => void;
}) {
  const [state, setState] = useState<LoaderState>("loading");
  const startedAtRef = useRef(0);
  const onExitRef = useRef(onExit);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onExitRef.current = onExit;
    onCompleteRef.current = onComplete;
  }, [onExit, onComplete]);

  useEffect(() => {
    startedAtRef.current = performance.now();
  }, []);

  useEffect(() => {
    if (!ready || state !== "loading") return;
    const elapsed = performance.now() - startedAtRef.current;
    const timer = window.setTimeout(
      () => setState("exiting"),
      Math.max(0, MIN_PRELOAD_MS - elapsed)
    );
    return () => window.clearTimeout(timer);
  }, [ready, state]);

  useEffect(() => {
    if (state !== "exiting") return;
    // Fires the instant the fade begins, not after it finishes, so the
    // Intro underneath can start its own reveal in parallel with this
    // overlay fading out instead of behind a serial hard cut.
    onExitRef.current?.();
    const timer = window.setTimeout(() => {
      setState("done");
      onCompleteRef.current?.();
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state === "done") return null;

  return (
    <div
      className={`${styles.preloader} ${state === "exiting" ? styles.preloaderExiting : ""}`}
      role="status"
      aria-label="Loading"
    >
      <HyperspaceField phase={state} exitMs={EXIT_MS} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hyperspace visual layer
//
// Purely decorative — owns none of the readiness/timing logic above, only the
// pixels. One canvas, one rAF loop, everything preallocated at setup so the
// per-frame path never allocates (see PALETTES/star buffers below) - the
// Earth/ocean/shader warm-up is competing for the same main thread, so this
// has to stay cheap enough to not matter.
// ---------------------------------------------------------------------------

// Elapsed-ms anchors for the accelerate-then-cruise curve. These only shape
// the *approach* to peak speed; once past PEAK_AT the field simply cruises at
// PEAK_SPEED for as long as `ready` takes to arrive (which can be well past
// MIN_PRELOAD_MS on a slow load) — only the real "exiting" transition below
// triggers the arrival ramp-down, never a fixed clock.
const ESTABLISH_END_MS = 350;
const ACCEL_END_MS = 900;
const PEAK_AT_MS = 1850;

const IDLE_SPEED = 0.035; // z-units/sec — near-static establishment drift
const CRUISE_SPEED = 0.55; // z-units/sec — end of the acceleration ramp
const PEAK_SPEED = 2.15; // z-units/sec — full hyperspace

const Z_MIN = 0.05;
const Z_MAX = 1.7;
const MAX_DT = 0.045; // clamp so a slow frame can't fling stars across the screen

type StarKind = 0 | 1 | 2 | 3 | 4; // dim white, medium white, bright white, faint blue-white, gold accent

const KIND_WEIGHTS: { kind: StarKind; weight: number }[] = [
  { kind: 0, weight: 0.58 },
  { kind: 1, weight: 0.22 },
  { kind: 2, weight: 0.08 },
  { kind: 3, weight: 0.07 },
  { kind: 4, weight: 0.05 },
];

const KIND_STYLE: Record<StarKind, { rgb: string; baseWidth: number; baseAlpha: number }> = {
  0: { rgb: "201,214,245", baseWidth: 0.85, baseAlpha: 0.5 },
  1: { rgb: "255,255,255", baseWidth: 1.15, baseAlpha: 0.75 },
  2: { rgb: "255,255,255", baseWidth: 1.75, baseAlpha: 0.95 },
  3: { rgb: "160,196,255", baseWidth: 1.0, baseAlpha: 0.45 },
  4: { rgb: "255,204,0", baseWidth: 1.25, baseAlpha: 0.8 },
};

const ALPHA_STEPS = 40;

// One small rgba() string table per kind, indexed by a quantized alpha - the
// per-frame path only ever indexes into this, it never builds a string
// (avoids per-star/per-frame allocation and the GC pauses that come with it).
function buildPalettes(): Record<StarKind, string[]> {
  const palettes = {} as Record<StarKind, string[]>;
  (Object.keys(KIND_STYLE) as unknown as StarKind[]).forEach((kind) => {
    const { rgb } = KIND_STYLE[Number(kind) as StarKind];
    const steps: string[] = [];
    for (let i = 0; i <= ALPHA_STEPS; i++) {
      steps.push(`rgba(${rgb},${(i / ALPHA_STEPS).toFixed(3)})`);
    }
    palettes[Number(kind) as StarKind] = steps;
  });
  return palettes;
}

const PALETTES = buildPalettes();

function paletteColor(kind: StarKind, alpha: number): string {
  const clamped = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return PALETTES[kind][Math.round(clamped * ALPHA_STEPS)];
}

function pickKind(random: number): StarKind {
  let acc = 0;
  for (const { kind, weight } of KIND_WEIGHTS) {
    acc += weight;
    if (random <= acc) return kind;
  }
  return 0;
}

function starCountFor(width: number): number {
  if (width < 640) return 260;
  if (width < 1024) return 420;
  return 640;
}

function dprCapFor(width: number): number {
  return width < 768 ? 1.5 : 2;
}

function smoothstep(t: number): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  return clamped * clamped * (3 - 2 * clamped);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Elapsed-ms -> z-units/sec, following the 0-350-900-1850 accelerate curve
// from the brief. Past PEAK_AT_MS it holds at PEAK_SPEED indefinitely — the
// "cruise" state that absorbs however long `ready` actually takes.
function speedForElapsed(elapsedMs: number): number {
  if (elapsedMs < ESTABLISH_END_MS) {
    return lerp(IDLE_SPEED * 0.5, IDLE_SPEED, smoothstep(elapsedMs / ESTABLISH_END_MS));
  }
  if (elapsedMs < ACCEL_END_MS) {
    return lerp(IDLE_SPEED, CRUISE_SPEED, smoothstep((elapsedMs - ESTABLISH_END_MS) / (ACCEL_END_MS - ESTABLISH_END_MS)));
  }
  if (elapsedMs < PEAK_AT_MS) {
    return lerp(CRUISE_SPEED, PEAK_SPEED, smoothstep((elapsedMs - ACCEL_END_MS) / (PEAK_AT_MS - ACCEL_END_MS)));
  }
  return PEAK_SPEED;
}

function HyperspaceField({ phase, exitMs }: { phase: LoaderState; exitMs: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useLayoutEffect(() => {
    if (!canvasRef.current) return;
    const canvasEl: HTMLCanvasElement = canvasRef.current;
    const context = canvasEl.getContext("2d", { alpha: false });
    if (!context) return;
    const ctx: CanvasRenderingContext2D = context;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const starCount = starCountFor(window.innerWidth);

    // Struct-of-arrays, preallocated once - the animation loop only ever
    // mutates these in place, never pushes/allocates.
    const wx = new Float32Array(starCount);
    const wy = new Float32Array(starCount);
    const z = new Float32Array(starCount);
    const prevScreenX = new Float32Array(starCount);
    const prevScreenY = new Float32Array(starCount);
    const kind = new Uint8Array(starCount);
    const twinklePhase = new Float32Array(starCount);
    const twinkleSpeed = new Float32Array(starCount);

    let width = 0;
    let height = 0;
    let halfW = 0;
    let halfH = 0;
    let centerX = 0;
    let centerY = 0;
    let bgGradient: CanvasGradient | null = null;
    let liftGradient: CanvasGradient | null = null;

    function project(x: number, y: number, depth: number) {
      return {
        x: centerX + (x * halfW) / depth,
        y: centerY + (y * halfH) / depth,
      };
    }

    function spawnStar(i: number, initial: boolean) {
      wx[i] = (Math.random() * 2 - 1) * 1.1;
      wy[i] = (Math.random() * 2 - 1) * 1.1;
      z[i] = initial ? Z_MIN + Math.random() * (Z_MAX - Z_MIN) : Z_MAX * (0.7 + Math.random() * 0.5);
      kind[i] = pickKind(Math.random());
      twinklePhase[i] = Math.random() * Math.PI * 2;
      twinkleSpeed[i] = 0.6 + Math.random() * 0.9;
      const p = project(wx[i], wy[i], z[i]);
      prevScreenX[i] = p.x;
      prevScreenY[i] = p.y;
    }

    for (let i = 0; i < starCount; i++) spawnStar(i, true);

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, dprCapFor(width));
      canvasEl.width = Math.round(width * dpr);
      canvasEl.height = Math.round(height * dpr);
      canvasEl.style.width = `${width}px`;
      canvasEl.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      halfW = width * 0.5;
      halfH = height * 0.5;
      centerX = width * 0.5;
      // Slight upward vertical offset for a more composed, cinematic
      // vanishing point rather than dead center.
      centerY = height * 0.46;

      const bg = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(width, height) * 0.75);
      bg.addColorStop(0, "#101c3f");
      bg.addColorStop(0.45, "#070c1e");
      bg.addColorStop(1, "#020306");
      bgGradient = bg;

      const lift = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(width, height) * 0.85);
      lift.addColorStop(0, "#fdfbf3");
      lift.addColorStop(0.5, "#f3ede0");
      lift.addColorStop(1, "#0a1230");
      liftGradient = lift;

      // Re-anchor trails to the new projection immediately so a resize can't
      // draw one frame of stray streaks across the screen.
      for (let i = 0; i < starCount; i++) {
        const p = project(wx[i], wy[i], z[i]);
        prevScreenX[i] = p.x;
        prevScreenY[i] = p.y;
      }
    }

    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    let lastTime = 0;
    let startTime = 0;
    let exitStartTime: number | null = null;
    let qualityLevel = 2; // 2 = full, 1 = reduced, 0 = minimal
    let frameAccum = 0;
    let frameSamples = 0;

    const respawnMarginX = () => halfW * 1.4;
    const respawnMarginY = () => halfH * 1.4;

    function drawReducedMotion(elapsedMs: number) {
      ctx.fillStyle = bgGradient!;
      ctx.fillRect(0, 0, width, height);

      const exiting = phaseRef.current === "exiting";
      const liftT = exiting && exitStartTime !== null ? smoothstep((elapsedMs - exitStartTime) / exitMs) : 0;
      if (liftT > 0) {
        ctx.globalAlpha = liftT;
        ctx.fillStyle = liftGradient!;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }

      for (let i = 0; i < starCount; i++) {
        const p = project(wx[i], wy[i], Z_MAX * 0.6 + (z[i] % (Z_MAX * 0.4)));
        const twinkle = 0.7 + 0.3 * Math.sin(elapsedMs * 0.001 * twinkleSpeed[i] + twinklePhase[i]);
        const style = KIND_STYLE[kind[i] as StarKind];
        const alpha = style.baseAlpha * twinkle * (1 - liftT * 0.4);
        ctx.fillStyle = paletteColor(kind[i] as StarKind, alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, style.baseWidth * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawFrame(timestamp: number) {
      if (!startTime) startTime = timestamp;
      if (phaseRef.current === "exiting" && exitStartTime === null) exitStartTime = timestamp;

      const dt = Math.min(MAX_DT, lastTime ? (timestamp - lastTime) / 1000 : 0);
      lastTime = timestamp;

      // Very simple adaptive quality: if sustained frame time is poor, drop
      // to fewer active stars / skip the head-highlight pass rather than
      // letting the whole loader turn into a slideshow.
      if (dt > 0) {
        frameAccum += dt;
        frameSamples++;
        if (frameSamples >= 30) {
          const avgMs = (frameAccum / frameSamples) * 1000;
          if (avgMs > 22 && qualityLevel > 0) qualityLevel--;
          frameAccum = 0;
          frameSamples = 0;
        }
      }

      const elapsedMs = timestamp - startTime;

      if (reducedMotion) {
        drawReducedMotion(elapsedMs);
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const exiting = phaseRef.current === "exiting";
      const exitElapsed = exiting && exitStartTime !== null ? timestamp - exitStartTime : 0;
      const exitT = exiting ? smoothstep(exitElapsed / exitMs) : 0;

      const cruiseSpeed = speedForElapsed(elapsedMs);
      const speed = exiting ? lerp(cruiseSpeed, PEAK_SPEED * 0.42, exitT) : cruiseSpeed;
      const warpT = speed / PEAK_SPEED; // 0..~1, used purely for styling intensity

      ctx.fillStyle = bgGradient!;
      ctx.fillRect(0, 0, width, height);

      if (exitT > 0) {
        ctx.globalAlpha = exitT;
        ctx.fillStyle = liftGradient!;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }

      // Cheap fake bloom: one radial gradient at the vanishing point, no
      // real postprocessing. Strongest at peak warp and during arrival.
      const glowStrength = Math.max(warpT * 0.16, exitT * 0.32);
      if (glowStrength > 0.01) {
        const glowRadius = Math.max(width, height) * (0.18 + exitT * 0.22);
        const glow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, glowRadius);
        glow.addColorStop(0, `rgba(255,255,255,${glowStrength.toFixed(3)})`);
        glow.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      }

      const activeCount = qualityLevel === 2 ? starCount : qualityLevel === 1 ? Math.round(starCount * 0.7) : Math.round(starCount * 0.45);
      const drawHeadDot = qualityLevel >= 1;
      const marginX = respawnMarginX();
      const marginY = respawnMarginY();

      for (let i = 0; i < activeCount; i++) {
        z[i] -= speed * dt;

        let sx: number;
        let sy: number;
        let respawned = false;

        if (z[i] <= Z_MIN) {
          spawnStar(i, false);
          respawned = true;
          sx = prevScreenX[i];
          sy = prevScreenY[i];
        } else {
          const p = project(wx[i], wy[i], z[i]);
          sx = p.x;
          sy = p.y;
          if (Math.abs(sx - centerX) > marginX || Math.abs(sy - centerY) > marginY) {
            spawnStar(i, false);
            respawned = true;
            sx = prevScreenX[i];
            sy = prevScreenY[i];
          }
        }

        const k = kind[i] as StarKind;
        const style = KIND_STYLE[k];
        const depthT = 1 - (z[i] - Z_MIN) / (Z_MAX - Z_MIN); // 0 far, 1 near
        const nearness = 0.35 + Math.max(0, Math.min(1, depthT)) * 1.5;
        let brightnessBoost = 1;
        if (k === 4) brightnessBoost = 1 + warpT * 0.6; // gold reads a touch brighter under acceleration
        const alpha = Math.min(1, style.baseAlpha * (0.45 + depthT * 0.7) * brightnessBoost) * (1 - exitT * 0.15);

        if (!respawned) {
          const dx = sx - prevScreenX[i];
          const dy = sy - prevScreenY[i];
          const segLen = Math.hypot(dx, dy);
          const halfWidth = style.baseWidth * nearness * (0.7 + warpT * 0.5) * 0.5;

          if (segLen < 1.4) {
            ctx.fillStyle = paletteColor(k, alpha);
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(0.6, halfWidth), 0, Math.PI * 2);
            ctx.fill();
          } else {
            const perpX = (-dy / segLen) * halfWidth;
            const perpY = (dx / segLen) * halfWidth;
            ctx.fillStyle = paletteColor(k, alpha);
            ctx.beginPath();
            ctx.moveTo(prevScreenX[i], prevScreenY[i]);
            ctx.lineTo(sx + perpX, sy + perpY);
            ctx.lineTo(sx - perpX, sy - perpY);
            ctx.closePath();
            ctx.fill();

            if (drawHeadDot) {
              ctx.fillStyle = paletteColor(k, Math.min(1, alpha * 1.3));
              ctx.beginPath();
              ctx.arc(sx, sy, Math.max(0.5, halfWidth * 0.85), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        prevScreenX[i] = sx;
        prevScreenY[i] = sy;
      }

      rafId = requestAnimationFrame(drawFrame);
    }

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [exitMs]);

  return <canvas ref={canvasRef} className={styles.preloaderCanvas} aria-hidden="true" />;
}
