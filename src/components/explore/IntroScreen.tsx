"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import FullScreenMenu from "@/components/home/FullScreenMenu";
import PulseMark from "@/components/home/PulseMark";
import { useTextReveal } from "@/components/ui/textReveal";
import MaskedTextReveal, { KinSupportingReveal } from "@/components/ui/MaskedTextReveal";
import { ArrowCornerIcon, HamburgerIcon } from "./icons";

// The gateway stays intentionally spare: brand, editorial hero copy, the one
// primary action, and the already-loaded Earth emerging from below. Product
// navigation only joins the scene after entry - except the burger, which
// exposes the same real destinations (World/Events) as the post-Start
// screen's menu, since visitors shouldn't have to start the experience just
// to find their way around the site.
export default function IntroScreen({
  onStart,
  entered,
  canStart,
  onHeroBottomChange,
}: {
  onStart: () => void;
  entered: boolean;
  canStart: boolean;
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

          <h1 className="explore-intro-title font-display text-[clamp(2.65rem,6.1vw,8rem)] font-[450] leading-[0.9] tracking-[-0.045em] text-[var(--explore-ink)]">
            <MaskedTextReveal
              entered={entered}
              delayMs={120}
              ariaLabel="Shaping Europe"
              segments={[{ text: "Shaping " }, { text: "Europe", className: "text-[var(--explore-accent)]" }]}
            />
            <MaskedTextReveal entered={entered} delayMs={960} ariaLabel="Together" segments={[{ text: "Together" }]} />
          </h1>

          <IntroDescription entered={entered} />
          <IntroActions entered={entered} onStart={onStart} canStart={canStart} />
        </div>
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

function IntroActions({ entered, onStart, canStart }: { entered: boolean; onStart: () => void; canStart: boolean }) {
  const reveal = useTextReveal(entered, 920);
  return (
    <div className={`explore-intro-actions mt-8 flex items-center gap-3 ${reveal.className}`} style={reveal.style}>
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
  );
}
