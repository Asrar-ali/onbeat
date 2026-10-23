import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Route } from "@playwright/test";
import { prepare, settle, startWithMaya, theySaid } from "./helpers";

test("replies go offline after two failures, phrases keep working, and replies come back", async ({ page }) => {
  await prepare(page);
  const down = (route: Route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
  await page.route("**/api/suggest", down);
  await startWithMaya(page);

  await theySaid(page, "What size would you like?");
  await expect(page.getByText("Suggestions are paused. Typing and speaking still work.")).toBeVisible();
  await theySaid(page, "Anything else?");
  await expect(page.getByText("Replies offline. Using your phrases.")).toBeVisible();
  await expect(page.getByText("Suggestions are paused. Typing and speaking still work.")).toHaveCount(0);

  await page.getByLabel("Type a reply").fill("my us");
  await expect(page.getByRole("button", { name: /My usual, please\./ })).toBeVisible();
  await settle(page);
  const offline = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(offline.violations).toEqual([]);

  // The service answers again: the next try, 5 s after going offline, brings replies back.
  await page.unroute("**/api/suggest", down);
  await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Replies offline. Using your phrases.")).toHaveCount(0);
});
