import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectTappable, prepare, settle, startWithMaya, theySaid } from "./helpers";

const spoken = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test("pick a few words, make sentences, tap one to say it", async ({ page }) => {
  await prepare(page);
  let asked: { keywords: string[]; lastPartnerLine?: string; mode: string } | null = null;
  await page.route("**/api/keywords", (route) => {
    asked = route.request().postDataJSON();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sentences: ["I would like some tea.", "Tea, please."] }) });
  });
  await startWithMaya(page);
  await theySaid(page, "What would you like to drink?");

  const toggle = page.getByRole("button", { name: "Words", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  const group = page.getByRole("group", { name: "Your words" });
  await group.getByRole("button", { name: "drink", exact: true }).click();
  await group.getByRole("textbox", { name: "Type a word" }).fill("tea");
  await group.getByRole("button", { name: "Add word" }).click();
  await expect(group.getByRole("button", { name: "tea", exact: true })).toHaveAttribute("aria-pressed", "true");

  await group.getByRole("button", { name: "Make sentences" }).click();
  const sentence = group.getByRole("list", { name: "Sentences" }).getByRole("button", { name: "I would like some tea." });
  await expect(sentence).toBeVisible();
  expect(asked).toMatchObject({ keywords: ["drink", "tea"], lastPartnerLine: "What would you like to drink?", mode: "full" });

  await settle(page);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);

  // Chips, then Make sentences and Speak (pinned, so before the sentences for keyboard and scanning), then the sentences.
  const names = await group.getByRole("button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.textContent?.trim()));
  expect(names.indexOf("tea")).toBeLessThan(names.indexOf("I would like some tea."));
  expect(names.indexOf("Speak my words")).toBeLessThan(names.indexOf("I would like some tea."));

  await expectTappable(sentence);
  await sentence.click();
  await expect.poll(() => spoken(page)).toContain("I would like some tea.");
});

test("when no sentence can be made, the words are offered as they are", async ({ page }) => {
  await prepare(page);
  await page.route("**/api/keywords", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }));
  await startWithMaya(page);
  await page.getByRole("button", { name: "Words", exact: true }).click();
  const group = page.getByRole("group", { name: "Your words" });
  await group.getByRole("button", { name: "pain", exact: true }).click();
  await group.getByRole("button", { name: "water", exact: true }).click();
  await group.getByRole("button", { name: "Make sentences" }).click();
  await expect(group.getByText("Could not make sentences now. You can say your words as they are.")).toBeVisible();
  await group.getByRole("list", { name: "Sentences" }).getByRole("button", { name: "pain, water" }).click();
  await expect.poll(() => spoken(page)).toContain("pain, water");
});

test("a phone shows the picker without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await expect(page.getByRole("group", { name: "Your words" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// The real route through the proxy, with whatever model is set up (local Ollama here). A model's
// wording can't be fixed, so this checks what must hold for any answer.
test("the real route only returns sentences that keep to the person's words", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Words", exact: true }).click();
  const group = page.getByRole("group", { name: "Your words" });
  await group.getByRole("button", { name: "pain", exact: true }).click();
  await group.getByRole("textbox", { name: "Type a word" }).fill("left arm");
  await group.getByRole("button", { name: "Add word" }).click();
  await group.getByRole("textbox", { name: "Type a word" }).fill("night");
  await group.getByRole("button", { name: "Add word" }).click();
  const [response] = await Promise.all([
    page.waitForResponse("**/api/keywords", { timeout: 100_000 }),
    group.getByRole("button", { name: "Make sentences" }).click(),
  ]);
  expect([200, 503]).toContain(response.status());
  if (response.status() === 200) {
    const { sentences } = (await response.json()) as { sentences: string[] };
    expect(sentences.length).toBeLessThanOrEqual(3);
    for (const s of sentences) {
      expect(s.split(/\s+/).length).toBeLessThanOrEqual(25);
      expect(s).not.toMatch(/\d|\b(?:not|no|never)\b|n't/i);
    }
  }
  // Either way there is something to say.
  await expect(group.getByRole("list", { name: "Sentences" }).getByRole("button").first()).toBeVisible();
});
