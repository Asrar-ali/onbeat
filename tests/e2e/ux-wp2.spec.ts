import { expect, test } from "@playwright/test";
import { fromMore, prepare, startWithMaya, theySaid } from "./helpers";

const spoken = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.slice());

test("UX-05: replies for the old line cannot be tapped while new ones are made", async ({ page }) => {
  await prepare(page);
  let calls = 0;
  await page.route("**/api/suggest", async (route) => {
    calls += 1;
    if (calls > 1) await new Promise((r) => setTimeout(r, 3000));
    await route.fulfill({
      status: 200,
      contentType: "text/plain",
      headers: { "x-onbeat-provider": "groq" },
      body: '{"reply": "Large, please.", "notes": []}\n{"reply": "Medium, please.", "notes": []}\n{"reactions": ["mm-hmm"]}',
    });
  });
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  const first = page.getByRole("button", { name: "Large, please." });
  await expect(first).toBeEnabled();
  await expect(page.getByText("Replies ready").first()).toBeVisible();
  const before = await first.boundingBox();

  await theySaid(page, "Anything else for you today?");
  await expect(first).toBeDisabled();
  await expect(first).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Getting replies…").first()).toBeVisible();
  await expect(page.getByText("Replies ready")).toHaveCount(0);
  await first.click({ force: true });
  await page.keyboard.press("1");
  expect(await spoken(page)).toEqual([]);
  const during = await first.boundingBox();
  expect(Math.abs((during?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);

  await expect(first).toBeEnabled({ timeout: 8000 });
  await expect(page.getByText("Replies ready").first()).toBeVisible();
});

test("UX-20: the replies do not move when a line starts to speak", async ({ page }) => {
  await prepare(page);
  await page.addInitScript(() => {
    // A line that keeps speaking, so the layout can be measured while it does.
    (window.speechSynthesis as unknown as { speak: (u: SpeechSynthesisUtterance) => void }).speak = (u) => (window as unknown as { __spoken: string[] }).__spoken.push(u.text);
  });
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  const second = page.getByRole("button", { name: "Hi Sam, my usual please." });
  await expect(second).toBeVisible();
  const before = await second.boundingBox();
  await page.getByRole("button", { name: "Large, please." }).click();
  await expect(page.getByRole("button", { name: /^Stop saying: Large/ })).toBeVisible();
  const after = await second.boundingBox();
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
});

for (const [width, height] of [
  [320, 640],
  [390, 844],
] as const) {
  test(`UX-18: Speak and every floor line are reachable at ${width}x${height}`, async ({ page }) => {
    await prepare(page);
    await page.setViewportSize({ width, height });
    await startWithMaya(page);
    await theySaid(page, "What size would you like?");
    await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeInViewport({ ratio: 1 });
    // One row: the hold line and More. More opens the others in place (Mm-hmm is a reaction too, so it is not twice).
    await page.getByRole("button", { name: "More phrases" }).click();
    for (const name of ["Ha!", "Wait, I have more.", "Please wait, I'm typing.", "Going back to what you said."]) {
      const chip = page.getByRole("group", { name: "Say right away" }).getByRole("button", { name });
      // The tray scrolls inside itself on a short phone, with the type row kept at its bottom edge.
      await chip.scrollIntoViewIfNeeded();
      await expect(chip).toBeInViewport({ ratio: 1 });
      const box = await chip.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("UX-33: reply cards use the width and the longest default reply fits in two lines at 390", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  const card = page.getByRole("button", { name: "Hi Sam, my usual please." });
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  const list = await page.locator("#replies ol").boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(list!.width - 1);
  expect(list!.width).toBeGreaterThan(330);
  expect(box!.height).toBeLessThanOrEqual(64 + 40);
});

test("UX-34: from 1024 px the thread and the tray sit side by side", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  const list = await page.getByRole("list", { name: "Conversation lines" }).boundingBox();
  const tray = await page.locator(".tray").boundingBox();
  expect(list!.x + list!.width).toBeLessThanOrEqual(tray!.x + 1);
  expect(tray!.width).toBeLessThanOrEqual(521);
  expect(list!.width).toBeGreaterThan(tray!.width);
});

test("UX-17: offline, a banner says what still works", async ({ page, context }) => {
  await prepare(page);
  await startWithMaya(page);
  await context.setOffline(true);
  // The banner is in the page; the screen-reader copy of it is outside `main`.
  const banner = page.locator("main").getByText("No internet. Scripts, words and Emergency still work.");
  await expect(banner).toBeVisible();
  await context.setOffline(false);
  await expect(banner).toHaveCount(0);
});

test("WP4 wiring: the sharing bar shows while sharing, and the link carries the sharer's name", async ({ page }) => {
  const part = () => 1 + Math.floor(Math.random() * 253);
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.${part()}.${part()}.${part()}` });
  await prepare(page);
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Add a person" }).click();
  await page.locator("#person-name").fill("Sam");
  await page.getByLabel("Who they are to you").fill("my barista");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Replies" })).toBeAttached();
  await expect(page.getByRole("region", { name: "Sharing" })).toHaveCount(0);
  await fromMore(page, "Share on their phone");
  const sheet = page.getByRole("dialog", { name: "Share on their phone" });
  await sheet.getByRole("button", { name: "Start sharing" }).click();
  const link = await sheet.getByLabel("Link for their phone").inputValue();
  expect(link).toContain("&n=Priya");
  await sheet.getByRole("button", { name: "Done, back to talking" }).click();
  const bar = page.getByRole("region", { name: "Sharing" });
  await expect(bar).toContainText("can see your words.");
  await bar.getByRole("button", { name: "Pause sharing" }).click();
  await expect(bar).toContainText("Sharing paused.");
  await bar.getByRole("button", { name: "Stop sharing" }).click();
  await bar.getByRole("button", { name: "Yes, stop" }).click();
  await expect(bar).toHaveCount(0);
});
