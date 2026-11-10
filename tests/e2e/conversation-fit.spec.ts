import { expect, test, type Page } from "@playwright/test";
import { prepare, startWithMaya, theySaid } from "./helpers";

/**
 * The conversation screen has to fit: with replies showing, the first reply and Speak are on screen at the sizes
 * that used to hide them (a small phone, a phone with the keyboard open), at larger text sizes, in both themes.
 * Set SHOTS to a folder to also save a screenshot of each case there.
 */
const SHOTS = process.env.SHOTS;
const SPEAK = 'form:has(#composer) button[type="submit"]';

const sizes = [
  { name: "phone", width: 390, height: 844 },
  { name: "small", width: 320, height: 640 },
  { name: "keyboard", width: 390, height: 480 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

async function scene(page: Page, theme: "light" | "dark", zoom?: number) {
  await prepare(page, theme);
  await startWithMaya(page);
  if (zoom) await page.addStyleTag({ content: `html{font-size:${zoom * 100}% !important}` });
  await theySaid(page, "What size would you like?");
  await expect(page.locator('[aria-keyshortcuts="3"]')).toBeVisible();
  await page.waitForTimeout(400);
}

async function shot(page: Page, label: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}.png` });
}

/** All of the control is inside the window and the point at its middle belongs to it. */
async function reachable(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
    return { inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, hit: hit !== null && el.contains(hit), top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const size of sizes) {
    test.describe(`${size.name} ${size.width}x${size.height} ${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height } });

      test("the first reply and Speak are on screen", async ({ page }) => {
        await scene(page, theme);
        await shot(page, `${size.name}-${theme}-replies`);
        const reply = await reachable(page, '[aria-keyshortcuts="1"]');
        expect(reply, "reply 1").toMatchObject({ inside: true, hit: true });
        const speak = await reachable(page, SPEAK);
        expect(speak, "Speak").toMatchObject({ inside: true, hit: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      });

      if (size.name === "phone") {
        test("all three replies are on screen", async ({ page }) => {
          await scene(page, theme);
          for (const n of [1, 2, 3]) {
            expect(await reachable(page, `[aria-keyshortcuts="${n}"]`), `reply ${n}`).toMatchObject({ inside: true, hit: true });
          }
        });
      }
    });
  }
}

for (const zoom of [1.5, 2]) {
  test.describe(`text at ${zoom * 100}% on a phone`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("Speak and the type box stay on screen, and the chips are not cut", async ({ page }) => {
      await scene(page, "light", zoom);
      await shot(page, `zoom${zoom * 100}-light-replies`);
      expect(await reachable(page, SPEAK), "Speak").toMatchObject({ inside: true, hit: true });
      const box = page.getByLabel("Type a reply");
      await expect(box).toBeInViewport({ ratio: 1 });
      // At 150% the first reply is on screen too; at 200% the type row takes the room and the replies are a scroll away in the tray.
      if (zoom < 2) expect(await reachable(page, '[aria-keyshortcuts="1"]'), "reply 1").toMatchObject({ inside: true, hit: true });
      else {
        // Focus scrolls it clear of the type row (scroll padding), as it does for a keyboard or switch user: with the type row this tall, part of the card shows in the tray above it.
        await page.locator('[aria-keyshortcuts="1"]').focus();
        await page.waitForTimeout(200);
        const shown = await page.evaluate(() => {
          const r = document.querySelector('[aria-keyshortcuts="1"]')!.getBoundingClientRect();
          const tray = document.querySelector(".tray")!.getBoundingClientRect();
          const composer = document.querySelector("[data-tray-composer]")!.getBoundingClientRect();
          return Math.min(r.bottom, composer.top) - Math.max(r.top, tray.top);
        });
        expect(shown, "px of reply 1 in view above the type row").toBeGreaterThan(40);
      }
      const header = await page.locator("header").boundingBox();
      expect(header!.height, "the header does not take a third of the screen").toBeLessThan(844 * (zoom === 2 ? 0.3 : 0.3));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}

test.describe("focus is never under the type row", () => {
  for (const size of [sizes[0], sizes[2]]) {
    test.describe(`${size.width}x${size.height}`, () => {
      test.use({ viewport: { width: size.width, height: size.height } });
      test("Tab through the tray: each focused control is the one under its own middle", async ({ page }) => {
        await scene(page, "light");
        await page.locator('[aria-keyshortcuts="1"]').focus();
        const seen: string[] = [];
        for (let i = 0; i < 14; i++) {
          const state = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement;
            if (!el || !el.closest(".tray")) return null;
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { name: (el.innerText || el.getAttribute("aria-label") || "").slice(0, 24), covered: !(hit && el.contains(hit)), top: Math.round(r.top) };
          });
          if (state) {
            seen.push(state.name);
            expect(state.covered, `${state.name} at y=${state.top} is under something`).toBe(false);
          }
          await page.keyboard.press("Tab");
          await page.waitForTimeout(120);
        }
        expect(seen.length).toBeGreaterThan(4);
      });
    });
  }
});

test.describe("the type box", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("grows to three lines, shows the start of what was typed, and Enter still speaks", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);
    const box = page.getByLabel("Type a reply");
    const one = (await box.boundingBox())!.height;
    await box.fill("I would like a cup of tea with a little milk and no sugar, and a biscuit if there is one, please. Thank you very much.");
    await page.waitForTimeout(150);
    const grown = (await box.boundingBox())!.height;
    expect(grown).toBeGreaterThan(one + 20);
    expect(grown, "three lines at most").toBeLessThan(one + 120);
    await shot(page, "typing-long");
    await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeInViewport({ ratio: 1 });
    await box.press("Enter");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(0);
  });
});

test.describe("wide screens keep words on the main controls", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Emergency, Situation and Off the record say what they are", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);
    await shot(page, "desktop-main-labels");
    for (const word of ["Emergency", "Situation", "Off the record", "More"]) {
      await expect(page.locator("header, body").locator(`text="${word}"`).first(), word).toBeVisible();
    }
  });
});

test.describe("first launch", () => {
  test.use({ viewport: { width: 390, height: 640 } });

  test("the notes notice is not on the first screen", async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await page.getByLabel("What's your name?").fill("Priya");
    const press = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await press("Next").click();
    for (let i = 0; i < 8 && !(await page.getByLabel("Type a reply").isVisible().catch(() => false)); i++) {
      for (const name of ["Skip", "Next", "Finish"]) {
        if (await press(name).isVisible().catch(() => false)) {
          await press(name).click();
          break;
        }
      }
      await page.waitForTimeout(250);
    }
    await expect(page.getByLabel("Type a reply")).toBeVisible();
    await shot(page, "first-launch");
    await expect(page.locator("#main").getByText("You can add or change notes any time from your profile menu.")).toHaveCount(0);
    await expect(page.locator("#main").getByText("Change notes any time from your profile menu.", { exact: false })).toHaveCount(0);
  });
});
