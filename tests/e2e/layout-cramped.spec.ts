import { expect, test, type Page } from "@playwright/test";
import { prepare, startWithMaya, theySaid } from "./helpers";

/**
 * Large text on a small phone, and a switch's Select bar on a small phone: nothing is cut, covered or on top of anything else,
 * and every control can be reached (the page scrolls as one, so a control may be a scroll away but never out of reach).
 */
const SPEAK = 'form:has(#composer) button[type="submit"]';
const LINE = "What size would you like? We have small, medium and large, and also an extra large if you want it.";

async function zoom(page: Page, factor: number) {
  if (factor !== 1) await page.addStyleTag({ content: `html{font-size:${factor * 100}% !important}` });
  await page.waitForTimeout(400);
}

/**
 * The control, scrolled into view the way a person would (clear of the pinned type row and the Select bar), is whole inside the window and is what a tap near its top reaches.
 * Done in one step: a switch's highlight also scrolls the page, so a wait between scrolling and measuring would measure its scroll, not ours.
 */
async function reach(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.waitFor({ state: "attached" });
  return target.evaluate((el) => {
    const bar = document.querySelector(".scan-bar")?.getBoundingClientRect();
    let r = el.getBoundingClientRect();
    // Something that is not in the type row (a reply) is scrolled up near the top, clear of the pinned row at the bottom; a control in the type row is scrolled to just above the bar.
    if (!el.closest("[data-tray-composer]") && !el.closest("header")) window.scrollBy(0, r.top - 8);
    else window.scrollBy(0, r.bottom - (bar ? bar.top : innerHeight) + 8);
    r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
    return {
      whole: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
      clearOfBar: !bar || r.bottom <= bar.top + 1,
      hit: hit !== null && el.contains(hit),
      rect: [Math.round(r.top), Math.round(r.bottom)],
      under: hit ? hit.tagName + " [" + (hit.textContent ?? "").slice(0, 30) + "]" : "nothing",
    };
  });
}

/** Pairs of visible controls in the top bar, or in the type row, whose boxes overlap; and buttons whose words are wider than the button. (Replies that scroll under the pinned type row are meant to.) */
async function collisions(page: Page) {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll<HTMLElement>("header button, header a, [data-tray-composer] button, [data-tray-composer] textarea, [data-tray-composer] input")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[hidden], [inert]");
      })
      .map((el) => ({ el, r: el.getBoundingClientRect(), name: (el.getAttribute("aria-label") || el.innerText || el.id || "").trim().slice(0, 24) }));
    const overlaps: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (a.el.closest("header") !== null !== (b.el.closest("header") !== null)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 2) overlaps.push(`${a.name} / ${b.name}`);
      }
    }
    const cut = boxes.filter((b) => b.el instanceof HTMLButtonElement && b.el.scrollWidth > b.el.clientWidth + 2).map((b) => b.name);
    return { overlaps, cut, hscroll: document.documentElement.scrollWidth > innerWidth };
  });
}

const phones = [
  { name: "320x568", width: 320, height: 568 },
  { name: "390x844", width: 390, height: 844 },
];

for (const size of phones) {
  for (const factor of [1.5, 2]) {
    test(`${size.name} at ${factor * 100}% text: every control is reachable and nothing overlaps`, async ({ page }) => {
      await page.setViewportSize(size);
      await prepare(page, "light");
      await startWithMaya(page);
      await zoom(page, factor);
      await theySaid(page, LINE);
      await expect(page.locator('[aria-keyshortcuts="1"]')).toBeAttached();
      await page.waitForTimeout(400);
      expect(await collisions(page), "no overlaps, no cut words").toEqual({ overlaps: [], cut: [], hscroll: false });
      for (const [what, selector] of [
        ["Speak", SPEAK],
        ["the type box", "#composer"],
        ["reply 1", '[aria-keyshortcuts="1"]'],
        ["Listen", 'header button:has-text("Listen")'],
      ] as const) {
        const got = await reach(page, selector);
        expect(got, what + " " + JSON.stringify(got)).toMatchObject({ whole: true, clearOfBar: true, hit: true });
      }
      // The type box shows its whole line, not a cut one.
      const box = await page.locator("#composer").evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
      expect(box.scroll, "the type box is not clipped").toBeLessThanOrEqual(box.client + 1);
      // They said keeps its words (a bare plus is a guess).
      await expect(page.getByRole("button", { name: "They said", exact: true })).toContainText("They said");
      // Their words can all be read: the thread shows them whole, or says there is more (Newest) and scrolls.
      const thread = await page.locator('[aria-label="Conversation lines"]').evaluate((ol) => ({ cut: ol.scrollHeight - ol.clientHeight > 2, h: ol.clientHeight }));
      expect(thread.h, "the thread has room for lines").toBeGreaterThan(90);
      if (thread.cut) await expect(page.getByRole("button", { name: "Newest" })).toBeVisible();
      // The "More replies" cue never lies over the quick reactions.
      const cue = page.getByRole("button", { name: "More replies" });
      if (await cue.isVisible()) {
        const c = (await cue.boundingBox())!;
        for (const name of ["Mm-hmm", "Thank you"]) {
          const r = await page.getByRole("button", { name }).boundingBox();
          if (r) expect(c.y + c.height <= r.y + 1 || c.y >= r.y + r.height - 1 || c.x + c.width <= r.x + 1 || c.x >= r.x + r.width - 1, `${name} is not covered`).toBe(true);
        }
      }
    });
  }
}

test.describe("switch scanning on a small phone", () => {
  for (const size of phones) {
    test(`${size.name}: the Select bar covers nothing and the page reaches Speak`, async ({ page }) => {
      await page.setViewportSize(size);
      await prepare(page, "light");
      await page.addInitScript(() => localStorage.setItem("onbeat:scan-mode", "manual"));
      await page.goto("/");
      await page.getByLabel("What's your name?").fill("Lena");
      for (let i = 0; i < 10; i++) {
        const choice = page.getByRole("radio", { name: "A switch", exact: true });
        if (await choice.isVisible()) await choice.check();
        const finish = page.getByRole("button", { name: "Finish" });
        if (await finish.isVisible()) {
          await finish.click();
          break;
        }
        await page.getByRole("button", { name: "Next", exact: true }).click();
      }
      await expect(page.getByLabel("Type a reply")).toBeVisible();
      await expect(page.locator(".scan-bar")).toBeVisible();
      await page.waitForTimeout(600);
      for (const [what, selector] of [
        ["Speak", SPEAK],
        ["the type box", "#composer"],
        ["They said", 'button:has-text("They said")'],
        ["Words", 'button:has-text("Words")'],
      ] as const) {
        const got = await reach(page, selector);
        expect(got, what + " " + JSON.stringify(got)).toMatchObject({ whole: true, clearOfBar: true, hit: true });
      }
      // The thread keeps room for a line, and the phrase chips are whole (not cut by the bar).
      const room = await page.locator("section.thread").evaluate((el) => el.getBoundingClientRect().height);
      expect(room, "the thread keeps some room").toBeGreaterThan(60);
      expect(await collisions(page)).toMatchObject({ overlaps: [], hscroll: false });
      const bar = (await page.locator(".scan-bar").boundingBox())!;
      for (const chip of await page.locator('[aria-label="Say right away"] button:visible').all()) {
        await chip.scrollIntoViewIfNeeded();
        const r = (await chip.boundingBox())!;
        expect(r.y + r.height, "a phrase chip is whole above the bar").toBeLessThanOrEqual(bar.y + 1);
      }
    });
  }
});

/**
 * At rest (nothing scrolled) no visible button is partly covered by the pinned type row or the Select bar: a chip with only its dashed top showing looks broken.
 * A control may be a scroll away, or wholly under the row, but never half.
 */
async function partlyCovered(page: Page) {
  return page.evaluate(() => {
    const covers = [document.querySelector("[data-tray-composer]"), document.querySelector(".scan-bar")]
      .filter((el): el is Element => el !== null)
      .map((el) => ({ el, r: el.getBoundingClientRect(), pinned: getComputedStyle(el).position === "sticky" || getComputedStyle(el).position === "fixed" }))
      .filter((c) => c.pinned);
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>("button, a[href], textarea, input")) {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(b).visibility === "hidden" || b.closest("[hidden], [inert], .sr-only")) continue;
      // Replies and quick reactions are a list that runs on under the pinned row as the page scrolls; the rest must be whole.
      if (b.closest("#replies ol, .tray-extras")) continue;
      for (const c of covers) {
        if (covers.some((x) => x.el.contains(b))) continue;
        // Only the part on screen counts: a control running off the bottom edge behind the bar is cut by the screen, not half covered.
        const shown = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
        const h = Math.min(r.bottom, innerHeight, c.r.bottom) - Math.max(r.top, c.r.top);
        const w = Math.min(r.right, c.r.right) - Math.max(r.left, c.r.left);
        if (w > 2 && h > 2 && h < shown - 2) out.push(`${(b.getAttribute("aria-label") || b.innerText || b.id).trim().slice(0, 24)} ${Math.round(r.top)}-${Math.round(r.bottom)} under ${c.el.className.toString().includes("scan-bar") ? "Select bar" : "type row"} ${Math.round(c.r.top)}`);
      }
    }
    return out;
  });
}

for (const size of phones) {
  for (const factor of [1, 2]) {
    for (const switchOn of [false, true]) {
      // At 100% text with no switch the screen keeps its older layout (the reply tray scrolls inside itself, with its own fade and More replies cue).
      if (factor === 1 && !switchOn) continue;
      for (const said of [false, true]) {
        test(`${size.name} ${factor * 100}% text, switch ${switchOn ? "on" : "off"}${said ? ", after They said" : ""}: nothing is half under the type row or Select bar at rest`, async ({ page }) => {
          await page.setViewportSize(size);
          await prepare(page, "light");
          if (switchOn) {
            await page.addInitScript(() => localStorage.setItem("onbeat:scan-mode", "manual"));
            await page.goto("/");
            await page.getByLabel("What's your name?").fill("Lena");
            for (let i = 0; i < 10; i++) {
              const choice = page.getByRole("radio", { name: "A switch", exact: true });
              if (await choice.isVisible()) await choice.check();
              const finish = page.getByRole("button", { name: "Finish" });
              if (await finish.isVisible()) {
                await finish.click();
                break;
              }
              await page.getByRole("button", { name: "Next", exact: true }).click();
            }
            await expect(page.locator(".scan-bar")).toBeVisible();
          } else await startWithMaya(page);
          await zoom(page, factor);
          if (said) {
            await theySaid(page, LINE);
            await expect(page.locator('[aria-keyshortcuts="1"]')).toBeAttached();
          }
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(600);
          expect(await partlyCovered(page)).toEqual([]);
        });
      }
    }
  }
}

/** The lit control (the first of a lit group) is whole on screen, clear of the Select bar and the pinned type row, and a tap at its middle reaches it. */
async function litProblems(page: Page, level: "item" | "group") {
  return page.evaluate((lvl) => {
    const lit = document.querySelector<HTMLElement>(`[data-scan="${lvl}"]`);
    if (!lit) return "nothing lit";
    const r = lit.getBoundingClientRect();
    const bar = document.querySelector(".scan-bar")?.getBoundingClientRect();
    const row = document.querySelector("[data-tray-composer]");
    const rr = row && !row.contains(lit) && getComputedStyle(row).position === "sticky" ? row.getBoundingClientRect() : null;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const name = (lit.getAttribute("aria-label") || lit.innerText || lit.id || "").trim().slice(0, 24);
    const problems: string[] = [];
    if (r.top < 0 || r.left < 0 || r.right > innerWidth + 1) problems.push("off screen");
    // A lit group may be taller than the screen: its first choice is what must show; a single control must show whole.
    if (r.bottom > (bar ? bar.top : innerHeight) + 1 && (lvl === "item" || r.top > (bar ? bar.top : innerHeight) - 20)) problems.push("under the Select bar");
    if (rr && r.bottom > rr.top + 1 && r.top < rr.bottom && (lvl === "item" || r.top > rr.top - 20)) problems.push("under the type row");
    if (!hit || !(lit.contains(hit) || hit.contains(lit))) problems.push(`covered by ${hit?.tagName}`);
    return problems.length ? `${name}: ${problems.join(", ")}` : "";
  }, level);
}

for (const size of phones) {
  for (const factor of [1, 2]) {
    test(`${size.name} ${factor * 100}% text, switch on: every stop the highlight lands on is fully visible`, async ({ page }) => {
      await page.setViewportSize(size);
      await prepare(page, "light");
      await page.addInitScript(() => localStorage.setItem("onbeat:scan-mode", "step"));
      await page.goto("/");
      await page.getByLabel("What's your name?").fill("Lena");
      for (let i = 0; i < 10; i++) {
        const choice = page.getByRole("radio", { name: "A switch", exact: true });
        if (await choice.isVisible()) await choice.check();
        const finish = page.getByRole("button", { name: "Finish" });
        if (await finish.isVisible()) {
          await finish.click();
          break;
        }
        await page.getByRole("button", { name: "Next", exact: true }).click();
      }
      await expect(page.locator(".scan-bar")).toBeVisible();
      await zoom(page, factor);
      await page.mouse.move(0, 0);
      const status = page.locator(".scan-bar [role=status]");
      const seen: string[] = [];
      const bad: string[] = [];
      let first = "";
      // Space moves the highlight on (Next). Every stop is checked until it comes round to where it began; a stop with several choices is entered (Enter) and its choices stepped through too.
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Space");
        await page.waitForTimeout(250);
        const now = (await status.textContent())?.trim() ?? "";
        if (i === 0) first = now;
        else if (now === first) break;
        seen.push(now);
        const g = await litProblems(page, "group");
        if (g && g !== "nothing lit") bad.push(`group "${now}": ${g}`);
        const members = await page.locator('[data-scan="group"]').count();
        if (members > 1) {
          await page.keyboard.press("Enter");
          await page.waitForTimeout(250);
          for (let k = 0; k < members + 1; k++) {
            const p = await litProblems(page, "item");
            if (p && p !== "nothing lit") bad.push(`item in "${now}": ${p}`);
            await page.keyboard.press("Space");
            await page.waitForTimeout(250);
          }
          await page.keyboard.press("Escape");
          await page.waitForTimeout(250);
        }
      }
      expect(seen.length, "the highlight visits several stops").toBeGreaterThan(3);
      expect(bad).toEqual([]);
    });
  }
}
