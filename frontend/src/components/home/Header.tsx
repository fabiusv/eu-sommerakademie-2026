"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Container from "./Container";
import PulseMark from "./PulseMark";
import FullScreenMenu from "./FullScreenMenu";
import SearchField from "./SearchField";
import { useNavVisibility } from "./NavVisibility";

export default function Header() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { showTopNav, setMenuOpen } = useNavVisibility();
  const burgerRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  useEffect(() => {
    setMenuOpen(open);
  }, [open, setMenuOpen]);

  const submitSearch = (value: string) => {
    const trimmed = value.trim();
    router.push(trimmed ? `/events?q=${encodeURIComponent(trimmed)}` : "/events");
  };

  return (
    <header
      // z-40 normally, matching the bottom floating dock's layer. While the full-screen
      // menu is open it jumps to z-[80] — above the menu's own z-[70] — so this bar's
      // wordmark + morphed close icon read as the menu's own top area instead of being
      // covered by it.
      className={`nav-visibility sticky top-0 z-40 bg-page transition-all duration-[220ms] ease-out ${
        open ? "z-[80]" : ""
      } ${showTopNav ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-2 opacity-0"}`}
    >
      <Container className="flex h-[64px] items-center justify-between lg:h-[clamp(80px,calc(1.07vw_+_64.6px),92px)]">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <PulseMark className="size-2.5 text-eu-blue" />
          <span className="text-[15px] font-semibold tracking-tight text-ink lg:text-[clamp(16px,calc(0.27vw_+_12.1px),19px)]">
            Democratic Pulse
          </span>
        </Link>

        <nav className="hidden flex-1 items-center justify-center px-6 lg:flex lg:px-10">
          <div className="w-full max-w-[260px] xl:max-w-[440px] 2xl:max-w-[clamp(480px,calc(11.72vw_-_300px),600px)]">
            <SearchField
              value={query}
              onChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Search across Europe"
              containerClassName="gap-2.5 rounded-full px-4 py-3 xl:hidden"
              inputClassName="text-[14px]"
            />
            <SearchField
              value={query}
              onChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Search events, communities, and opportunities"
              containerClassName="hidden gap-2.5 rounded-full px-4 py-3 xl:flex"
              inputClassName="text-[14px] xl:text-[clamp(14px,calc(0.18vw_+_11.4px),16px)]"
            />
          </div>
        </nav>

        <div className="hidden items-center gap-6 lg:flex 2xl:gap-8">
          <Link
            href="/sign-in"
            className="text-[14px] font-medium text-ink-secondary transition-colors hover:text-eu-blue lg:text-[clamp(14px,calc(0.09vw_+_12.7px),15px)]"
          >
            Sign in
          </Link>
          <button
            type="button"
            className="flex items-center gap-1 text-[13px] font-medium text-ink-secondary transition-colors hover:text-eu-blue lg:text-[clamp(13px,calc(0.09vw_+_11.7px),14px)]"
          >
            EN
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden>
              <path d="M1 2.5 4 5.5 7 2.5" stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>
        </div>

        <button
          ref={burgerRef}
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-full-menu"
          onClick={() => setOpen((value) => !value)}
          className="relative flex size-11 shrink-0 items-center justify-center text-ink lg:hidden"
        >
          <span aria-hidden className="relative flex size-4 items-center justify-center">
            <span
              className={`absolute h-[1.5px] w-full rounded-full bg-current transition-all duration-300 ease-out ${
                open ? "translate-y-0 rotate-45" : "-translate-y-[5px] rotate-0"
              }`}
            />
            <span
              className={`absolute h-[1.5px] w-full rounded-full bg-current transition-opacity duration-200 ease-out ${
                open ? "opacity-0" : "opacity-100"
              }`}
            />
            <span
              className={`absolute h-[1.5px] w-full rounded-full bg-current transition-all duration-300 ease-out ${
                open ? "translate-y-0 -rotate-45" : "translate-y-[5px] rotate-0"
              }`}
            />
          </span>
        </button>
      </Container>

      <FullScreenMenu open={open} onClose={() => setOpen(false)} triggerRef={burgerRef} />
    </header>
  );
}
