"use client";

import Link from "next/link";
import PulseMark from "@/components/home/PulseMark";
import type { ExperienceMode } from "./swipeMath";

// Primary experience navigation. The compact editorial index and signal dot make the
// current surface unambiguous without turning this into a conventional full-width tab
// bar. It remains the same two buttons and preserves the shell's switching behavior.
export default function ExperienceChrome({
  mode,
  onSwitch,
  worldRef,
  feedRef,
}: {
  mode: ExperienceMode;
  onSwitch: (mode: ExperienceMode) => void;
  worldRef: React.RefObject<HTMLButtonElement | null>;
  feedRef: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="experience-chrome pointer-events-none">
      <Link href="/" className="experience-brand pointer-events-auto">
        <PulseMark className="experience-brand__mark" />
        <span className="experience-brand__name">
          Democratic Pulse
        </span>
      </Link>

      <nav className="experience-mode-switch pointer-events-auto" aria-label="Experience view">
        <button
          ref={worldRef}
          type="button"
          onClick={() => onSwitch("world")}
          aria-current={mode === "world"}
          className="experience-mode-switch__button"
        >
          <span className="experience-mode-switch__signal" aria-hidden />
          <span>World</span>
          <span className="experience-mode-switch__index" aria-hidden>01</span>
        </button>
        <button
          ref={feedRef}
          type="button"
          onClick={() => onSwitch("feed")}
          aria-current={mode === "feed"}
          className="experience-mode-switch__button"
        >
          <span className="experience-mode-switch__signal" aria-hidden />
          <span>Feed</span>
          <span className="experience-mode-switch__index" aria-hidden>02</span>
        </button>
      </nav>
    </div>
  );
}
