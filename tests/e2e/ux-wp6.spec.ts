import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { prepare, startWithMaya } from "./helpers";

test("a long place or person name wraps to at most two lines on the wide top bar and is never cut", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  // A real long name, added during setup, so the bar lays it out as it would: the chip keeps room for two lines (the chips wrap onto a second row if they must).
  const long = "Riverside Community Rehab Centre";
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Add a person" }).click();
  await page.locator("#person-name").fill(long);
  await page.getByLabel("Who they are to you").fill("my key worker");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByLabel("Talking with").selectOption({ label: long });
  const chip = page.locator("[data-chip-name]", { hasText: long });
  await expect(chip).toBeVisible();
  const result = await chip.evaluate((el) => {
    const style = getComputedStyle(el);
    const line = parseFloat(style.lineHeight);
    return { lines: Math.round(el.getBoundingClientRect().height / line), clipped: el.scrollHeight > el.clientHeight + 1, title: el.closest("label")?.getAttribute("title") };
  });
  expect(result.lines).toBeLessThanOrEqual(2);
  expect(result.clipped, "the whole name is on show").toBe(false);
  expect(result.title).toMatch(/^Talking with: /);
  // The top bar is still inside the window.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe("the Emergency word", () => {
  const barHeight = async (page: import("@playwright/test").Page) => (await page.locator("header").first().boundingBox())!.height;

  test("is shown in every session at 390 px (a bare siren is a guess, UX2-F6), with the same bar height", async ({ page, context }) => {
    await prepare(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(page);
    // The word is on show: the button is wider than the 48 px siren.
    expect((await page.getByRole("button", { name: "Emergency" }).boundingBox())!.width).toBeGreaterThan(100);
    const withWord = await barHeight(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // A fourth session on this device: the word stays.
    const later = await context.newPage();
    await prepare(later);
    await later.addInitScript(() => localStorage.setItem("onbeat:sessions", "3"));
    await later.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(later);
    expect((await later.getByRole("button", { name: "Emergency" }).boundingBox())!.width).toBeGreaterThan(100);
    expect(Math.abs((await barHeight(later)) - withWord)).toBeLessThanOrEqual(1);
  });
});
