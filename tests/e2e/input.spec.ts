import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, settle, theySaid, openMore } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Sets up a profile whose abilities are the radio choices given, then gets past the energy question. */
async function setUpWith(page: Page, abilities: string[], storage: Record<string, string> = {}) {
  // No pause after a select, so these specs can press keys back to back; the pause itself has its own spec below.
  await page.addInitScript((entries) => Object.entries(entries).forEach(([k, v]) => localStorage.setItem(k, v)), { "onbeat:select-debounce-ms": "0", ...storage });
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  // The abilities come over two screens: press and type, then talk, hear and see. Choose each where it is asked.
  const choose = async () => {
    for (const name of abilities) {
      const radio = page.getByRole("radio", { name, exact: true });
      if (await radio.isVisible()) await radio.check();
    }
  };
  await choose();
  await page.getByRole("button", { name: "Next" }).click();
  await choose();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  // These specs start from no phrases, so the scan starts at the floor lines: turn the starter packs off.
  await page.getByRole("button", { name: "Everyday", exact: true }).click();
  await page.getByRole("button", { name: "Doctor", exact: true }).click();
  await page.getByRole("button", { name: "Pharmacy", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  const question = page.getByRole("group", { name: "How is your energy today?" });
  if (await question.isVisible()) await question.getByRole("button", { name: "Skip" }).click();
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
const where = (page: Page) => page.getByRole("group", { name: "Switch controls" }).getByRole("status");

test.describe("switch scanning", () => {
  test("step scan: Space moves, Enter selects, Escape backs out", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step" });
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    await expect(where(page)).toHaveText("Replies");

    await page.keyboard.press("Enter");
    await expect(where(page)).toHaveText("Large, please.");
    await page.keyboard.press("Space");
    await expect(where(page)).toHaveText("What sizes do you have?");
    await page.keyboard.press("Escape");
    await expect(where(page)).toHaveText("Replies");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await page.keyboard.press("Enter");
    await expect.poll(() => spoken(page)).toContain("What sizes do you have?");
  });

  test("step scan reaches the quick lines, the type row and the menu", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step" });
    // No replies yet, so scanning starts at the floor lines, and the emergency button comes last.
    await expect(where(page)).toHaveText("Quick phrases");
    for (const group of ["Words", /^Top bar: /]) {
      await page.keyboard.press("Space");
      await expect(where(page)).toHaveText(group);
    }
    // Into the top bar, on to the Menu button and open it; then on to the Settings button.
    await page.keyboard.press("Enter");
    for (let i = 0; i < 12 && (await where(page).textContent()) !== "Menu"; i++) await page.getByRole("button", { name: "Next" }).click();
    await expect(where(page)).toHaveText("Menu");
    // Select opens the menu; its first control is highlighted.
    await page.getByRole("button", { name: "Select", exact: true }).click();
    for (let i = 0; i < 12 && (await where(page).textContent()) !== "Settings"; i++) await page.getByRole("button", { name: "Next" }).click();
    await expect(where(page)).toHaveText("Settings");
    await page.getByRole("button", { name: "Select", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    // The panel is scanned on its own, so a switch can use it, and the bar is inside it, where it can be pressed.
    const panel = page.getByRole("dialog", { name: "Settings" });
    await expect(panel.getByRole("group", { name: "Switch controls" })).toBeVisible();
    // There is no group to choose first in a panel: the highlight starts on its first control.
    await expect(where(page)).toHaveText("Close settings");
    for (let i = 0; i < 40 && (await where(page).textContent()) !== "Close settings"; i++) await panel.getByRole("button", { name: "Next" }).click();
    await expect(where(page)).toHaveText("Close settings");
    await panel.getByRole("button", { name: "Select", exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(where(page)).toHaveText("Quick phrases");
  });

  test("a bounce of the switch inside the 250 ms pause is one press", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step", "onbeat:select-debounce-ms": "250" });
    await expect(where(page)).toHaveText("Quick phrases");
    // Two selects at once: the group is entered, and the bounce does not choose its first line.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    expect(await spoken(page)).toEqual([]);
    // A select after the pause counts.
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await spoken(page)).length).toBe(1);
  });

  test("auto scan moves by itself and any key selects", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["A switch"], { "onbeat:scan-ms": "3000" });
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    await expect(where(page)).toHaveText("Quick phrases", { timeout: 8000 });
    await page.keyboard.press("x");
    await expect(where(page)).toHaveText("Please wait, I'm typing.");
    await page.keyboard.press("x");
    await expect.poll(() => spoken(page)).toContain("Please wait, I'm typing.");
  });

  test("a click on the Select area works for someone who cannot press a key", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step" });
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    const select = page.getByRole("button", { name: "Select", exact: true });
    const box = await select.boundingBox();
    expect(box && box.height >= 72 && box.width >= 72).toBe(true);
    await select.click();
    await select.click();
    await expect.poll(() => spoken(page)).toContain("Large, please.");
  });

  test("the scanning screen passes axe and leaves the bar clear of the tray", async ({ page }) => {
    await prepare(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step" });
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    await page.keyboard.press("Enter");
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    const bar = await page.getByRole("group", { name: "Switch controls" }).boundingBox();
    const tray = await page.locator(".tray").boundingBox();
    expect(bar && tray && tray.y + tray.height <= bar.y + 1, `tray ${JSON.stringify(tray)} runs under the bar ${JSON.stringify(bar)}`).toBe(true);
  });
});

test.describe("dwell", () => {
  test("holding the pointer on a reply for 800 ms speaks it; moving away cancels", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["Hovering or looking (dwell)"]);
    await theySaid(page, "What size?");
    // Out of the way, so nothing the pointer was left over gets held on.
    await page.mouse.move(5, 5);
    const first = page.getByRole("button", { name: "Large, please." });
    const second = page.getByRole("button", { name: "What sizes do you have?" });
    await expect(first).toBeVisible();
    await first.hover();
    await page.waitForTimeout(300);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1200);
    expect(await spoken(page)).toEqual([]);
    await second.hover();
    await expect.poll(() => spoken(page), { timeout: 3000 }).toEqual(["What sizes do you have?"]);
    // Once per visit: staying put does not say it again.
    await page.waitForTimeout(1500);
    expect(await spoken(page)).toEqual(["What sizes do you have?"]);
  });
});

test.describe("one hand and big targets", () => {
  /** A long but ordinary reply, and how many lines its text takes (the card's text is 32 px a line). */
const LONG_REPLY = "Yes, I would like the medium size, please.";
const answerWith = (page: import("@playwright/test").Page, text: string) =>
  page.route("**/api/suggest", (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", headers: { "x-onbeat-provider": "groq" }, body: `{"reply": ${JSON.stringify(text)}, "notes": []}
{"reactions": ["mm-hmm", "thanks"]}` }),
  );
const linesOf = async (page: import("@playwright/test").Page, text: string) =>
  Math.round((await page.getByRole("button", { name: text }).getByText(text).evaluate((el) => el.getBoundingClientRect().height)) / 32);

test("the right hand: Speak is in the right half and the replies are in the right 75% at 375 px", async ({ page }) => {
    await prepare(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await setUpWith(page, ["Right hand only"]);
    await theySaid(page, "What size?");
    const reply = page.getByRole("button", { name: "Large, please." });
    await expect(reply).toBeVisible();
    // The right half of the page, which is a little narrower than the window where a scroll bar keeps its room.
    const tray = (await page.locator(".tray").boundingBox())!;
    const middle = tray.x + tray.width / 2;
    const speak = await page.getByRole("button", { name: "Speak", exact: true }).boundingBox();
    expect(speak && speak.x >= middle - 1 && speak.x + speak.width <= tray.x + tray.width, JSON.stringify({ speak, tray })).toBe(true);
    // The reply cards take three quarters of the width, on the side of the hand.
    const box = await reply.boundingBox();
    expect(box && box.x >= tray.x + tray.width / 4 - 1 && box.x + box.width <= tray.x + tray.width + 1, JSON.stringify({ box, tray })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  });

  test("the left hand mirrors it, and a long reply takes at most 3 lines at 390 px", async ({ page }) => {
    await prepare(page);
    await answerWith(page, LONG_REPLY);
    await page.setViewportSize({ width: 390, height: 844 });
    await setUpWith(page, ["Left hand only"]);
    await theySaid(page, "What size?");
    const reply = page.getByRole("button", { name: LONG_REPLY });
    await expect(reply).toBeVisible();
    const tray = (await page.locator(".tray").boundingBox())!;
    const speak = await page.getByRole("button", { name: "Speak", exact: true }).boundingBox();
    expect(speak && speak.x >= tray.x && speak.x + speak.width <= tray.x + tray.width / 2 + 1, JSON.stringify({ speak, tray })).toBe(true);
    const box = await reply.boundingBox();
    expect(box && box.x >= tray.x && box.x + box.width <= tray.x + (tray.width * 3) / 4 + 1, JSON.stringify({ box, tray })).toBe(true);
    expect(await linesOf(page, LONG_REPLY)).toBeLessThanOrEqual(3);
  });

  test("with two hands a long reply takes at most 2 lines at 390 px", async ({ page }) => {
    await prepare(page);
    await answerWith(page, LONG_REPLY);
    await page.setViewportSize({ width: 390, height: 844 });
    await setUpWith(page, []);
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: LONG_REPLY })).toBeVisible();
    expect(await linesOf(page, LONG_REPLY)).toBeLessThanOrEqual(2);
  });

  test("two hands and touch keep the usual layout and sizes", async ({ page }) => {
    await prepare(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await setUpWith(page, []);
    await theySaid(page, "What size?");
    const reply = await page.getByRole("button", { name: "Large, please." }).boundingBox();
    expect(reply && reply.x < 20 && reply.width > 300, JSON.stringify(reply)).toBe(true);
    await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveCount(0);
  });

  test("key-word readers get 72 px targets", async ({ page }) => {
    await prepare(page);
    await setUpWith(page, ["Only key words"]);
    await theySaid(page, "What size?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    for (const name of ["Speak", "Settings", "Large, please."]) {
      const box = await page.getByRole("button", { name, exact: true }).boundingBox();
      expect(box && box.width >= 72 && box.height >= 72, `${name} ${JSON.stringify(box)}`).toBe(true);
    }
  });
});

test.describe("Did you mean", () => {
  test("a tap on the edge between two quick lines asks first, and Neither does nothing", async ({ page }) => {
    await prepare(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await setUpWith(page, ["Only key words"]);
    const first = page.getByRole("button", { name: "Please wait, I'm typing.", exact: true });
    await expect(first).toBeVisible();
    // A tap within 700 ms of the screen moving is taken as it landed, so let the first load settle.
    await page.waitForTimeout(900);
    const box = (await first.boundingBox())!;
    await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2);
    const question = page.getByRole("alertdialog", { name: "Did you mean?" });
    await expect(question).toBeVisible();
    await expect(question).toContainText("Did you mean");
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    expect(await spoken(page)).toEqual([]);
    await question.getByRole("button", { name: "Neither" }).click();
    await expect(question).toBeHidden();
    expect(await spoken(page)).toEqual([]);
    // Right in the middle there is no doubt, so it says the line.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => spoken(page)).toEqual(["Please wait, I'm typing."]);
  });
});

test("settings show scan speed and mode for a switch, and dwell time for dwell", async ({ page }) => {
  await prepare(page);
  await setUpWith(page, ["A switch"], { "onbeat:scan-mode": "step" });
  await page.getByRole("button", { name: "Settings" }).click();
  await openMore(page);
  const panel = page.getByRole("dialog", { name: "Settings" });
  await expect(panel.getByRole("radio", { name: "One press at a time" })).toBeChecked();
  await panel.getByRole("radio", { name: "Moves by itself" }).check();
  await expect(panel.getByRole("slider", { name: /Scan speed/ })).toBeVisible();
  await panel.getByRole("radio", { name: "Hovering or looking (dwell)" }).check();
  await expect(panel.getByRole("slider", { name: /Dwell time/ })).toBeVisible();
  await expect(panel.getByRole("slider", { name: /Scan speed/ })).toHaveCount(0);
});
