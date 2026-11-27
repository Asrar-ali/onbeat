import { expect, test, type Page } from "@playwright/test";
import { expectTappable, prepare, startWithMaya, theySaid } from "./helpers";

/** First use by hand: a name and the defaults, which ends on the conversation with the notes notice on screen. */
async function firstRun(page: Page) {
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  const press = (name: string) => page.getByRole("button", { name, exact: true }).first();
  await press("Next").click();
  for (let i = 0; i < 8 && !(await page.getByLabel("Type a reply").isVisible().catch(() => false)); i++) {
    // The starter phrases would add a row to this cramped screen; these specs measure the thread without it.
    if (await press("Everyday").isVisible().catch(() => false)) {
      for (const pack of ["Everyday", "Doctor", "Pharmacy"]) await press(pack).click();
    }
    for (const name of ["Skip abilities", "Skip", "Next", "Finish"]) {
      if (await press(name).isVisible().catch(() => false)) {
        await press(name).click();
        break;
      }
    }
    await page.waitForTimeout(250);
  }
  // No banner over the first screen (UX2-F15): the sentence waits in the empty replies area, which a short screen leaves out.
  await expect(page.locator("#main").getByText("You can add or change notes any time from your profile menu.")).toHaveCount(0);
}

/** The line is fully on screen and nothing (notice, tray, composer) is painted over its middle. */
async function expectLineReadable(page: Page, text: string) {
  const line = page.locator("[data-theirs]").filter({ hasText: text }).last();
  await expect(line).toBeVisible();
  const covered = await line.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 24, r.top + Math.min(r.height - 4, 20));
    return { covered: hit === null || !el.contains(hit), top: r.top, bottom: r.bottom, vh: innerHeight };
  });
  expect(covered.covered, "something covers their line").toBe(false);
  expect(covered.top).toBeGreaterThanOrEqual(0);
  const tray = await page.locator(".tray").boundingBox();
  const box = (await line.boundingBox())!;
  expect(box.y + Math.min(box.height, 40)).toBeLessThanOrEqual(tray!.y + 1);
}

for (const [width, height] of [
  [390, 844],
  [320, 640],
] as const) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test("their newest question is above the tray and not under the notes notice", async ({ page }) => {
      await prepare(page);
      await firstRun(page);
      await theySaid(page, "Are you in pain? Do you want soup?");
      await expectLineReadable(page, "Are you in pain?");
      await theySaid(page, "Or would you like tea?");
      await expectLineReadable(page, "Or would you like tea?");
      // Nothing makes the page itself scroll sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test("their newest line stays readable with the Words picker open, including a long one that arrives later", async ({ page }) => {
      await prepare(page);
      await firstRun(page);
      await page.getByRole("button", { name: "Words", exact: true }).click();
      await expect(page.getByRole("group", { name: "Your words" })).toBeVisible();
      await theySaid(page, "Do you want the soup or the sandwich today?");
      await expectLineReadable(page, "Do you want the soup");
      const long = "Could you tell me whether the pain is worse at night or when you move your arm in the morning?";
      await theySaid(page, long);
      await expectLineReadable(page, "Could you tell me whether");
      // The picker is still there (nothing was thrown away), and the tray still holds the type row.
      await expect(page.getByRole("group", { name: "Your words" })).toBeVisible();
      await expectTappable(page.getByRole("button", { name: "Speak", exact: true }));
    });

    test("every control in the tray is inside it, with its scrollbar present", async ({ page }) => {
      await prepare(page);
      await firstRun(page);
      await theySaid(page, "What size would you like?");
      await page.getByRole("button", { name: "Words", exact: true }).click();
      const result = await page.locator(".tray").evaluate((tray) => {
        const room = tray.clientWidth; // what is left of the tray's width once its scrollbar has taken its share
        const box = tray.getBoundingClientRect();
        const out: string[] = [];
        for (const b of tray.querySelectorAll("button, input")) {
          const r = b.getBoundingClientRect();
          if (r.width === 0) continue;
          if (r.right > box.left + room + 1 || r.left < box.left - 1) out.push(`${(b as HTMLElement).innerText || b.getAttribute("aria-label")} ${Math.round(r.left)}-${Math.round(r.right)} of ${Math.round(box.left + room)}`);
        }
        return { scrolls: tray.scrollHeight > tray.clientHeight, out };
      });
      expect(result.out, "clipped at the side").toEqual([]);
      expect(result.scrolls, "the tray scrolls, so a scrollbar may be present").toBe(true);
      await expectTappable(page.getByRole("button", { name: "Words", exact: true }));
      await expectTappable(page.getByRole("button", { name: "They said", exact: true }));
    });

    test("Emergency keeps its name, and the place and person are not cut", async ({ page }) => {
      await prepare(page);
      await firstRun(page);
      const emergency = page.getByRole("button", { name: "Emergency", exact: true }).first();
      await expect(emergency).toBeVisible();
      await expect(emergency).toContainText("Emergency");
      const where = page.getByRole("button", { name: /^Where and who/ });
      // Nothing picked yet: one line, "Where and who", the same at every width.
      for (const name of ["Where and who"]) {
        const span = where.locator("span", { hasText: name }).last();
        await expect(span).toBeVisible();
        const fits = await span.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1);
        expect(fits, `${name} is cut`).toBe(true);
      }
    });

    test("the type box says what it is for and Words and Speak are on screen", async ({ page }) => {
      await prepare(page);
      await firstRun(page);
      const box = page.getByLabel("Type a reply");
      const cut = await box.evaluate((el: HTMLTextAreaElement) => {
        const probe = document.createElement("span");
        const style = getComputedStyle(el);
        probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${style.font}`;
        probe.textContent = el.placeholder;
        document.body.append(probe);
        const need = probe.getBoundingClientRect().width;
        probe.remove();
        return need > el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      });
      expect(cut, "the placeholder does not fit").toBe(false);
      await expectTappable(page.getByRole("button", { name: "Words", exact: true }));
      await expectTappable(page.getByRole("button", { name: "Speak", exact: true }));
    });

    test("Words opens with one press and closes with one press, with clean chips", async ({ page }) => {
      await prepare(page);
      await startWithMaya(page);
      const toggle = page.getByRole("button", { name: "Words", exact: true });
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      const group = page.getByRole("group", { name: "Your words" });
      await expect(group).toBeVisible();
      // Settled: the picker stays where it is, it is not hidden and shown again.
      await page.waitForTimeout(600);
      await expect(group).toBeVisible();
      const names = await group.getByRole("button", { pressed: false }).allInnerTexts();
      expect(names.map((n) => n.trim().toLowerCase())).not.toContain("words");
      expect(names.some((n) => n.includes(":"))).toBe(false);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await expect(group).toHaveCount(0);
    });
  });
}

test.describe("Did you mean on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a tap in the middle of a control never asks, and typed text stays", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);
    await page.getByLabel("Type a reply").fill("Tea, please");
    await theySaid(page, "What size would you like?");
    // The other lines open in place with More; the hold line is always out.
    await page.getByRole("button", { name: "More phrases" }).click();
    for (const name of ["Ha!", "Wait, I have more."]) {
      const target = page.getByRole("button", { name, exact: true }).first();
      const b = (await target.boundingBox())!;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await expect(page.getByRole("alertdialog", { name: "Did you mean?" })).toHaveCount(0);
    }
    await expect(page.getByLabel("Type a reply")).toHaveValue("Tea, please");
  });
});
