import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, theySaid, settle, openMore } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function setUp(page: Page) {
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
}

/** Suggested notes are off until chosen: this chooses them in Settings. */
async function turnOnSuggestedNotes(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await page.getByRole("checkbox", { name: "Suggest notes from my conversations" }).check();
  await page.getByRole("button", { name: "Close settings" }).click();
}

async function say(page: Page, text: string) {
  await theySaid(page, text);
}

async function hidePage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
}

test("a suggested note is reviewed, kept, and used by the next reply", async ({ page }) => {
  await prepare(page);
  await page.route("**/api/learn", async (route) => {
    const body = route.request().postDataJSON() as { lines: { id: string }[] };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ proposals: [{ action: "add", kind: "person", name: "Ana", text: "Ana is my new carer. She comes on weekday mornings.", lineIds: [body.lines[0].id] }] }),
    });
  });
  const suggestBodies: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/suggest")) suggestBodies.push(r.postData() ?? "");
  });
  await page.goto("/");
  await setUp(page);
  await turnOnSuggestedNotes(page);
  await say(page, "Your new carer Ana comes on weekday mornings.");
  await say(page, "She starts on Monday.");
  await hidePage(page);

  const menu = page.getByRole("button", { name: "Priya, 1 suggested note" });
  await expect(menu).toBeVisible();
  await menu.click();
  await page.getByRole("button", { name: "Suggested notes (1)" }).click();
  await expect(page.getByRole("heading", { name: "New note: People" })).toBeVisible();
  await settle(page);
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Keep: Ana is my new carer. She comes on weekday mornings." }).click();
  await page.getByRole("button", { name: "Done" }).click();

  await say(page, "Is Ana coming tomorrow?");
  // "Replies ready" is already showing from the last line, so wait for this line's request itself.
  await expect.poll(() => suggestBodies.find((b) => b.includes("Is Ana coming tomorrow?"))).toBeDefined();
  expect(suggestBodies.find((b) => b.includes("Is Ana coming tomorrow?"))).toContain("Ana is my new carer.");
});

test("nothing is sent for suggested notes until they are turned on", async ({ page }) => {
  await prepare(page);
  const learnRequests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/learn")) learnRequests.push(r.url());
  });
  await page.goto("/");
  await setUp(page);
  await say(page, "Your new carer Ana comes on weekday mornings.");
  await say(page, "She starts on Monday.");
  await hidePage(page);
  await expect(page.getByRole("button", { name: "Priya", exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  expect(learnRequests).toEqual([]);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await expect(page.getByRole("checkbox", { name: "Suggest notes from my conversations" })).not.toBeChecked();
});
