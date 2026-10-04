import { test, expect } from "@playwright/test";

// Regression coverage for the pointer-capture bug: capturing the pointer on every
// pointerdown (before drag intent was known) retargeted the eventual click event to the
// swipeable deck container, silently swallowing taps on nested Feed/World links. The fix
// (ExploreExperience.tsx handlePointerDown/handlePointerMove) only captures once a horizontal
// drag is confirmed past the deadzone.

test.describe("Feed surface — click vs swipe", () => {
  test("a plain click on a feed card navigates to the event", async ({ page }) => {
    // GlobeCanvas's scene-readiness stability gate can take a while to clear on a
    // software-rendered/sandboxed GPU (see the STABLE_GATE_MAX_WAIT_MS ceiling added to
    // GlobeCanvas.tsx) - every route mounts ExploreExperience, so PreloaderOverlay can stay up
    // for a while even on /feed. Generous timeout here so that's not mistaken for a click bug.
    test.setTimeout(60_000);
    await page.goto("/feed");
    const firstCard = page.locator("a.feed-story").first();
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    const href = await firstCard.getAttribute("href");
    expect(href).toMatch(/^\/events\/\d+$/);

    // PreloaderOverlay renders a full-viewport canvas (role="status", aria-label="Loading")
    // over the whole app until its own animation finishes, then unmounts - wait it out first
    // or the click lands on the canvas instead of the card underneath.
    await page.locator('[aria-label="Loading"]').waitFor({ state: "detached", timeout: 30_000 });

    await firstCard.click();
    await expect(page).toHaveURL(new RegExp(href!.replace(/\//g, "\\/") + "$"));
  });

  test("a horizontal drag on the surface does not trigger card navigation", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/feed");
    await page.locator('[aria-label="Loading"]').waitFor({ state: "detached", timeout: 60_000 });
    const deck = page.locator(".app-surface-scroll").first();
    await expect(deck).toBeVisible({ timeout: 15_000 });

    const box = await deck.boundingBox();
    if (!box) test.skip(true, "surface not visible/laid out");

    const startX = box!.x + box!.width * 0.7;
    const y = box!.y + box!.height * 0.5;

    await page.mouse.move(startX, y);
    await page.mouse.down();
    // Move well past POINTER_DEADZONE_PX horizontally - this is a swipe, not a tap.
    for (const dx of [20, 60, 120, 180]) {
      await page.mouse.move(startX - dx, y);
    }
    await page.mouse.up();

    // A swiped drag must not be interpreted as a click-through to a card's href.
    await expect(page).toHaveURL(/\/feed/);
  });
});
