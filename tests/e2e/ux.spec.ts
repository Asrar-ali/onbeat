import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectThreadAboveTray, installFakeHearing, listen, prepare, settle, startWithMaya, theySaid, openMore } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const THEMES = [undefined, "dark", "contrast"] as const;
const POLITE = ["Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said."];
const CASUAL = ["Hold on, typing.", "Mm-hmm.", "Ha!", "Wait, more coming.", "Back to that."];

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
const bar = (page: Page) => page.getByRole("group", { name: "Say right away" });
/** One row of the hold line and More; More opens the rest in place (UX2-F21). */
const more = (page: Page) => bar(page).getByRole("button", { name: /^(More|Fewer) phrases$/ });

for (const theme of THEMES) {
  test(`floor bar items are keyboard reachable, at least 48 px, and axe-clean (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    // Theme colours fade for 150 ms; axe must not sample mid-fade.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startWithMaya(page);
    await theySaid(page, "What size would you like?");
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();

    const buttons = bar(page).getByRole("button");
    // Closed: the hold line and More, nothing else to tab through or to scan.
    await expect(buttons).toHaveText([POLITE[0], "More"]);
    for (const button of await buttons.all()) {
      const box = (await button.boundingBox())!;
      expect(box.height, await button.innerText()).toBeGreaterThanOrEqual(48);
    }
    // From the last reply, Tab goes to the hold line, then More, then "They said".
    await page.getByRole("button", { name: "What sizes do you have?" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: POLITE[0], exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(more(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "They said", exact: true })).toBeFocused();

    // Open: all five lines, in order, each at least 48 px and reachable by Tab, with Fewer last.
    await more(page).focus();
    await page.keyboard.press("Enter");
    await expect(more(page)).toHaveAttribute("aria-expanded", "true");
    // "Mm-hmm." is also a quick reaction once replies are in, so it is not shown twice.
    const opened = POLITE.filter((line) => line !== "Mm-hmm.");
    await expect(buttons).toHaveText([...opened, "Fewer"]);
    for (const button of await buttons.all()) {
      const box = (await button.boundingBox())!;
      expect(box.height, await button.innerText()).toBeGreaterThanOrEqual(48);
    }
    await page.getByRole("button", { name: "What sizes do you have?" }).focus();
    for (const line of opened) {
      await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name: line, exact: true })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(more(page)).toBeFocused();

    // Enter on one says it at once and adds it to the thread as the user's line.
    await page.getByRole("button", { name: "Ha!", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => spoken(page)).toContain("Ha!");
    await expect(page.getByRole("list", { name: "Conversation lines" }).getByRole("listitem").last()).toContainText("Ha!");

    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  });
}

test("the floor bar is on screen before anyone has spoken, and Settings changes its tone", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await expect(bar(page).getByRole("button")).toHaveText([POLITE[0], "More"]);
  await more(page).click();
  await expect(bar(page).getByRole("button")).toHaveText([...POLITE, "Fewer"]);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await page.getByRole("radio", { name: "Casual" }).check();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(bar(page).getByRole("button")).toHaveText([...CASUAL, "Fewer"]);
  await bar(page).getByRole("button", { name: "Hold on, typing." }).click();
  await expect.poll(() => spoken(page)).toEqual(["Hold on, typing."]);
  // Kept after a reload.
  await page.reload();
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  // Closed again after a reload: the hold line (in the chosen tone) and More.
  await expect(bar(page).getByRole("button")).toHaveText([CASUAL[0], "More"]);
  await more(page).click();
  await expect(bar(page).getByRole("button")).toHaveText([...CASUAL, "Fewer"]);
});

test("on a phone the floor bar is one row that stays while typing, and opened it wraps inside the width with every item reachable by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  await page.getByLabel("Type a reply").focus();
  // The reactions and phrases step aside while typing; the floor bar is what you need then.
  await expect(bar(page)).toBeVisible();
  const closed = await Promise.all((await bar(page).getByRole("button").all()).map((b) => b.boundingBox()));
  expect(new Set(closed.map((b) => Math.round(b!.y))).size, "one row when closed").toBe(1);
  for (const b of closed) expect(b!.x >= 0 && b!.x + b!.width <= 390).toBe(true);
  await more(page).click();
  const boxes = await Promise.all((await bar(page).getByRole("button").all()).map((b) => b.boundingBox()));
  // Wrapped (UX-18), never a row that scrolls sideways: all inside the width.
  expect(new Set(boxes.map((b) => Math.round(b!.y))).size, "three rows at most").toBeLessThanOrEqual(3);
  for (const b of boxes) expect(b!.x >= 0 && b!.x + b!.width <= 390).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // The last item scrolls into view when it takes focus.
  await page.getByRole("button", { name: "Going back to what you said." }).focus();
  await expect(page.getByRole("button", { name: "Going back to what you said." })).toBeInViewport({ ratio: 1 });
});

test("auto-hold says the hold line once while the other person talks and the user types", async ({ page }) => {
  await prepare(page);
  await installFakeHearing(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await page.getByRole("checkbox", { name: "Auto-hold when I start typing" }).check();
  await page.getByRole("button", { name: "Close settings" }).click();
  await listen(page);
  await page.evaluate(() => (window as unknown as { __hear: (e: string, v: unknown) => void }).__hear("partial", "What size would you"));
  await page.getByLabel("Type a reply").pressSequentially("Large, pl");
  await expect.poll(() => spoken(page)).toEqual(["Please wait, I'm typing."]);
});

test("caption size scales the thread's text", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  await page.getByLabel("Type a reply").fill("Large, please.");
  await page.keyboard.press("Enter");
  const theirs = page.getByRole("list", { name: "Conversation lines" }).getByText("What size would you like?");
  const yours = page.getByRole("list", { name: "Conversation lines" }).getByText("Large, please.");
  const size = async (line: typeof theirs) => parseFloat(await line.evaluate((el) => getComputedStyle(el).fontSize));
  const [theirsMedium, yoursMedium] = [await size(theirs), await size(yours)];
  expect(yoursMedium).toBe(20);
  for (const [label, scale] of [
    ["Small", 0.875],
    ["Large", 1.25],
    ["Extra large", 1.5],
  ] as const) {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("radio", { name: label, exact: true }).check();
    await page.getByRole("button", { name: "Close settings" }).click();
    expect(await size(theirs), label).toBeCloseTo(theirsMedium * scale, 1);
    expect(await size(yours), label).toBeCloseTo(yoursMedium * scale, 1);
  }
});

for (const theme of THEMES) {
  test(`first Listen shows the privacy sheet once (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installFakeHearing(page);
    await startWithMaya(page);

    await page.getByRole("button", { name: "Listen" }).click();
    const sheet = page.getByRole("dialog", { name: "Before you listen" });
    await expect(sheet).toBeVisible();
    // Nothing is heard and nothing is saved yet; both choices start off.
    await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeHidden();
    await expect(sheet.getByRole("checkbox", { name: "Clearer captions" })).not.toBeChecked();
    await expect(sheet.getByRole("checkbox", { name: "Suggest notes from my conversations" })).not.toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem("onbeat:privacy-asked"))).toBeNull();
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);

    await sheet.getByRole("button", { name: "Save and listen" }).click();
    await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeVisible();
    await expect(page.getByText(/^Captions use (a caption service|ElevenLabs|Deepgram)$/)).toHaveCount(0);

    // Not asked again: stop and start, then reload and start again.
    await page.getByRole("button", { name: "Listen" }).click();
    await page.getByRole("button", { name: "Listen" }).click();
    await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await page.reload();
    await page.getByRole("button", { name: "Try a demo first" }).click();
    await page.getByRole("button", { name: /^Maya/ }).click();
    await page.getByRole("button", { name: "Listen" }).click();
    await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Before you listen" })).toHaveCount(0);
  });
}

test("the privacy sheet preselects what was saved, and closing it changes nothing", async ({ page }) => {
  await prepare(page);
  await installFakeHearing(page);
  await page.addInitScript(() => {
    // An existing user: Clearer captions saved on by an earlier version.
    if (!localStorage.getItem("onbeat:seeded")) {
      localStorage.setItem("onbeat:cloud-captions", "on");
      localStorage.setItem("onbeat:seeded", "yes");
    }
  });
  await startWithMaya(page);
  await page.getByRole("button", { name: "Listen" }).click();
  const sheet = page.getByRole("dialog", { name: "Before you listen" });
  await expect(sheet.getByRole("checkbox", { name: "Clearer captions" })).toBeChecked();
  await sheet.getByRole("checkbox", { name: "Clearer captions" }).uncheck();
  await sheet.getByRole("button", { name: "Close privacy choices" }).click();
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("onbeat:cloud-captions"))).toBe("on");
  expect(await page.evaluate(() => localStorage.getItem("onbeat:privacy-asked"))).toBeNull();
  await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeHidden();
  // Focus is back on the button that opened it.
  await expect(page.getByRole("button", { name: "Listen" })).toBeFocused();
});

for (const theme of THEMES) {
  test(`listening with Clearer captions says which service the captions use, and off the record takes it away (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installFakeHearing(page);
    await startWithMaya(page);
    await listen(page, { cloudCaptions: true });
    await expect(page.getByText(/^Captions use (a caption service|ElevenLabs|Deepgram)$/)).toBeVisible();
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);

    const offTheRecord = page.getByRole("button", { name: "Off the record" });
    await expect(offTheRecord).toHaveAttribute("aria-pressed", "false");
    await offTheRecord.click();
    await expect(offTheRecord).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/^Captions use (a caption service|ElevenLabs|Deepgram)$/)).toHaveCount(0);
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);

    await offTheRecord.click();
    await expect(page.getByText(/^Captions use (a caption service|ElevenLabs|Deepgram)$/)).toBeVisible();
  });
}

test("on a phone Off the record is in the Where and who sheet, and shows under its chip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: /^Where and who/ }).click();
  const sheet = page.getByRole("dialog", { name: "Where and who" });
  await sheet.getByRole("checkbox", { name: "Off the record" }).check();
  await sheet.getByRole("button", { name: "Done" }).click();
  // The line under the chip; the announcement is a second, screen-reader-only copy.
  await expect(page.getByRole("banner").getByText("Off the record. No notes are suggested and captions stay on this device.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Where and who.*off the record$/ })).toBeVisible();
  await settle(page);
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
});

for (const theme of THEMES) {
  test(`Settings, with its What leaves this device section, passes axe (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startWithMaya(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await openMore(page);
    await page.getByRole("button", { name: "Show what leaves this device" }).click();
    await expect(page.getByRole("region", { name: "What leaves this device" })).toBeVisible();
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  });
}

test("on a short screen the thread stays readable and the reply panel scrolls on its own", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 550 });
  await prepare(page);
  await startWithMaya(page);
  const lines = ["What size would you like?", "Anything to eat with it?", "That will be six dollars."];
  const composer = page.getByLabel("Type a reply");
  for (const [i, line] of lines.entries()) {
    await theySaid(page, line);
    await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
    await composer.fill(`Reply number ${i + 1}`);
    await composer.press("Enter");
    await expect(page.getByRole("list", { name: "Conversation lines" }).getByRole("listitem").last()).toContainText(`Reply number ${i + 1}`);
  }
  const thread = page.getByRole("list", { name: "Conversation lines" });
  await expect(thread.getByRole("listitem").filter({ hasText: lines[2] })).toBeInViewport({ ratio: 1 });
  await expectThreadAboveTray(page);
  // The thread keeps at least 30% of the screen; the panel under it scrolls inside itself.
  const section = await page.locator("section[aria-labelledby='conversation-heading']").boundingBox();
  expect(section!.height).toBeGreaterThanOrEqual(550 * 0.3 - 1);
  const tray = page.locator(".tray");
  expect(await tray.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  expect(await tray.evaluate((el) => el.scrollHeight > el.clientHeight), "the panel scrolls inside itself").toBe(true);
  expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(550 * 0.6 + 1);
});

test("a reload brings the conversation, place and person back, and New conversation clears them", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await page.getByLabel("Place").selectOption("m-home");
  await theySaid(page, "Is that for here?");
  // The save waits a moment; a reload right after still keeps the line.
  await page.reload();
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  await expect(page.getByRole("list", { name: "Conversation lines" })).toContainText("Is that for here?");
  await expect(page.getByLabel("Place")).toHaveValue("m-home");

  await page.getByRole("button", { name: "New conversation" }).click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  await expect(page.getByText("Ready when you are")).toBeVisible();
  await expect(page.getByText("Is that for here?")).toHaveCount(0);
});
