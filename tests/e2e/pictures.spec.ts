import { expect, test } from "@playwright/test";
import { prepare, startWithMaya, theySaid } from "./helpers";

const SHOTS = process.env.PICTURE_SHOTS;
const SIZES = [
  { name: "390x844", width: 390, height: 844 },
  { name: "320x640", width: 320, height: 640 },
  { name: "1280x800", width: 1280, height: 800 },
];

test("pictures off: no emoji, words unchanged", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await expect(page.getByRole("group", { name: "Your words" }).getByRole("button", { name: "water", exact: true })).toBeVisible();
  await expect(page.locator("[data-picture]")).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  for (const size of SIZES) {
    test(`pictures on, ${scheme}, ${size.name}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: size.width, height: size.height });
      await prepare(page);
      await page.addInitScript(() => localStorage.setItem("onbeat:pictures", "on"));
      await startWithMaya(page);
      await theySaid(page, "Do you need some water?");
      await page.getByRole("button", { name: "Words", exact: true }).click();
      const group = page.getByRole("group", { name: "Your words" });
      const water = group.getByRole("button", { name: "water", exact: true });
      await expect(water).toBeVisible();
      await expect(water.locator("[data-picture]")).toHaveText("💧");
      await expect(water.locator("[data-picture]")).toHaveAttribute("aria-hidden", "true");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(overflow).toBe(false);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${scheme}-${size.name}.png` });
    });
  }
}

test("pictures on, 320 px at 200% text: no sideways scroll, words still there", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await prepare(page);
  await page.addInitScript(() => localStorage.setItem("onbeat:pictures", "on"));
  await startWithMaya(page);
  await theySaid(page, "Do you need some water?");
  await page.addStyleTag({ content: "html{font-size:200% !important}" });
  await page.getByRole("button", { name: "Words", exact: true }).click();
  const water = page.getByRole("group", { name: "Your words" }).getByRole("button", { name: "water", exact: true });
  await expect(water.locator("[data-picture]")).toHaveText("💧");
  await expect(water).toContainText("water");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await water.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-320x640-200pct.png` });
});
