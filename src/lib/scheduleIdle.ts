// requestIdleCallback with a setTimeout fallback (Safari has neither
// requestIdleCallback nor cancelIdleCallback). `timeoutMs` bounds worst-case
// delay the same way requestIdleCallback's own `timeout` option does - the
// callback still fires even if the main thread never reports an idle period.
// Shared by every "start this background work once the browser has spare
// frame budget" scheduling point (Earth model prep, globe bundle warm-up,
// globe Canvas mount) instead of each reimplementing the same fallback.
export type IdleHandle = number;

export function scheduleIdle(callback: () => void, timeoutMs: number): IdleHandle {
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    return window.requestIdleCallback(callback, { timeout: timeoutMs });
  }
  return window.setTimeout(callback, Math.min(timeoutMs, 120));
}

export function cancelIdle(handle: IdleHandle): void {
  if (typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
    window.cancelIdleCallback(handle);
  } else {
    window.clearTimeout(handle);
  }
}
