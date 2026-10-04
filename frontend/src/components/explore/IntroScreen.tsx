"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import FullScreenMenu from "@/components/home/FullScreenMenu";
import PulseMark from "@/components/home/PulseMark";
import { useTextReveal } from "@/components/ui/textReveal";
import MaskedTextReveal, { KinSupportingReveal } from "@/components/ui/MaskedTextReveal";
import { HamburgerIcon } from "./icons";

// The gateway stays intentionally spare: brand, editorial hero copy, the
// already-loaded Earth emerging from below, and a quiet downward gesture
// hint - no CTA button. Entry is a continuous scroll/swipe/keyboard gesture
// (see ExploreExperience's intro-gesture handling), not a click; the hero
// and the hint both exit along that same gesture via --intro-progress (see
// globals.css). The burger still exposes the same real destinations
// (World/Events) as the post-entry menu, since visitors shouldn't have to
// enter the experience just to find their way around the site.
export default function IntroScreen({
  onExplore,
  entered,
  exploreReady,
  onHeroBottomChange,
}: {
  onExplore: () => void;
  entered: boolean;
  exploreReady: boolean;
  onHeroBottomChange?: (bottomPx: number) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const brandReveal = useTextReveal(entered, 0);

  // The globe's intro camera framing is solved from this block's actual
  // rendered bottom edge (see introOffsetYFraction in composition.ts) rather
  // than a second, independently-tuned CSS constant, so the Earth stays
  // anchored to the CTA across every viewport height instead of the two
  // drifting apart on tall/short screens.
  useEffect(() => {
    const element = heroRef.current;
    if (!element || !onHeroBottomChange) return;
    const report = () => onHeroBottomChange(element.getBoundingClientRect().bottom);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    window.addEventListener("resize", report);
    window.addEventListener("orientationchange", report);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", report);
      window.removeEventListener("orientationchange", report);
    };
  }, [onHeroBottomChange]);

  return (
    <div className="explore-intro relative flex h-full w-full flex-col">
      <div className="explore-intro-header absolute inset-x-0 top-0 z-20 flex items-center justify-between px-8 pt-8 sm:px-10 sm:pt-9">
        <Link
          href="/"
          aria-label="Democratic Pulse home"
          className={`group flex items-center gap-2.5 text-[var(--explore-ink)] ${brandReveal.className}`}
          style={brandReveal.style}
        >
          <PulseMark className="size-4 text-[var(--explore-accent)] transition-transform duration-300 group-hover:scale-110" />
          <span className="text-[13px] font-semibold tracking-[-0.02em] sm:text-[14px]">Democratic Pulse</span>
        </Link>

        <IntroBurgerButton
          menuOpen={menuOpen}
          onToggle={() => setMenuOpen((value) => !value)}
          triggerRef={triggerRef}
          entered={entered}
        />
      </div>

      <div className="explore-intro-content relative z-10 flex flex-1 flex-col items-center px-6 pt-[17vh] text-center sm:pt-[19vh]">
        <div ref={heroRef} className="flex flex-col items-center">
          <IntroEyebrow entered={entered} />

          {/* Each MaskedTextReveal already contributes its own sr-only text (via its
              `ariaLabel`), which is correct in isolation but concatenates with no space
              across these two adjacent siblings ("Shaping EuropeTogether") since the
              visual line break between them is CSS-only, not a text character. The
              h1's own aria-label takes over the computed name entirely (standard
              pattern for stitching decorative animated fragments into one coherent
              name), and aria-hidden on both children removes their now-redundant
              individual sr-only text from the tree instead of letting it double up. */}
          <h1
            className="explore-intro-title font-display text-[clamp(2.65rem,6.1vw,8rem)] font-[450] leading-[0.9] tracking-[-0.045em] text-[var(--explore-ink)]"
            aria-label="Shaping Europe Together"
          >
            <span aria-hidden="true">
              <MaskedTextReveal
                entered={entered}
                delayMs={120}
                segments={[{ text: "Shaping " }, { text: "Europe", className: "text-[var(--explore-accent)]" }]}
              />
              <MaskedTextReveal entered={entered} delayMs={960} segments={[{ text: "Together" }]} />
            </span>
          </h1>

          <IntroDescription entered={entered} />
        </div>

        <IntroSwipeIndicator entered={entered} ready={exploreReady} onExplore={onExplore} />
      </div>

      <FullScreenMenu open={menuOpen} onClose={() => setMenuOpen(false)} triggerRef={triggerRef} overlayChrome />
    </div>
  );
}

function IntroBurgerButton({
  menuOpen,
  onToggle,
  triggerRef,
  entered,
}: {
  menuOpen: boolean;
  onToggle: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  entered: boolean;
}) {
  const reveal = useTextReveal(entered, 0);
  return (
    <button
      ref={triggerRef}
      type="button"
      onClick={onToggle}
      aria-label={menuOpen ? "Close menu" : "Open menu"}
      aria-haspopup="dialog"
      aria-expanded={menuOpen}
      className={`explore-menu-button pointer-events-auto text-[var(--explore-ink)] ${reveal.className}`}
      style={reveal.style}
    >
      <HamburgerIcon open={menuOpen} />
    </button>
  );
}

function IntroEyebrow({ entered }: { entered: boolean }) {
  return (
    <p
      className="explore-intro-eyebrow mb-5 flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.19em] text-[var(--explore-ink-muted)]"
    >
      <span className="size-1 rounded-full bg-[var(--explore-signal)] shadow-[0_0_0_3px_rgba(255,204,0,0.13)]" />
      <KinSupportingReveal entered={entered} delayMs={70}>Europe in motion · 2026</KinSupportingReveal>
    </p>
  );
}

function IntroDescription({ entered }: { entered: boolean }) {
  return (
    <p className="explore-intro-summary mt-7 max-w-[590px] text-[14px] font-light leading-[1.65] text-[var(--explore-ink-secondary)] sm:text-[15px]">
      <KinSupportingReveal entered={entered} delayMs={760}>
        Discover events, communities, and opportunities driving change across Europe — one city, one initiative
        at a time.
      </KinSupportingReveal>
    </p>
  );
}

// The one gesture hint on the Intro: "continue downward," not "click here."
// A real <button> (not a styled span) so it's a genuine, minimal, keyboard-
// and screen-reader-reachable activation target alongside the scroll/swipe/
// ArrowDown/PageDown/Space paths - never the primary way in, just the
// accessible fallback for whoever isn't scrolling. Its own opacity fades out
// fast (see .explore-intro-indicator in globals.css) the instant the user
// starts the real gesture, well before the hero itself has finished exiting.
function IntroSwipeIndicator({
  entered,
  ready,
  onExplore,
}: {
  entered: boolean;
  ready: boolean;
  onExplore: () => void;
}) {
  const reveal = useTextReveal(entered, 1040);
  return (
    <button
      type="button"
      onClick={onExplore}
      data-ready={ready}
      aria-label="Scroll or press to enter the World experience"
      className={`explore-intro-indicator mt-auto pb-[max(2rem,env(safe-area-inset-bottom))] text-[var(--explore-ink-muted)] ${reveal.className}`}
      style={reveal.style}
    >
      {/* Entrance (outer) and gesture-progress (inner) fades are kept on
          separate elements and compose multiplicatively - the outer button's
          opacity/transform come from useTextReveal's fixed page-load timing,
          while the inner span reacts to --intro-progress immediately once
          the user starts scrolling, without inheriting the outer's 1s+
          entrance transition-delay. */}
      <span className="explore-intro-indicator__inner flex flex-col items-center gap-2.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.19em]">Explore</span>
        <span className="explore-intro-indicator__glyph" aria-hidden="true">
          <span className="explore-intro-indicator__dot" />
        </span>
      </span>
    </button>
  );
}
