import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectTappable, installFakeHearing, prepare, settle } from "./helpers";

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

/** A real profile, because scripts belong to a profile and a demo keeps nothing. */
async function startWithProfile(page: Page) {
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Replies" })).toBeAttached();
}

async function writePhysioScript(page: Page) {
  await page.getByRole("button", { name: "Priya" }).click();
  await page.getByRole("button", { name: "Scripts" }).click();
  await page.getByRole("button", { name: "New script" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Physio");
  await page.getByRole("textbox", { name: "Step 1" }).fill("I use this device to talk.");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByRole("textbox", { name: "Step 2" }).fill("My arm is weaker at night.");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByRole("textbox", { name: "Step 3" }).fill("Can you write that down for me?");
  // Put the last question second.
  await page.getByRole("button", { name: "Move step 3 up" }).click();
  await page.getByRole("button", { name: "Save script" }).click();
  await expect(page.getByText("Physio", { exact: true })).toBeVisible();
}

test("write a script on a good day, then say it a step at a time with no network, and pick it up after an interruption", async ({ page, context }) => {
  await prepare(page);
  await installFakeHearing(page);
  await startWithProfile(page);
  await writePhysioScript(page);

  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);

  // Everything from here needs no network.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Run Physio" }).click();
  await expect(page.getByText("1 of 3")).toBeVisible();
  const script = page.getByRole("region", { name: "Script: Physio" });
  const say = script.getByRole("button", { name: "Say it", exact: true });
  await expectTappable(say);
  await say.click();
  await expect.poll(() => spoken(page)).toContain("I use this device to talk.");
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await expect(page.getByText("Can you write that down for me?")).toBeVisible();

  // They speak: the script waits, the replies are there, and Back to my script comes back to step 2.
  await page.evaluate(() => (window as unknown as { __hear: (e: string, v: unknown) => void }).__hear("turnEnd", { text: "Where does it hurt?", startedAt: 1, endedAt: 2 }));
  await expect(page.getByText(/paused at step 2 of 3/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Replies" })).toBeVisible();
  await page.getByRole("button", { name: "Back to my script" }).click();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await say.click();
  await expect.poll(() => spoken(page)).toContain("Can you write that down for me?");
  await script.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByText("That's all of it.")).toBeVisible();
  await settle(page);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Replies" })).toBeVisible();
});

test("a phone shows the step and its buttons without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await prepare(page);
  await startWithProfile(page);
  await page.getByRole("button", { name: /Priya|Menu/ }).first().click();
  await page.getByRole("button", { name: "Scripts" }).click();
  await page.getByRole("button", { name: "New script" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Physio");
  await page.getByRole("textbox", { name: "Step 1" }).fill("I use this device to talk. Please give me time to answer.");
  await page.getByRole("button", { name: "Save script" }).click();
  await page.getByRole("button", { name: "Run Physio" }).click();
  const script = page.getByRole("region", { name: "Script: Physio" });
  for (const name of ["Say it", "Skip"]) await expect(script.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
