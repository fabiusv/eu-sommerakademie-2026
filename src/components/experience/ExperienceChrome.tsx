"use client";

import Link from "next/link";
import PulseMark from "@/components/home/PulseMark";
import type { ExperienceMode } from "./swipeMath";

// The former static "WORLD — FEED" label, now a real (restrained) mode switch — Phase
// 3 brief §7. Deliberately still just two small text buttons, not a tab bar: the
// active one is bright, the inactive one dim, a thin rule between them instead of any
// pill/background treatment.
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
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-start justify-between p-6 sm:p-8 lg:p-10">
      <Link href="/" className="pointer-events-auto flex items-center gap-2.5">
        <PulseMark className="size-3 text-white" />
        <span className="text-[16px] font-semibold tracking-tight text-white lg:text-[18px]">
          Democratic Pulse
        </span>
      </Link>

      <div className="pointer-events-auto flex items-center gap-2.5 text-[12px] font-medium tracking-[0.2em] lg:text-[13px]">
        <button
          ref={worldRef}
          type="button"
          onClick={() => onSwitch("world")}
          aria-current={mode === "world"}
          className={`rounded-sm outline-offset-4 transition-colors ${
            mode === "world" ? "text-white" : "text-white/35 hover:text-white/60"
          }`}
        >
          WORLD
        </button>
        <span className="h-px w-5 bg-white/25" aria-hidden />
        <button
          ref={feedRef}
          type="button"
          onClick={() => onSwitch("feed")}
          aria-current={mode === "feed"}
          className={`rounded-sm outline-offset-4 transition-colors ${
            mode === "feed" ? "text-white" : "text-white/35 hover:text-white/60"
          }`}
        >
          FEED
        </button>
      </div>
    </div>
  );
}
