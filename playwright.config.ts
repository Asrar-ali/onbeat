import { defineConfig, devices } from "@playwright/test";

// Parallel worktrees each set their own E2E_PORT so their servers don't collide.
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  // The offline worker would sit between the page and the routes the tests mock, which Playwright says
  // to avoid (and which nudges animation timing in the axe checks). offline.spec.ts turns it back on.
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure", serviceWorkers: "block" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    // The assistant is hidden in production; the end-to-end tests build with it shown.
    // The production server needs a secret to sign the session cookie with; this one is for tests only.
    env: { NEXT_PUBLIC_ASSISTANT: "1", SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789" },
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
