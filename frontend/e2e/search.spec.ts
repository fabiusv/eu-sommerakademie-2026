import { test, expect } from "@playwright/test";

// `/` is the fullscreen Explore/globe experience and has its own menu/search, not the
// standard Header - start these from a page that renders Header (e.g. /events) so the
// selectors below unambiguously hit Header's search, matching what section F/G of the audit
// actually describes ("global search" / "mobile fullscreen menu").

test.describe("Global search", () => {
  test("desktop: submitting a query navigates to /events?q=... with matching results", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/events");

    // At >=xl viewport widths Header renders its xl:flex search field (this placeholder);
    // the lg-only "Search across Europe" sibling is CSS-hidden and excluded by toBeVisible().
    const searchInput = page.locator("header").getByPlaceholder("Search events, communities, and opportunities");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Erasmus");
    await searchInput.press("Enter");

    await expect(page).toHaveURL(/\/events\?q=Erasmus/);
    // Live backend: `?query=Erasmus` narrows the real catalog to genuine matches (verified
    // directly against the deployed API - not asserting a fixed count, which would be brittle
    // against a catalog that grows over time, just that it actually filtered.)
    const resultLinks = page.locator("main a[href^='/events/']");
    await expect(resultLinks.first()).toBeVisible({ timeout: 15_000 });
    const titles = await page.locator("main").innerText();
    expect(titles.toLowerCase()).toContain("erasmus");
  });

  test("mobile: search through the full-screen menu navigates to /events?q=...", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/events");

    await page.locator("header").getByLabel("Open menu").click();
    const mobileSearch = page.locator("#mobile-full-menu").getByPlaceholder("Search events, communities, and opportunities");
    await expect(mobileSearch).toBeVisible();
    await mobileSearch.fill("Erasmus");
    await mobileSearch.press("Enter");

    await expect(page).toHaveURL(/\/events\?q=Erasmus/);
  });
});
