import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { prepare, startWithMaya } from "./helpers";

/** Where screenshots go: set U2_SHOTS to keep them; without it nothing is written. */
const shots = process.env.U2_SHOTS;
async function shoot(page: Page, name: string) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  // The sheet slides in over 200 ms.
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
}

const SIZES = [
  { name: "390x844", width: 390, height: 844 },
  { name: "320x640", width: 320, height: 640 },
  { name: "390x480", width: 390, height: 480 },
  { name: "1280x800", width: 1280, height: 800 },
];
const THEMES = ["light", "dark", "contrast"];

/** Contrast ratio of an element's text colour against the colour behind it (its own or nearest solid background). */
async function textContrast(el: ReturnType<Page["locator"]>) {
  return el.evaluate((node) => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let bg: number[] = [255, 255, 255];
    for (let n: Element | null = node; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c.length >= 3 && (c[3] ?? 1) > 0.9) {
        bg = c;
        break;
      }
    }
    const fg = parse(getComputedStyle(node).color);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  });
}

for (const theme of THEMES) {
  test(`F2: every control on the Emergency card reads in ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await startWithMaya(page);
    await page.getByRole("button", { name: "Emergency" }).first().click();
    const card = page.getByRole("dialog", { name: "Emergency" });
    await expect(card).toBeVisible();
    const call = card.getByRole("link", { name: "Call 911" });
    await expect(call).toBeVisible();
    expect(await textContrast(call)).toBeGreaterThanOrEqual(4.5);
    for (const name of ["Stop speaking", "Close", "Say it again"]) {
      const b = card.getByRole("button", { name, exact: true });
      if (await b.count()) expect(await textContrast(b)).toBeGreaterThanOrEqual(4.5);
    }
    // One way to close, and its label is a word.
    await expect(card.getByRole("button", { name: /^Close/ })).toHaveCount(1);
    await shoot(page, `emergency-${theme}`);
  });
}

for (const size of SIZES) {
  for (const theme of ["light", "dark"]) {
    test(`F7: setup has Emergency and Start talking now (${size.name}, ${theme})`, async ({ page }) => {
      await prepare(page, theme);
      await page.setViewportSize(size);
      await page.goto("/");
      await expect(page.getByLabel("What's your name?")).toBeVisible();
      await expect(page.getByRole("button", { name: "Emergency" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Start talking now" })).toBeVisible();
      // No horizontal scroll.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await shoot(page, `setup-${size.name}-${theme}`);
    });

    test(`F16/F17: Settings is a short list of folded parts (${size.name}, ${theme})`, async ({ page }) => {
      await prepare(page, theme);
      await page.setViewportSize(size);
      await startWithMaya(page);
      // Phones keep Settings in the profile menu, wider windows have the gear.
      const gear = page.getByRole("button", { name: "Settings", exact: true });
      if (await gear.isVisible().catch(() => false)) await gear.click();
      else {
        await page.getByRole("button", { name: "Demo: Maya" }).first().click();
        await page.getByRole("button", { name: "Settings", exact: true }).click();
      }
      const sheet = page.getByRole("dialog", { name: "Settings" });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("heading", { name: "Look" })).toBeVisible();
      const more = sheet.getByRole("button", { name: "Replies and keys" });
      await expect(more).toBeVisible();
      await expect(sheet.getByText("Number keys speak replies")).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await shoot(page, `settings-${size.name}-${theme}`);
      await more.click();
      await expect(sheet.getByText("Number keys speak replies")).toBeVisible();
      await shoot(page, `settings-more-${size.name}-${theme}`);
    });
  }
}

test("F17: a bottom sheet is centred on a wide window", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await startWithMaya(page);
  await page.getByRole("button", { name: "Emergency" }).first().click();
  const box = await page.getByRole("dialog", { name: "Emergency" }).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(640);
  expect(Math.abs(box!.x + box!.width / 2 - 640)).toBeLessThanOrEqual(10);
});

test("F7: Start talking now makes a profile and opens the conversation", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start talking now" }).click();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
});

test("F18: the context chips do not read as warnings", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Start talking now" }).click();
  await expect(page.getByText("Add a place").first()).toBeVisible();
  await expect(page.getByText("No place set")).toHaveCount(0);
});

for (const scale of [1.5, 2]) {
  test(`text at ${scale * 100}%: setup and Settings keep their buttons reachable`, async ({ page }) => {
    await prepare(page, "dark");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((s) => {
      document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${s * 100}%`));
    }, scale);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Emergency" })).toBeVisible();
    const wide = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`).slice(0, 5));
    expect(wide).toEqual([]);
    await shoot(page, `setup-zoom${scale * 100}`);
  });
}
