import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { prepare, startWithMaya } from "./helpers";

test("a long place or person name wraps to at most two lines on the wide top bar and is never cut", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await startWithMaya(page);
  const long = "Riverside Community Rehabilitation Centre";
  const result = await page.locator("[data-chip-name]").first().evaluate((el, text) => {
    el.textContent = text;
    const style = getComputedStyle(el);
    const line = parseFloat(style.lineHeight);
    return { lines: Math.round(el.getBoundingClientRect().height / line), clipped: el.scrollHeight > el.clientHeight + 1, title: el.closest("label")?.getAttribute("title") };
  }, long);
  expect(result.lines).toBeLessThanOrEqual(2);
  expect(result.clipped, "the whole name is on show").toBe(false);
  expect(result.title).toMatch(/^Place: /);
  // The top bar is still inside the window.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe("the Emergency word", () => {
  const barHeight = async (page: import("@playwright/test").Page) => (await page.locator("header").first().boundingBox())!.height;

  test("is shown in the first three sessions at 390 px, and not in the fourth, with the same bar height", async ({ page, context }) => {
    await prepare(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(page);
    // The word is on show: the button is wider than the 48 px siren.
    expect((await page.getByRole("button", { name: "Emergency" }).boundingBox())!.width).toBeGreaterThan(100);
    const withWord = await barHeight(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // A fourth session on this device: the siren alone.
    const later = await context.newPage();
    await prepare(later);
    await later.addInitScript(() => localStorage.setItem("onbeat:sessions", "3"));
    await later.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(later);
    expect((await later.getByRole("button", { name: "Emergency" }).boundingBox())!.width).toBeCloseTo(48, 0);
    expect(Math.abs((await barHeight(later)) - withWord)).toBeLessThanOrEqual(1);
  });
});
