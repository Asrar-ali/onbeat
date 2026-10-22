import { defineConfig, devices } from "@playwright/test";

// Parallel worktrees each set their own E2E_PORT so their servers don't collide.
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    // The assistant is hidden in production; the end-to-end tests build with it shown.
    env: { NEXT_PUBLIC_ASSISTANT: "1" },
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
