import { defineConfig, devices } from "@playwright/test";

// Parallel worktrees each set their own E2E_PORT so their servers don't collide.
const port = Number(process.env.E2E_PORT ?? 3100);
// ask, read-fill and agent specs need AGENT_MOCK, which only works outside a production build. Next 16 lets
// one development server run per project folder, so they share this single one (never one per spec).
const mockPort = port + 100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  // The offline worker would sit between the page and the routes the tests mock, which Playwright says
  // to avoid (and which nudges animation timing in the axe checks). offline.spec.ts turns it back on.
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure", serviceWorkers: "block" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Playwright starts these one after the other, so the production build finishes before the dev server starts.
  webServer: [
    {
      command: `npm run build && npm run start -- -p ${port}`,
      // The production server needs a secret to sign the session cookie with; this one is for tests only.
      env: { SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789" },
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      // The same production build with personal access codes (access-codes.spec.ts). Starts after the build above has finished.
      command: `npm run start -- -p ${port + 200}`,
      env: { SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789", ACCESS_CODES: "p01:blue-river-4821,p02:green-hill-0377" },
      url: `http://localhost:${port + 200}`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      // The scripted model (AGENT_MOCK); no vision model and no cloud keys, so a photo gets the plain-words answer.
      command: `npx next dev -p ${mockPort}`,
      env: {
        NODE_ENV: "development",
        AGENT_MOCK: "1",
        LOCAL_LLM_VISION_MODEL: "",
        ANTHROPIC_API_KEY: "",
        OPENAI_API_KEY: "",
        GOOGLE_GENERATIVE_AI_API_KEY: "",
        AI_GATEWAY_API_KEY: "",
        SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789",
      },
      url: `http://localhost:${mockPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
  ],
});
