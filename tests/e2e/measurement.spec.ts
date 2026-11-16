import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, settle, startWithMaya, theySaid, openMore } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** The measurement log's database, read as the page sees it. Only the shape matters here, never words. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown[]>((resolve) => {
        const open = indexedDB.open("onbeat-metrics");
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("events")) return resolve([]);
          const all = db.transaction("events").objectStore("events").getAll();
          all.onsuccess = () => resolve(all.result);
          all.onerror = () => resolve([]);
        };
      }),
  );

const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await expect(page.getByRole("region", { name: "Your numbers" })).toBeVisible();
};

test("timing stats are off by default and nothing is kept", async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  await page.getByRole("button", { name: "Large, please." }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(0);

  await openSettings(page);
  await expect(page.getByRole("checkbox", { name: "Keep my timing stats" })).not.toBeChecked();
  await expect(page.getByText("Turn on timing stats to see how quickly you speak.")).toBeVisible();
  expect(await stored(page)).toEqual([]);
});

test("with timing stats on, the log holds times and counts only, and Settings shows them", async ({ page }) => {
  await prepare(page);
  await page.addInitScript(() => localStorage.setItem("onbeat:metrics", "on"));
  await startWithMaya(page);
  await theySaid(page, "What size would you like?");
  await page.getByRole("button", { name: "Large, please." }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(0);
  await page.getByLabel("Type a reply").fill("My own words");
  await page.getByLabel("Type a reply").press("Enter");

  await expect.poll(async () => (await stored(page)).length).toBeGreaterThanOrEqual(5);
  const events = (await stored(page)) as { type: string; at: number; index?: number | null; mode?: string }[];
  expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["partner_turn_end", "replies_shown", "reply_chosen", "audio_start"]));
  expect(events.find((e) => e.type === "reply_chosen")).toMatchObject({ index: 0, mode: "accepted" });
  expect(JSON.stringify(events)).not.toMatch(/size|Large|own words/i);

  await openSettings(page);
  const section = page.getByRole("region", { name: "Your numbers" });
  await expect(section.getByText("Time to speak", { exact: true })).toBeVisible();
  await expect(section.getByText(/s median, over 1 turn$/)).toBeVisible();
  await expect(section.getByText("How lines are made", { exact: true })).toBeVisible();
  // The reply timer is a line here now, not behind ?timer.
  await expect(section.getByText(/Replies were ready|Reply timer:/)).toBeVisible();

  await section.getByRole("button", { name: "Delete my stats" }).click();
  await expect.poll(() => stored(page)).toEqual([]);
  await expect(section.getByText("Nothing yet. Numbers appear after a few turns.")).toBeVisible();
});

for (const theme of [undefined, "dark", "contrast"]) {
  test(`Your numbers passes axe with stats showing (${theme ?? "light"})`, async ({ page }) => {
    await prepare(page, theme);
    await page.addInitScript(() => localStorage.setItem("onbeat:metrics", "on"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startWithMaya(page);
    await theySaid(page, "What size would you like?");
    await page.getByRole("button", { name: "Large, please." }).click();
    await expect.poll(async () => (await stored(page)).length).toBeGreaterThanOrEqual(4);
    await openSettings(page);
    await expect(page.getByRole("region", { name: "Your numbers" }).getByText("Time to speak", { exact: true })).toBeVisible();
    // Scrolled to the end, where the Done bar sits in the flow and covers nothing.
    await page.getByRole("dialog", { name: "Settings" }).evaluate((d) => d.scrollTo(0, d.scrollHeight));
    await settle(page);
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
  });
}
