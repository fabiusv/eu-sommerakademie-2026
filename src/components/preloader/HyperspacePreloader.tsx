"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./preloader.module.css";

type Star = {
  angle: number;
  depth: number;
  speed: number;
  layerSpeed: number;
  layer: number;
  color: string;
};

const MIN_VISIBLE_MS = 900;
const EXIT_MS = 720;

// Trimmed from the previous 240/170/90 - the visual density barely changes
// (the "lighter"-composited trails still read as a dense field) but every
// star removed is one less beginPath/stroke state change per frame, which is
// the actual per-frame cost driver, not raw pixel count.
function starCountFor(width: number) {
  if (width < 700) return 70;
  if (width < 1280) return 130;
  return 190;
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function starColor(random: () => number) {
  const roll = random();
  if (roll > 0.965) return { hue: 45, saturation: 92, lightness: 67 };
  if (roll > 0.76) return { hue: 220, saturation: 85, lightness: 62 };
  if (roll > 0.4) return { hue: 216, saturation: 65, lightness: 80 };
  return { hue: 212, saturation: 25, lightness: 95 };
}

function createStars(count: number): Star[] {
  // Client-only and seeded: resize tiers remain visually stable and cannot
  // create hydration differences or a different loader on every refresh.
  const random = seededRandom(0x4450554c + count * 31);
  return Array.from({ length: count }, () => {
    const layer = random() > 0.78 ? 2 : random() > 0.42 ? 1 : 0;
    const { hue, saturation, lightness } = starColor(random);
    return {
      angle: random() * Math.PI * 2,
      depth: Math.pow(random(), 1.9),
      speed: 0.36 + random() * 0.82,
      layer,
      layerSpeed: layer === 2 ? 1.28 : layer === 1 ? 0.84 : 0.5,
      // Formatted once at creation, not every frame - this was 60-120x/sec
      // template-literal + string-concat work for every star, pure GC churn
      // for a value that's otherwise constant.
      color: `hsl(${hue}, ${saturation}%, ${lightness}%)`,
    };
  });
}

/**
 * The recovered Democratic Pulse hyperspace loader, now gated by actual page
 * readiness. It keeps animating at a calm cruising speed while critical assets
 * load, accelerates as readiness approaches, and only exits after `ready` is true.
 */
export default function HyperspacePreloader({
  ready = true,
  onExit,
  onComplete,
}: {
  ready?: boolean;
  onExit?: () => void;
  onComplete?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readyRef = useRef(ready);
  const startedAtRef = useRef(0);
  const handoffRef = useRef(false);
  const onExitRef = useRef(onExit);
  const onCompleteRef = useRef(onComplete);
  const [revealing, setRevealing] = useState(false);
  const [mounted, setMounted] = useState(true);

  useEffect(() => {
    readyRef.current = ready;
    onExitRef.current = onExit;
    onCompleteRef.current = onComplete;
  }, [ready, onExit, onComplete]);

  useEffect(() => {
    startedAtRef.current = performance.now();
  }, []);

  // Readiness is the gate; the short minimum simply prevents a cached revisit
  // from producing a distracting one-frame flash of the recovered loader.
  useEffect(() => {
    if (!ready || !mounted) return;
    const elapsed = performance.now() - startedAtRef.current;
    const timer = window.setTimeout(() => setRevealing(true), Math.max(0, MIN_VISIBLE_MS - elapsed));
    return () => window.clearTimeout(timer);
  }, [ready, mounted]);

  useEffect(() => {
    if (!revealing || handoffRef.current) return;
    handoffRef.current = true;
    onExitRef.current?.();
    const timer = window.setTimeout(() => {
      setMounted(false);
      onCompleteRef.current?.();
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [revealing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let resizeTimer = 0;
    let width = 0;
    let height = 0;
    let stars: Star[] = [];
    let coreGradient: CanvasGradient | null = null;
    let coreBoxRadius = 0;
    let displayedProgress = 0.08;

    const buildGradients = () => {
      const cx = width / 2;
      const cy = height / 2;
      const coreRadius = Math.min(width, height) * 0.22;
      const core = context.createRadialGradient(cx, cy, 0, cx, cy, coreRadius);
      core.addColorStop(0, "rgba(248,250,255,1)");
      core.addColorStop(0.16, "rgba(113,137,238,.42)");
      core.addColorStop(1, "rgba(36,87,255,0)");
      coreGradient = core;
      coreBoxRadius = coreRadius;
    };

    const applyCanvasSize = () => {
      // Capped lower than the usual 2x - this is a coarse, glowing star
      // field, not crisp UI, so the sub-pixel sharpness a full 2x backing
      // store buys is imperceptible here while its fill/stroke cost is not.
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      buildGradients();
    };

    const ensureStarCount = () => {
      const target = starCountFor(width);
      if (stars.length !== target) stars = createStars(target);
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        applyCanvasSize();
        ensureStarCount();
      }, 120);
    };

    const render = (now: number) => {
      const elapsed = now - startedAtRef.current;
      const waitingTarget = Math.min(0.86, 0.12 + elapsed / 2600);
      const progressTarget = readyRef.current ? 1 : waitingTarget;
      displayedProgress += (progressTarget - displayedProgress) * (readyRef.current ? 0.1 : 0.025);

      const acceleration = 0.08 + Math.pow(displayedProgress, 3.2) * 1.75;
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.hypot(width, height) * 0.67;

      // The static aura + base color now live in CSS on the wrapping element
      // (see preloader.module.css) - a plain clear (not a fillRect+gradient
      // redraw) is enough to reveal it every frame, since the canvas itself
      // stays transparent everywhere it isn't actively drawing a star trail.
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = 1;
      context.clearRect(0, 0, width, height);

      if (!reducedMotion) {
        context.globalCompositeOperation = "lighter";
        for (const star of stars) {
          const depth = (star.depth + elapsed * 0.0001 * star.speed * star.layerSpeed * acceleration) % 1;
          const previousDepth = Math.max(0, depth - (0.003 + acceleration * (0.009 + star.layer * 0.007)) * star.speed);
          const d2 = depth * depth;
          const pd2 = previousDepth * previousDepth;
          const x1 = cx + Math.cos(star.angle) * pd2 * radius;
          const y1 = cy + Math.sin(star.angle) * pd2 * radius;
          const x2 = cx + Math.cos(star.angle) * d2 * radius;
          const y2 = cy + Math.sin(star.angle) * d2 * radius;
          const length = Math.hypot(x2 - x1, y2 - y1);
          context.globalAlpha = Math.min(0.72, 0.13 + depth * 0.62);
          context.strokeStyle = star.color;
          context.lineWidth = Math.max(0.45, Math.min(2.6, 0.42 + length * 0.075 + star.layer * 0.18));
          context.beginPath();
          context.moveTo(x1, y1);
          context.lineTo(x2, y2);
          context.stroke();
        }
      }

      context.globalCompositeOperation = "source-over";
      context.globalAlpha = Math.max(0, displayedProgress - 0.44) * 0.56;
      if (coreGradient && context.globalAlpha > 0) {
        // Filled to a box just around the gradient's own radius, not the
        // full canvas - the gradient is fully transparent past coreBoxRadius
        // anyway, so a full-canvas fillRect here was pure wasted fill-rate.
        context.fillStyle = coreGradient;
        context.fillRect(
          cx - coreBoxRadius,
          cy - coreBoxRadius,
          coreBoxRadius * 2,
          coreBoxRadius * 2
        );
      }
      context.globalAlpha = 1;
      rafId = requestAnimationFrame(render);
    };

    applyCanvasSize();
    ensureStarCount();
    window.addEventListener("resize", onResize, { passive: true });
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div
      className={`${styles.preloader} ${revealing ? styles.preloaderRevealing : ""}`}
      role="status"
      aria-label="Loading"
    >
      <canvas ref={canvasRef} className={styles.preloaderCanvas} />
      <div className={styles.preloaderVignette} />
    </div>
  );
}
