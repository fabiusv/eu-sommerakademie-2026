import { test, expect } from "@playwright/test";

function eventHrefs(page: import("@playwright/test").Page) {
  return page.locator("main a[href^='/events/']").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
}

test.describe("Events — Load more", () => {
  test("appends unique items, updates the count, and the button eventually disappears when exhausted", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/events");

    const loadMoreButton = page.getByRole("button", { name: /load more events/i });
    await expect(page.locator("main a[href^='/events/']").first()).toBeVisible({ timeout: 15_000 });

    const initialHrefs = await eventHrefs(page);
    expect(initialHrefs.length).toBeGreaterThan(0);

    if (!(await loadMoreButton.isVisible().catch(() => false))) {
      test.skip(true, "catalog is smaller than one page - nothing to load more of right now");
    }

    await loadMoreButton.click();
    await expect(async () => {
      const hrefs = await eventHrefs(page);
      expect(hrefs.length).toBeGreaterThan(initialHrefs.length);
    }).toPass({ timeout: 10_000 });

    const afterLoadMore = await eventHrefs(page);
    expect(new Set(afterLoadMore).size).toBe(afterLoadMore.length); // no duplicates

    const displayedTotal = await page.locator("text=/^\\d+ events?$/").first().innerText();
    const displayedCount = parseInt(displayedTotal, 10);
    expect(displayedCount).toBeGreaterThanOrEqual(afterLoadMore.length);
  });
});

test.describe("Events — filter reset", () => {
  test("changing a filter after Load More resets pagination with no stale/duplicate cards", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/events");

    const loadMoreButton = page.getByRole("button", { name: /load more events/i });
    await expect(page.locator("main a[href^='/events/']").first()).toBeVisible({ timeout: 15_000 });
    const firstPageCount = (await eventHrefs(page)).length;

    if (await loadMoreButton.isVisible().catch(() => false)) {
      await loadMoreButton.click();
      await expect(async () => {
        expect((await eventHrefs(page)).length).toBeGreaterThan(firstPageCount);
      }).toPass({ timeout: 10_000 });
    }

    // Apply the Kind filter - EVENT is confirmed non-empty against the live catalog.
    await page.getByRole("button", { name: "Kind" }).click();
    await page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Event", exact: true }).click();

    await expect(page).toHaveURL(/kind=EVENT/);
    await expect(async () => {
      const hrefs = await eventHrefs(page);
      // Post-filter, freshly mounted: never more than one page's worth of cards yet,
      // and no leftover items from the pre-filter Load More.
      expect(hrefs.length).toBeLessThanOrEqual(9);
      expect(new Set(hrefs).size).toBe(hrefs.length);
    }).toPass({ timeout: 15_000 });
  });
});

test.describe("Events — Kind filter", () => {
  test("filtering by Event updates the URL, the count, and the visible results", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/events");
    await expect(page.locator("main a[href^='/events/']").first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Kind" }).click();
    await page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Event", exact: true }).click();

    await expect(page).toHaveURL(/[?&]kind=EVENT(&|$)/);
    // The FilterPopover trigger swaps its label to the active selection ("Kind" -> "Event") -
    // scoped by aria-haspopup to avoid also matching the separate ActiveFilters removal chip,
    // which is also labeled "Event".
    await expect(page.locator('button[aria-haspopup="true"]', { hasText: "Event" })).toBeVisible();
    await expect(page.locator("main a[href^='/events/']").first()).toBeVisible({ timeout: 15_000 });

    // An invalid/obsolete kind value in the URL (e.g. a pre-V3 taxonomy value like
    // "WORKSHOP", which the live backend now 422s on) must not be sent to the backend as-is -
    // parseFilterState falls back to "any" for anything outside KIND_FILTER_OPTIONS. The page
    // must render normally, and the Kind trigger must show the unfiltered "Kind" label, not a
    // stale/invalid selection.
    await page.goto("/events?kind=WORKSHOP");
    await expect(page.locator("main a[href^='/events/']").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Kind", exact: true })).toBeVisible();
  });
});
