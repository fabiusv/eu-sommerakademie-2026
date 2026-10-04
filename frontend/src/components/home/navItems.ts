// Secondary-page navigation (burger menu + FloatingDock pill nav). Every
// entry must resolve to a real route — no "#" placeholders. Primary
// World/Feed/News/Institutions navigation lives in the Explore app's own
// BottomNavigation and is deliberately not duplicated here.
export const SECONDARY_NAV_ITEMS = [
  { label: "World", href: "/world" },
  { label: "Events", href: "/events" },
] as const;
