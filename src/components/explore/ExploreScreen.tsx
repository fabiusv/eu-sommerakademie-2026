"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { GeoMarker } from "@/lib/world/types";
import FullScreenMenu from "@/components/home/FullScreenMenu";
import PulseMark from "@/components/home/PulseMark";
import ExploreTopNav, { type ExploreTab } from "./ExploreTopNav";
import ExploreContentTray from "./ExploreContentTray";
import { ArrowDownIcon, HamburgerIcon } from "./icons";

export default function ExploreScreen({
  items,
  counts,
  activeTab,
  onTabChange,
  selectedId,
  onSelectItem,
  phase,
}: {
  items: GeoMarker[];
  counts: Record<ExploreTab, number>;
  activeTab: ExploreTab;
  onTabChange: (tab: ExploreTab) => void;
  selectedId: string | null;
  onSelectItem: (marker: GeoMarker) => void;
  phase: "intro" | "transitioning" | "explore";
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(true);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleTabChange = (tab: ExploreTab) => {
    onTabChange(tab);
    setTrayOpen(true);
  };

  return (
    <div
      className={`explore-screen pointer-events-none absolute inset-0 z-10 transition-opacity duration-[520ms] ease-out ${
        phase === "intro" ? "opacity-0" : "opacity-100"
      }`}
      data-phase={phase}
      aria-hidden={phase === "intro"}
      inert={phase !== "explore"}
    >
      <Link
        href="/"
        aria-label="Democratic Pulse home"
        className="pointer-events-auto absolute left-5 top-[max(1.25rem,env(safe-area-inset-top))] z-30 flex items-center gap-2.5 text-[var(--explore-ink)] sm:left-10 sm:top-9"
      >
        <PulseMark className="size-4 text-[var(--explore-accent)]" />
        <span className="hidden text-[13px] font-semibold tracking-[-0.02em] sm:inline">Democratic Pulse</span>
      </Link>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen((value) => !value)}
        aria-label={menuOpen ? "Close menu" : "Open menu"}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        className="explore-menu-button pointer-events-auto absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-30 text-[var(--explore-ink)] sm:right-10 sm:top-8"
      >
        <HamburgerIcon open={menuOpen} />
      </button>

      <div className="explore-bottom-hub pointer-events-none absolute inset-x-0 bottom-0 z-10">
        <div className="explore-bottom-hub-inner">
          <ExploreContentTray
            activeTab={activeTab}
            items={items}
            selectedId={selectedId}
            open={trayOpen}
            onSelect={onSelectItem}
          />

          <div className="explore-bottom-dock pointer-events-auto">
            <div className="explore-bottom-dock-status" aria-hidden>
              <span />
              Live map
            </div>
            <ExploreTopNav active={activeTab} onChange={handleTabChange} counts={counts} />
            <button
              type="button"
              className="explore-tray-toggle"
              onClick={() => setTrayOpen((value) => !value)}
              aria-expanded={trayOpen}
              aria-controls="explore-section-content"
              aria-label={trayOpen ? "Hide section content" : "Show section content"}
            >
              <ArrowDownIcon className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      <FullScreenMenu open={menuOpen} onClose={() => setMenuOpen(false)} triggerRef={triggerRef} overlayChrome />
    </div>
  );
}
