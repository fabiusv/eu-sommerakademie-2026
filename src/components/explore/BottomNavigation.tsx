import { memo, type ReactNode } from "react";
import { useTextReveal } from "@/components/ui/textReveal";
import type { AppSurface } from "./appView";

function WorldIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden>
      <circle cx="9" cy="9" r="6.25" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.75 9h12.5M9 2.75c2 1.8 3 3.88 3 6.25s-1 4.45-3 6.25C7 13.45 6 11.37 6 9s1-4.45 3-6.25Z" stroke="currentColor" strokeWidth="1.05" />
    </svg>
  );
}

function FeedIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M3 4.25h12M3 9h8.5M3 13.75h10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="14.5" cy="9" r="1.15" fill="currentColor" />
    </svg>
  );
}

function NewsIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden>
      <rect x="2.75" y="3" width="12.5" height="12" rx="1.7" stroke="currentColor" strokeWidth="1.15" />
      <path d="M5.25 6.25h7.5M5.25 9.25h7.5M5.25 12.25h4.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function InstitutionsIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="m9 2.6 6.25 3.15H2.75L9 2.6ZM4 7.5v5.75M7.3 7.5v5.75M10.7 7.5v5.75M14 7.5v5.75M2.5 15.25h13" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ITEMS = [
  { id: "world", label: "World", Icon: WorldIcon },
  { id: "feed", label: "Feed", Icon: FeedIcon },
  { id: "news", label: "News", Icon: NewsIcon },
  { id: "institutions", label: "Institutions", Icon: InstitutionsIcon },
] as const;

function NavLabel({ visible, delayMs, children }: { visible: boolean; delayMs: number; children: ReactNode }) {
  const reveal = useTextReveal(visible, delayMs, "minimal");
  return (
    <span className={reveal.className} style={reveal.style}>
      {children}
    </span>
  );
}

function BottomNavigation({
  active,
  onNavigate,
  visible,
}: {
  active: AppSurface;
  onNavigate: (surface: AppSurface) => void;
  visible: boolean;
}) {
  return (
    <div className="app-dock-wrap pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center" data-visible={visible}>
      <nav className="app-dock pointer-events-auto" aria-label="Primary platform navigation">
        {ITEMS.map(({ id, label, Icon }, index) => (
          <button
            key={id}
            type="button"
            className="app-dock-item"
            data-active={active === id}
            aria-current={active === id ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            <span className="app-dock-icon"><Icon /></span>
            <NavLabel visible={visible} delayMs={index * 40}>{label}</NavLabel>
          </button>
        ))}
      </nav>
    </div>
  );
}

// Memoized: rendered once but re-evaluated on every ExploreExperience
// re-render otherwise; its props only really change on navigation/visibility.
export default memo(BottomNavigation);
