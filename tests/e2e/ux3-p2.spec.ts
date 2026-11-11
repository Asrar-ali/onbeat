import { expect, test } from "@playwright/test";
import { openMore, prepare, startWithMaya } from "./helpers";

/** UX wave 3, P2: word suggestions while typing, offline. Screenshots go to SHOTS (default ../ux3-p2-shots). */
const shots = process.env.SHOTS ?? "../ux3-p2-shots";
const VIEWS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "320x640", width: 320, height: 640 },
  { name: "1280x800", width: 1280, height: 800 },
] as const;

for (const theme of ["light", "dark"]) {
  for (const view of VIEWS) {
    test(`${theme} ${view.name}: suggestions complete a word and offer the next, text is never changed`, async ({ page, context }) => {
      await page.setViewportSize({ width: view.width, height: view.height });
      await prepare(page, theme);
      await startWithMaya(page);
      const box = page.getByRole("textbox", { name: /Type a reply/ });
      await box.click();
      await box.pressSequentially("Pl");
      const strip = page.getByRole("group", { name: "Word suggestions" });
      await expect(strip).toBeVisible();
      const chips = strip.getByRole("button");
      expect(await chips.count()).toBeLessThanOrEqual(3);
      await expect(box).toHaveValue("Pl");
      await page.screenshot({ path: `${shots}/chips-${theme}-${view.name}.png` });
      // Works with no network at all.
      await context.setOffline(true);
      await box.pressSequentially("e");
      await expect(box).toHaveValue("Ple");
      const first = (await chips.first().textContent())!;
      await chips.first().click();
      await expect(box).toHaveValue(`${first} `);
      expect(first.startsWith("Ple")).toBe(true);
      await expect(box).toBeFocused();
      // Nothing was spoken or changed by itself: the next words are offered.
      await expect(strip).toBeVisible();
      await context.setOffline(false);
    });
  }
}

test("the setting turns suggestions off and the choice is kept", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  const toggle = page.getByRole("checkbox", { name: "Word suggestions while typing" });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.keyboard.press("Escape");
  const box = page.getByRole("textbox", { name: /Type a reply/ });
  await box.click();
  await box.pressSequentially("Pl");
  await expect(page.getByRole("group", { name: "Word suggestions" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("onbeat:predict"))).toBe("off");
});

test("a suggestion goes in at the caret, keeps the text after it, and the caret lands after the word", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  const box = page.getByRole("textbox", { name: /Type a reply/ });
  await box.click();
  await box.pressSequentially("I Pl then");
  // Caret after "Pl": five characters from the end.
  await page.keyboard.press("ArrowLeft", { delay: 0 });
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  const chip = page.getByRole("group", { name: "Word suggestions" }).getByRole("button").first();
  await expect(chip).toBeVisible();
  const word = (await chip.textContent())!;
  await chip.click();
  await expect(box).toHaveValue(`I ${word} then`);
  const caret = await box.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
  expect(caret).toBe(`I ${word} `.length);
});
