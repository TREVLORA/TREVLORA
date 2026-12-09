import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/**
 * Two projects:
 *  - smoke: needs only the web app, never signs a transaction. Safe to run anywhere.
 *  - journey: the real wallet-to-payment flow on Stellar Testnet with a fake wallet.
 *    It needs the document service too, network access and Friendbot, so it only runs
 *    when E2E_TESTNET=1 (CI runs it in its own job).
 */
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, ...devices["Desktop Chrome"], trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "smoke", testMatch: /(smoke|a11y)\.spec\.ts/ },
    { name: "journey", testMatch: /journey\.spec\.ts/, timeout: 240_000 },
  ],
  // Reuse servers you already started (pnpm dev). In CI, build first, then these start the built apps.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        { command: "pnpm --filter @trevlora/api start", url: "http://localhost:8787/health", reuseExistingServer: true, timeout: 60_000 },
        { command: "pnpm --filter @trevlora/web start", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
      ],
});
