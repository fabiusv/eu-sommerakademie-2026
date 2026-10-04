"use client";

import type { ReactNode } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { revealLine } from "./textReveal";

/**
 * Masked upward line reveal for major headline content (hero lines, page
 * titles). Owns the `overflow-hidden` mask wrapper the effect needs, since
 * that markup would otherwise be duplicated at every headline call site.
 */
export default function TextRevealLine({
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
  const { className: revealClassName, style } = revealLine(entered, delayMs, reducedMotion);
  return (
    <span className="block overflow-hidden">
      <span className={`${revealClassName} ${className}`.trim()} style={style}>
        {children}
      </span>
    </span>
  );
}
