"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import FullScreenMenu from "@/components/home/FullScreenMenu";
import PulseMark from "@/components/home/PulseMark";
import { ArrowCornerIcon, HamburgerIcon } from "./icons";

// Matches the Populous /explore intro screen's composition: a small floating
// glyph mark top-left, a minimal 3-line hamburger top-right (no button
// container around either — they float directly over the scene), a large
// two-line headline roughly a fifth of the way down, and the language/start
// button pair well above where the globe rises in from the bottom edge.
export default function IntroScreen({
  onStart,
  entered,
  canStart,
}: {
  onStart: () => void;
  entered: boolean;
  canStart: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Same expo-out curve as the rest of Explore's premium motion (see
  // --explore-ease-out in globals.css, used by the rail panel / marker
  // chrome) rather than a generic ease-out, so this intro reveal feels like
  // part of the same motion system instead of a separate, slightly cheaper
  // one.
  const stage = (_delayMs: number) =>
    `transition-all duration-[720ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${entered ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`;
  const stageStyle = (delayMs: number): React.CSSProperties => ({ transitionDelay: entered ? `${delayMs}ms` : "0ms" });

  // The headline gets its own editorial line-reveal (la-kin-foundation.
  // webflow.io/community's motion language: each line masked behind an
  // overflow-hidden band and wiped up into place, not just faded) rather than
  // the simple fade+nudge every other element uses - it's the single most
  // prominent element on the page, so it earns a more staged, cinematic
  // treatment than the supporting copy around it.
  const lineReveal = (_delayMs: number) =>
    `block transition-[transform,opacity] duration-[920ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
      entered ? "translate-y-0 opacity-100" : "translate-y-[110%] opacity-0"
    }`;
  const lineRevealStyle = (delayMs: number): React.CSSProperties => ({
    transitionDelay: entered ? `${delayMs}ms` : "0ms",
  });

  return (
    <div className="explore-intro relative flex h-full w-full flex-col">
      <div className="explore-intro-header absolute inset-x-0 top-0 z-20 flex items-start justify-between px-8 pt-8 sm:px-10 sm:pt-9">
        <Link
          href="/"
          aria-label="Democratic Pulse home"
          className={`group flex items-center gap-2.5 text-[var(--explore-ink)] ${stage(0)}`}
          style={stageStyle(0)}
        >
          <PulseMark className="size-4 text-[var(--explore-accent)] transition-transform duration-300 group-hover:scale-110" />
          <span className="text-[13px] font-semibold tracking-[-0.02em] sm:text-[14px]">Democratic Pulse</span>
        </Link>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          className={`explore-menu-button text-[var(--explore-ink)] ${stage(0)}`}
          style={stageStyle(0)}
        >
          <HamburgerIcon open={menuOpen} />
        </button>
      </div>

      <div className="explore-intro-content relative z-10 flex flex-1 flex-col items-center px-6 pt-[17vh] text-center sm:pt-[19vh]">
        <p
          className={`explore-intro-eyebrow mb-5 flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.19em] text-[var(--explore-ink-muted)] ${stage(70)}`}
          style={stageStyle(70)}
        >
          <span className="size-1 rounded-full bg-[var(--explore-signal)] shadow-[0_0_0_3px_rgba(255,204,0,0.13)]" />
          Europe in motion · 2026
        </p>
        <h1 className="explore-intro-title font-display text-[clamp(2.65rem,6.1vw,8rem)] font-[450] leading-[0.9] tracking-[-0.045em] text-[var(--explore-ink)]">
          <span className="block overflow-hidden">
            <span className={lineReveal(120)} style={lineRevealStyle(120)}>
              Shaping <span className="text-[var(--explore-accent)]">Europe</span>
            </span>
          </span>
          <span className="block overflow-hidden">
            <span className={lineReveal(205)} style={lineRevealStyle(205)}>
              Together
            </span>
          </span>
        </h1>

        <p
          className={`explore-intro-summary mt-7 max-w-[590px] text-[14px] font-light leading-[1.65] text-[var(--explore-ink-secondary)] sm:text-[15px] ${stage(280)}`}
          style={stageStyle(280)}
        >
          Discover events, communities, and opportunities driving change across Europe — one city, one initiative
          at a time.
        </p>

        <div className={`explore-intro-actions mt-8 flex items-center gap-3 ${stage(410)}`} style={stageStyle(410)}>
          <button
            type="button"
            onClick={onStart}
            disabled={!canStart}
            className="group inline-flex h-11 items-center gap-2.5 rounded-[var(--explore-radius-sm)] border border-[var(--explore-accent)] bg-[var(--explore-accent)] px-5 text-[13px] font-medium text-white shadow-[0_8px_24px_rgba(0,51,153,0.16)] transition-[background-color,box-shadow,transform] duration-200 ease-out hover:bg-[var(--explore-accent-bright)] hover:shadow-[0_10px_28px_rgba(0,51,153,0.22)] active:scale-[0.985] disabled:cursor-wait disabled:opacity-70"
          >
            <ArrowCornerIcon className="size-3.5 transition-transform duration-200 ease-out group-hover:translate-x-[2px] group-hover:-translate-y-[2px]" />
            Start experience
          </button>
        </div>
      </div>

      <FullScreenMenu open={menuOpen} onClose={() => setMenuOpen(false)} triggerRef={triggerRef} overlayChrome />
    </div>
  );
}
