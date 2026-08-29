"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";

// The site's one masked-reveal motion language, generalized from what was
// previously two local, un-exported helpers duplicated inline in
// IntroScreen.tsx (`stage`/`lineReveal`). Kept as the same Tailwind
// class-string + inline transitionDelay idiom the rest of the codebase
// already uses (not a heavier animation-component abstraction) - transform +
// opacity only, so reveals stay compositor-only and never trigger layout.
//
// Duration is intentionally NOT a caller-supplied parameter: Tailwind v4's
// JIT scans source for literal class-name strings, and a runtime-templated
// `duration-[${n}ms]` class would not reliably generate the utility. Each
// mode below bakes in one fixed, already-proven duration instead.
const EASE_CLASS = "ease-[cubic-bezier(0.16,1,0.3,1)]";

type Reveal = { className: string; style: CSSProperties };

function delayStyle(entered: boolean, delayMs: number): CSSProperties {
  return { transitionDelay: entered ? `${delayMs}ms` : "0ms" };
}

/** Secondary copy / metadata: fade + short upward nudge. Matches IntroScreen's former `stage`. */
export function revealFade(entered: boolean, delayMs: number, reducedMotion: boolean): Reveal {
  if (reducedMotion) return { className: entered ? "opacity-100" : "opacity-0", style: {} };
  return {
    className: `transition-all duration-[720ms] ${EASE_CLASS} ${entered ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`,
    style: delayStyle(entered, delayMs),
  };
}

/**
 * Major headline content: full masked upward line-wipe. Requires an
 * `overflow-hidden` wrapper around the returned className/style - use
 * `<TextRevealLine>` rather than this directly unless you already have that
 * wrapper markup in place.
 */
export function revealLine(entered: boolean, delayMs: number, reducedMotion: boolean): Reveal {
  if (reducedMotion) return { className: "block translate-y-0 opacity-100", style: {} };
  return {
    className: `block transition-[transform,opacity] duration-[920ms] ${EASE_CLASS} ${entered ? "translate-y-0 opacity-100" : "translate-y-[110%] opacity-0"}`,
    style: delayStyle(entered, delayMs),
  };
}

/** Nav/button labels: brief opacity-only fade, no vertical travel. Deliberately the cheapest/subtlest tier. */
export function revealMinimal(entered: boolean, delayMs: number, reducedMotion: boolean): Reveal {
  if (reducedMotion) return { className: "opacity-100", style: {} };
  return {
    className: `transition-opacity duration-[360ms] ease-out ${entered ? "opacity-100" : "opacity-0"}`,
    style: delayStyle(entered, delayMs),
  };
}

export type RevealMode = "fade" | "minimal";

/** Convenience hook for the two non-line modes - reads prefers-reduced-motion itself. */
export function useTextReveal(entered: boolean, delayMs = 0, mode: RevealMode = "fade"): Reveal {
  const reducedMotion = useReducedMotion();
  return mode === "minimal" ? revealMinimal(entered, delayMs, reducedMotion) : revealFade(entered, delayMs, reducedMotion);
}

/**
 * For content that reveals on its own mount rather than a parent-controlled
 * "entered" flag (e.g. a detail panel that opens fresh each time, or any
 * element re-keyed to force a remount on identity change) - flips true one
 * frame after mount so the initial (hidden) state actually paints first and
 * the transition has something to animate from.
 */
export function useMountReveal(): boolean {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return entered;
}

/**
 * For always-mounted surfaces (Feed/News/Institutions never unmount) whose
 * reveal should play once on first activation and then stay static on
 * repeat visits, rather than replaying every swipe back.
 */
export function useOneShotReveal(active: boolean): boolean {
  const [hasRevealed, setHasRevealed] = useState(false);
  useEffect(() => {
    if (!active || hasRevealed) return;
    // Intentional one-time latch, not a derived-state sync loop: once a
    // surface has revealed, it never un-reveals, so this effect only ever
    // fires its setState once per component lifetime.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasRevealed(true);
  }, [active, hasRevealed]);
  return hasRevealed;
}
