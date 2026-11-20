import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, settle, startWithMaya } from "./helpers";

/** FR-25: a demo that ends says so, and says how to have notes that stay. */
const SHOTS = process.env.SHOT_DIR;
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const axe = (page: Page) => new AxeBuilder({ page }).withTags(WCAG).exclude("nextjs-portal").analyze();

for (const width of [390, 320, 768]) {
  test(`after a reload the demo-ended notice says what happened and how to make a profile (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await prepare(page);
    await startWithMaya(page);
    await page.reload();
    const notice = page.locator("#main").getByText("The demo ended. Nothing in it was saved. To keep your notes, make your own profile below.");
    await expect(notice).toBeVisible();
    // The setup form is right there to make the profile.
    await expect(page.getByLabel("What's your name?")).toBeVisible();
    await settle(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/demo-ended-${width}.png`, fullPage: true });
    expect((await axe(page)).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  });
}
