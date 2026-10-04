"use client";

import { useSyncExternalStore } from "react";

// Single shared implementation of a pattern that previously existed
// duplicated (FullScreenMenu.tsx, ExploreExperience.tsx) - useSyncExternalStore
// so a change mid-session (rare, but real: OS-level "reduce motion" toggles)
// is picked up without a resize/rerender coincidentally triggering it.
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(callback: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getSnapshot() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getServerSnapshot() {
  return false;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
