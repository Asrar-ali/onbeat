import { expect, test, type Page, type Route } from "@playwright/test";
import { prepare, startWithMaya, theySaid } from "./helpers";

/**
 * When the model's quota is used up the app says so calmly, tells the person when to try again, keeps their own
 * phrases and typing working, and asks nothing more while it waits. The server's 503 is what the route answers
 * when Groq says "tokens per day" or "per minute"; the scripted model of the mock server serves the page.
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 100;
test.use({ baseURL: `http://localhost:${port}` });
test.setTimeout(240_000);

const answer = (body: object) => (route: Route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify(body) });

async function suggestCalls(page: Page) {
  let n = 0;
  await page.route("**/api/suggest", (route) => {
    n++;
    return answer({ error: "unavailable", reason: "daily", retryAfterSec: 900 })(route);
  });
  return () => n;
}

test("the day's allowance used up: replies pause at once, say later today, phrases still work, nothing more is asked", async ({ page }) => {
  await prepare(page);
  const calls = await suggestCalls(page);
  await startWithMaya(page);

  await theySaid(page, "What size would you like?");
  const notice = page.getByText("Suggestions are paused for now. Try again later today. You can still type or use your phrases.");
  await expect(notice).toBeVisible();
  // No endless spinner, and the first failure already paused them.
  await expect(page.getByText("Finding replies")).toHaveCount(0);
  const asked = calls();
  expect(asked).toBeGreaterThanOrEqual(1);

  // Typing and the person's own phrases keep working.
  await page.getByLabel("Type a reply").fill("my us");
  await expect(page.getByRole("button", { name: /My usual, please\./ })).toBeVisible();
  // More talk while paused sends nothing for the next minutes.
  await theySaid(page, "Anything else?");
  await page.waitForTimeout(1500);
  expect(calls()).toBe(asked);
});

test("a per-minute limit says a few minutes", async ({ page }) => {
  await prepare(page);
  await page.route("**/api/suggest", answer({ error: "unavailable", reason: "minute", retryAfterSec: 150 }));
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  await expect(page.getByText("Suggestions are paused for a few minutes. You can still type or use your phrases.")).toBeVisible();
});
