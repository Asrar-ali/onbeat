import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openMore, prepare } from "./helpers";

// One head switch, auto scan (a slow 2 s step so a press cannot race the highlight moving on), tablet. Presses are counted; waiting for the highlight is not a press.
test.use({ viewport: { width: 820, height: 1180 } });

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Real key presses the page received (the test's own counting would only count what it meant to press). */
const keys = (page: Page) => page.evaluate(() => (window as unknown as { __keys: number }).__keys);
async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
}

const where = (page: Page) => page.getByRole("group", { name: "Switch controls" }).getByRole("status");

async function setUp(page: Page) {
  await prepare(page);
  await page.addInitScript(() => {
    localStorage.setItem("onbeat:scan-mode", "auto");
    localStorage.setItem("onbeat:scan-ms", "2000");
    // Presses come back to back here; the pause after a select has its own spec in input.spec.ts.
    localStorage.setItem("onbeat:select-debounce-ms", "0");
    (window as unknown as { __keys: number }).__keys = 0;
    window.addEventListener("keydown", () => ((window as unknown as { __keys: number }).__keys += 1), true);
  });
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Lena");
  // Setup has several screens (WP5 split them): choose the switch where it is asked, and go on until Finish.
  for (let i = 0; i < 10; i++) {
    const choice = page.getByRole("radio", { name: "A switch", exact: true });
    if (await choice.isVisible()) await choice.check();
    const finish = page.getByRole("button", { name: "Finish" });
    if (await finish.isVisible()) {
      await finish.click();
      break;
    }
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  const question = page.getByRole("group", { name: "How is your energy today?" });
  if (await question.isVisible()) await question.getByRole("button", { name: "Skip" }).click();
  await expect(where(page)).toBeVisible();
}

/** Waits for the highlight to be on `label`, then presses a key (in auto mode any key selects). Returns 1. */
async function press(page: Page, label: RegExp | string) {
  const re = typeof label === "string" ? new RegExp("^" + escapeRe(label) + "$") : label;
  await expect(async () => {
    const now = (await where(page).textContent()) ?? "";
    expect(now).toMatch(re);
    // Pressed in the page itself, in the same tick, so the highlight cannot move between the check and the press.
    await page.keyboard.press("x");
  }).toPass({ timeout: 30_000, intervals: [30] });
  return 1;
}

test("a switch opens the menu and selects Settings in 3 presses or fewer", async ({ page }) => {
  await setUp(page);
  let presses = 0;
  presses += await press(page, /^Top bar: Menu/);
  presses += await press(page, /^(Menu|Lena|Profile and menu)$/);
  const panel = page.getByRole("dialog").last();
  await expect(panel).toBeVisible();
  await axe(page);
  presses += await press(page, "Settings");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  expect(presses).toBeLessThanOrEqual(3);
  expect(await keys(page)).toBe(presses);
  // The emergency editor in Settings passes axe too.
  await openMore(page);
  await expect(page.getByRole("button", { name: "Check my emergency message" })).toBeAttached();
  await axe(page);
});

test("a switch opens Emergency and reaches Stop speaking and Close in 3 presses or fewer each", async ({ page }) => {
  await setUp(page);
  let presses = 0;
  presses += await press(page, "Emergency");
  // One press only asks. Nothing is said and no card opens yet.
  await expect(where(page)).toHaveText("Press again to call for help");
  expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toEqual([]);
  await expect(page.getByRole("dialog", { name: "Emergency" })).toBeHidden();
  presses += await press(page, "Press again to call for help");
  const card = page.getByRole("dialog", { name: "Emergency" });
  await expect(card).toBeVisible();
  const stop = card.getByRole("button", { name: "Stop speaking" });
  await expect(stop).toBeVisible();
  expect(presses).toBeLessThanOrEqual(3);
  expect(await keys(page)).toBe(presses);
  await axe(page);

  // The card is scanned on its own and the highlight starts on Stop speaking, then Close is one step on.
  await expect(where(page)).toHaveText("Stop speaking");
  const afterStop = await press(page, "Stop speaking");
  await expect(card).toBeVisible();
  const toClose = await press(page, "Close");
  expect(afterStop + toClose).toBeLessThanOrEqual(3);
  expect(await keys(page)).toBe(presses + afterStop + toClose);
  await expect(card).toBeHidden();
});
