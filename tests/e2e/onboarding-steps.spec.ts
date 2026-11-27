import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { prepare, settle } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Name, About you, both ability screens skipped, voice skipped: on "Who do you talk to, and where?". */
async function toPeople(page: Page) {
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await press(page, "Next");
  await press(page, "Next");
  await press(page, "Skip abilities");
  await press(page, "Skip");
  await expect(page.getByRole("heading", { name: "Who do you talk to, and where?" })).toBeVisible();
}

test("setup saves an allergy, a medicine, a tone and phrase packs, and Your notes shows them", async ({ page }) => {
  await prepare(page);
  await toPeople(page);
  await press(page, "Add a person");
  await page.locator("#person-name").fill("Sam");
  await press(page, "Wife");
  await expect(page.getByLabel("Who they are to you")).toHaveValue("My wife.");
  await press(page, "Add person");
  await press(page, "Next");
  await expect(page.getByRole("heading", { name: "Anything a doctor or pharmacy should know?" })).toBeFocused();
  await page.getByLabel("Allergic to…").fill("penicillin");
  await page.getByLabel("Medicines").fill("Baclofen at night");
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await press(page, "Next");
  await expect(page.getByRole("heading", { name: "Things you say a lot" })).toBeFocused();
  await press(page, "Warm and friendly");
  await press(page, "Physio");
  await page.getByLabel("A phrase you say a lot").fill("Please speak up");
  await press(page, "Add phrase");
  await expect(page.getByText("19 phrases are on.")).toBeVisible();
  await expect(page.getByText(/OnBeat will remember 5 notes and 19 phrases\./)).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await press(page, "Finish");
  await expect(page.getByLabel("Type a reply")).toBeVisible();

  // The phrases are in the quick-phrase row.
  await expect(page.getByRole("button", { name: "Please speak up" })).toBeVisible();

  await press(page, "Priya");
  await page.getByRole("button", { name: "Your notes" }).click();
  await expect(page.getByRole("region", { name: "About you" })).toContainText("I'm allergic to penicillin.");
  await expect(page.getByRole("region", { name: "Routines" })).toContainText("I take Baclofen at night.");
  await expect(page.getByRole("region", { name: "Likes and dislikes" })).toContainText("I like my replies warm and friendly.");
  await expect(page.getByRole("region", { name: "People" })).toContainText("Sam: My wife.");
});

test("Skip on the health step and Start talking now keep working", async ({ page }) => {
  await prepare(page);
  await toPeople(page);
  await press(page, "Next");
  await press(page, "Skip");
  await expect(page.getByRole("heading", { name: "Things you say a lot" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start talking now" })).toHaveCount(0);
  await press(page, "Finish");
  await expect(page.getByLabel("Type a reply")).toBeVisible();
});

test("Start talking now from the health step saves what was typed", async ({ page }) => {
  await prepare(page);
  await toPeople(page);
  await press(page, "Next");
  await page.getByLabel("Allergic to…").fill("nuts");
  await press(page, "Start talking now");
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await press(page, "Priya");
  await page.getByRole("button", { name: "Your notes" }).click();
  await expect(page.getByRole("region", { name: "About you" })).toContainText("I'm allergic to nuts.");
});

for (const fontSize of ["100%", "200%"]) {
  test(`the new steps have no sideways scroll at 320 px (text ${fontSize})`, async ({ page }) => {
    await prepare(page, "dark");
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/");
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), fontSize);
    await page.getByLabel("What's your name?").fill("Priya");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await press(page, "Next");
    await press(page, "Next");
    await press(page, "Skip abilities");
    await press(page, "Skip");
    await press(page, "Add a person");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await press(page, "Next");
    await settle(page);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    await press(page, "Skip");
    await press(page, "Family and friends");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    // Every chip is a comfortable target.
    for (const chip of await page.getByRole("button", { pressed: true }).all()) expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}
