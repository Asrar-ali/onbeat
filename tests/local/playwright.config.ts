import { defineConfig, devices } from "@playwright/test";

// Live check of the real app on a local model. NO route mocks and no webServer: start the production server yourself
// (see README, "Run fully local") on E2E_PORT (default 3110), and for the "model down" test a second one on
// E2E_DEAD_PORT (default 3111) whose LOCAL_LLM_URL points at a port nothing listens on.
// Run: E2E_PORT=3110 node ../e2e-locked.mjs -c tests/local/playwright.config.ts
// Not part of `npm test` (vitest only reads src and eval) or `npm run e2e` (testDir tests/e2e).
const port = Number(process.env.E2E_PORT ?? 3110);

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, trace: "off", serviceWorkers: "allow" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1100, height: 900 } } }],
});
