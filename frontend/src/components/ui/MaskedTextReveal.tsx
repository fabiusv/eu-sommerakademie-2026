"use client";

import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";

export type MaskedTextRevealSegment = {
  text: string;
  className?: string;
};

const KIN_OUT_EXPO = "cubic-bezier(0.19, 1, 0.22, 1)";

export function KinSupportingReveal({
  entered,
  delayMs = 0,
  children,
  className = "",
}: {
  entered: boolean;
  delayMs?: number;
  children: ReactNode;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const style: CSSProperties = reducedMotion
    ? { opacity: 1, transform: "translate3d(0, 0, 0)" }
    : {
        opacity: entered ? 1 : 0,
        transform: entered ? "translate3d(0, 0, 0)" : "translate3d(0, 110%, 0)",
        transitionDelay: `${entered ? delayMs : 0}ms`,
        transitionDuration: "1200ms",
        transitionTimingFunction: KIN_OUT_EXPO,
      };

  return (
    <span className={`kin-supporting-reveal ${className}`.trim()}>
      <span className="kin-supporting-reveal__content" style={style}>{children}</span>
    </span>
  );
}

/**
 * Kin-style entrance: every character is clipped by the line mask, begins
 * 150% below its resting position, and rises into place on a 60ms stagger.
 * The inner spans are aria-hidden while the mask carries one complete label.
 */
export default function MaskedTextReveal({
  segments,
  entered,
  delayMs = 0,
  staggerMs = 60,
  durationMs = 1200,
  className = "",
  ariaLabel,
}: {
  segments: MaskedTextRevealSegment[];
  entered: boolean;
  delayMs?: number;
  staggerMs?: number;
  durationMs?: number;
  className?: string;
  ariaLabel?: string;
}) {
  const reducedMotion = useReducedMotion();
  const generatedLabel = useMemo(() => segments.map((segment) => segment.text).join(""), [segments]);
  const label = ariaLabel ?? generatedLabel;
  let characterIndex = 0;

  return (
    <span className={`masked-text-reveal ${className}`.trim()}>
      <span className="sr-only">{label}</span>
      <span className="masked-text-reveal__visual" aria-hidden="true">
        {segments.map((segment) => Array.from(segment.text).map((character) => {
          const index = characterIndex++;
          const style: CSSProperties = reducedMotion
            ? { transform: "translate3d(0, 0, 0)" }
            : {
                transform: entered ? "translate3d(0, 0, 0)" : "translate3d(0, 150%, 0)",
                transitionDelay: `${entered ? delayMs + index * staggerMs : 0}ms`,
                transitionDuration: `${durationMs}ms`,
                transitionTimingFunction: KIN_OUT_EXPO,
              };
          return (
            <span key={`${index}-${character}`} className={`masked-text-reveal__character ${segment.className ?? ""}`.trim()} style={style}>
              {character}
            </span>
          );
        }))}
      </span>
    </span>
  );
}
