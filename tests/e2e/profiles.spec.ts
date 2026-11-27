import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, theySaid, settle, openMore } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function setUp(page: Page, name: string, withSam = true) {
  await page.getByLabel("What's your name?").fill(name);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  if (withSam) {
    await page.getByRole("button", { name: "Add a person" }).click();
    await page.locator("#person-name").fill("Sam");
    await page.getByLabel("Who they are to you").fill("my barista");
    await page.getByRole("button", { name: "Add person" }).click();
  }
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
}

/** The same browser on the next day: the once-a-day question applies again (it waits on a profile's first day). */
async function nextDay(page: Page) {
  await page.clock.setFixedTime(new Date(Date.now() + 36 * 60 * 60 * 1000));
  await page.reload();
}

const menu = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("first visit sets up a profile that is still there after a reload", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await setUp(page, "Priya");
  await expect(page.getByLabel("Talking with")).toContainText("Sam");
  await page.reload();
  await expect(menu(page, "Priya")).toBeVisible();
  await expect(page.getByLabel("Talking with")).toContainText("Sam");
});

test("replies use the new profile's notes", async ({ page }) => {
  await prepare(page);
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/suggest")) bodies.push(r.postData() ?? "");
  });
  await page.goto("/");
  await setUp(page, "Priya");
  await theySaid(page, "How do you talk to people?");
  await expect(page.locator("#replies").getByText("Replies ready")).toBeVisible();
  expect(bodies.at(-1)).toContain("I'm Priya. I type to talk. I can hear fine.");
});

test("a demo leaves no profile behind", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  // The demo badge in the top bar.
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("What's your name?")).toBeVisible();
});

test("two profiles, switching, and deleting back to setup", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await setUp(page, "Priya");
  await menu(page, "Priya").click();
  await page.getByRole("button", { name: "New profile" }).click();
  await setUp(page, "Tom", false);
  await expect(menu(page, "Tom")).toBeVisible();
  await expect(page.getByLabel("Talking with")).not.toContainText("Sam");
  await menu(page, "Tom").click();
  await page.getByRole("button", { name: "Switch to Priya" }).click();
  await expect(page.getByLabel("Talking with")).toContainText("Sam");
  for (const name of ["Priya", "Tom"]) {
    await menu(page, name).click();
    await page.getByRole("button", { name: "Delete this profile" }).click();
    await page.getByRole("button", { name: `Delete ${name}` }).click();
  }
  await expect(page.getByLabel("What's your name?")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("What's your name?")).toBeVisible();
});

test("export then import makes a second copy", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await setUp(page, "Priya");
  await menu(page, "Priya").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export this profile" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^onbeat-priya-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  await menu(page, "Priya").click();
  await page.getByLabel("Import a profile").setInputFiles(path);
  await expect(menu(page, "Priya (2)")).toBeVisible();
  await expect(page.getByLabel("Talking with")).toContainText("Sam");
});

test("a file that isn't an export is refused", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await page.getByLabel("Have an OnBeat export? Import it").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.locator("#main").getByText("That file isn't an OnBeat profile export, so nothing was imported.")).toBeVisible();
  await expect(page.getByLabel("What's your name?")).toBeVisible();
});

test("notes from a document are reviewed before saving", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await setUp(page, "Priya");
  await menu(page, "Priya").click();
  await page.getByRole("button", { name: "Your notes" }).click();
  await page.getByRole("button", { name: "Add notes from a document" }).click();
  await page.getByLabel(/Choose a document/).setInputFiles({ name: "me.txt", mimeType: "text/plain", buffer: Buffer.from("I love chess.") });
  // Nothing is ticked to begin with (UX-02): Keep waits for a tick.
  await expect(page.getByRole("button", { name: "Keep 0 notes" })).toBeDisabled();
  await page.getByLabel("I love chess.", { exact: true }).check();
  await page.getByRole("button", { name: "Keep 1 note" }).click();
  await expect(page.getByRole("region", { name: "Likes and dislikes" })).toContainText("I love chess.");
  await expect(page.getByRole("region", { name: "About you" })).not.toContainText("I play online");
});

for (const theme of [undefined, "dark", "contrast"]) {
  test(`setup, menu and notes pass axe (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    await setUp(page, "Priya");
    await menu(page, "Priya").click();
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "Your notes" }).click();
    await page.getByRole("button", { name: "Add notes from a document" }).click();
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  });
}

for (const fontSize of ["100%", "200%"]) {
  test(`setup, menu and notes have no sideways scroll at 320 px (text ${fontSize})`, async ({ page }) => {
    await prepare(page);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/");
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), fontSize);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await setUp(page, "Priya");
    await menu(page, "Priya").click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Your notes" }).click();
    await page.getByRole("button", { name: "Edit: Sam: my barista" }).click();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}

test("abilities are asked in setup and kept after a reload; the energy question comes once", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "How do you use your phone or computer?" })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await page.getByRole("radio", { name: "Left hand only" }).check();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "How do you talk, hear and see?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "I can't use my voice (I type or pick)" })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();

  // Not on the first day: the first spoken line comes before any question.
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  const question = page.getByRole("group", { name: "How is your energy today?" });
  await expect(question).toBeHidden();
  await nextDay(page);
  await expect(question).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  await question.getByRole("button", { name: "Low" }).click();
  await expect(question).toBeHidden();

  await page.reload();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await expect(question).toBeHidden();
  await page.getByRole("button", { name: "Settings" }).click();
  await openMore(page);
  await expect(page.getByRole("radio", { name: "Left hand only" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Fewer, simpler replies" }).check();
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await openMore(page);
  await expect(page.getByRole("checkbox", { name: "Fewer, simpler replies" })).toBeChecked();
});

test("skipping the energy question keeps it away for the rest of the day", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await setUp(page, "Priya");
  const question = page.getByRole("group", { name: "How is your energy today?" });
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await expect(question).toBeHidden();
  await nextDay(page);
  await question.getByRole("button", { name: "Skip" }).click();
  await expect(question).toBeHidden();
  await page.reload();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await expect(question).toBeHidden();
});

test("the abilities step and the energy question have no sideways scroll at 320 px", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "How do you use your phone or computer?" })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("radio", { name: "Left hand only" }).check();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "How do you talk, hear and see?" })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await nextDay(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  await expect(page.getByRole("group", { name: "How is your energy today?" })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
