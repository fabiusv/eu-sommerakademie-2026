import { defineConfig, devices } from "@playwright/test";

// Chromium only, on purpose: this suite protects a fixed list of previously-fixed
// regressions (pointer-capture nested links, filter/search/load-more behavior,
// focus restoration) rather than doing cross-browser compatibility testing, so a
// second/third engine wouldn't catch anything the first doesn't already cover.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: "line",
  use: {
    baseURL: "http://localhost:3001",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Port 3000 is occupied by an unrelated local service on this machine (Docker Desktop) -
    // pinned explicitly so `reuseExistingServer` reliably matches an already-running `next dev`
    // instead of racing Next's automatic port-hunting (3000 -> 3001 -> 3002 -> ...).
    command: "npm run dev -- -p 3001",
    url: "http://localhost:3001",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
