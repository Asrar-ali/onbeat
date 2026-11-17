import { defineConfig, devices } from "@playwright/test";

// Timing runs for the wait between the other person's last word and the replies, and between a tap and
// the voice. No mocks and no webServer: start `next dev` (or `next start`) yourself on E2E_PORT.
// Run: ONBEAT_LIVE=1 E2E_PORT=3300 npx playwright test -c tests/latency/playwright.config.ts
// Not part of `npm test` or `npm run e2e`.
const port = Number(process.env.E2E_PORT ?? 3300);

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 420_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, trace: "off", serviceWorkers: "block" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1100, height: 900 } } }],
});
