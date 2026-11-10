import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fromMore, prepare, settle, startWithMaya, theySaid } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.UX2_SHOTS ?? "test-results/ux2-f1";

const SIZES = [
  { name: "390x844", width: 390, height: 844 },
  { name: "320x640", width: 320, height: 640 },
  { name: "390x480", width: 390, height: 480 },
  { name: "1280x800", width: 1280, height: 800 },
];

/** Opens Show to partner: from More on a wide bar, from the profile menu on a phone. */
async function openPartner(page: Page) {
  const more = page.getByRole("button", { name: /^More(,|$)/ });
  if (await more.isVisible()) await fromMore(page, "Show to partner");
  else {
    await page.getByRole("button", { name: /Maya/ }).click();
    await page.getByRole("button", { name: "Show to partner", exact: true }).click();
  }
}

/** Says the first reply with its number key: on a short window the typing box covers the reply buttons. */
async function sayFirstReply(page: Page) {
  await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("1");
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("Show to partner", () => {
  for (const theme of ["light", "dark"]) {
    for (const size of SIZES) {
      for (const text of ["100%", "200%"]) {
        test(`fits at ${size.name}, ${theme}, text ${text}`, async ({ page }) => {
          await prepare(page, theme);
          await page.setViewportSize({ width: size.width, height: size.height });
          await startWithMaya(page);
          await page.evaluate((t) => (document.documentElement.style.fontSize = t), text);
          await theySaid(page, "What size would you like?");
          await sayFirstReply(page);
          await openPartner(page);
          const dialog = page.getByRole("dialog", { name: "Show to partner" });
          await expect(dialog).toBeVisible();
          const line = dialog.getByText("Large, please.");
          await expect(line).toBeVisible();
          await expect(line).toBeInViewport({ ratio: 1 });
          // Very large: well above the normal text.
          expect(await line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(48);
          await noSideScroll(page);
          await page.screenshot({ path: `${SHOTS}/partner-${size.name}-${theme}-${text.replace("%", "")}.png` });
          if (size.name === "390x844" && text === "100%") {
            await dialog.getByRole("button", { name: "Flip" }).click();
            await expect(line).toHaveAttribute("data-flipped", "true");
            await page.screenshot({ path: `${SHOTS}/partner-flipped-${theme}.png` });
            await dialog.getByRole("button", { name: "Flip" }).click();
            await expect(line).toHaveAttribute("data-flipped", "false");
            await settle(page);
            expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
          }
        });
      }
    }
  }

  test("follows a new line while open, leaves with Escape, and needs no network", async ({ page, context }) => {
    await prepare(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(page);
    await theySaid(page, "What size would you like?");
    await sayFirstReply(page);
    await openPartner(page);
    const dialog = page.getByRole("dialog", { name: "Show to partner" });
    await expect(dialog.getByText("Large, please.")).toBeVisible();
    await context.setOffline(true);
    await page.keyboard.press("2");
    await expect(dialog.getByText("Hi Sam, my usual please.")).toBeVisible();
    await expect(dialog.getByText("Large, please.")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await context.setOffline(false);
  });

  test("is reachable by tabbing and has a Back control", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);
    await openPartner(page);
    const dialog = page.getByRole("dialog", { name: "Show to partner" });
    await expect(dialog.getByText(/Nothing has been said yet/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Back" })).toBeFocused();
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog).toHaveCount(0);
  });
});

async function makeTom(page: Page) {
  await page.goto("/", { timeout: 180_000 });
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Finish" }).click();
}

test.describe("Session summary", () => {
  for (const theme of ["light", "dark"]) {
    for (const size of SIZES) {
      test(`shows numbers, never words, at ${size.name}, ${theme}`, async ({ page }) => {
        await prepare(page, theme);
        await page.setViewportSize({ width: size.width, height: size.height });
        await makeTom(page);
        await theySaid(page, "What size would you like?");
        await sayFirstReply(page);
        await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(0);
        await page.getByLabel("Type a reply").fill("A private typed line");
        await page.keyboard.press("Enter");
        await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(1);
        await page.getByRole("button", { name: /^Tom/ }).click();
        await page.getByRole("button", { name: "Session summary", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Session summary", exact: true })).toBeFocused();
        const print = page.locator("#session-summary-print");
        await expect(print).toContainText("Lines spoken");
        await expect(print.getByText("Lines spoken").locator("xpath=following-sibling::dd")).toHaveText("2");
        await expect(page.locator("#session-summary-print")).not.toContainText("A private typed line");
        await expect(page.getByRole("region", { name: "Session summary" })).not.toContainText("A private typed line");
        await noSideScroll(page);
        await page.screenshot({ path: `${SHOTS}/summary-${size.name}-${theme}.png`, fullPage: true });
        if (size.name === "390x844") {
          await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
          await noSideScroll(page);
          await page.screenshot({ path: `${SHOTS}/summary-${size.name}-${theme}-200.png`, fullPage: true });
          await page.evaluate(() => (document.documentElement.style.fontSize = "150%"));
          await noSideScroll(page);
          await page.evaluate(() => (document.documentElement.style.fontSize = ""));
          await settle(page);
          expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
          const download = page.waitForEvent("download");
          await page.getByRole("button", { name: "Download CSV" }).click();
          expect((await download).suggestedFilename()).toMatch(/^onbeat-sessions-\d{4}-\d{2}-\d{2}\.csv$/);
        }
      });
    }
  }
});
