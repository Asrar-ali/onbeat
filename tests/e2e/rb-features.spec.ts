import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, settle, startWithMaya, theySaid } from "./helpers";

/**
 * Small features that were skipped earlier: See your scripts (K-03), the whole conversation (C-09),
 * and the Demo ended notice (FR-25). Ask OnBeat uses the scripted model on E2E_PORT + 100.
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 100;
const base = `http://localhost:${port}`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.SHOT_DIR;

test.setTimeout(240_000);
test.use({ baseURL: base });

const axe = (page: Page) => new AxeBuilder({ page }).withTags(WCAG).exclude("nextjs-portal").analyze();
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()?.width}.png`, fullPage: true });
};

async function makeProfile(page: Page) {
  await prepare(page);
  await page.goto("/", { timeout: 180_000 });
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
}

for (const width of [390, 320]) {
  test(`See your scripts opens Scripts and Done comes back to Ask (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await makeProfile(page);
    // On a phone Ask OnBeat is in the profile menu, not the top bar.
    if (!(await page.getByRole("button", { name: "Ask OnBeat" }).isVisible())) await page.getByRole("button", { name: /^Tom/ }).click();
    await page.getByRole("button", { name: "Ask OnBeat" }).click();
    await page.getByLabel("What do you need?").fill("help me write what to tell my physio about my arm");
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: "Needs your OK" });
    for (const line of ["I use this device to talk.", "Please give me time to answer.", "Can you write that down for me?"]) await card.getByRole("checkbox", { name: line }).check();
    await card.getByRole("button", { name: /^Save (lines|[0-9]+ lines?)$/ }).click();
    const receipt = page.getByRole("region", { name: "Done" });
    await expect(receipt).toBeVisible();
    const see = receipt.getByRole("button", { name: "See your scripts" });
    await expect(see).toBeVisible();
    // The receipt is the only thing that said it: the model's "Done: ..." echo is not repeated.
    await settle(page);
    await shot(page, "see-scripts-receipt");
    expect((await axe(page)).violations).toEqual([]);
    const box = await see.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await see.click();
    await expect(page.getByRole("heading", { name: "Scripts" })).toBeFocused();
    await expect(page.getByText("3 steps")).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Ask OnBeat" })).toBeFocused();
    await expect(page.getByRole("region", { name: "Done" })).toBeVisible();
  });
}

for (const width of [390, 320, 768]) {
  for (const big of [false, true]) {
    test(`Earlier lines lists the whole conversation, newest last (${width}${big ? ", 200% text" : ""})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await prepare(page);
      await startWithMaya(page);
      if (big) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const said = ["What size?", "Anything with it?", "Is that all?", "Pay at the desk."];
      for (const line of said) await theySaid(page, line);
      // On a phone the entry is in the profile menu; with room, under More.
      const more = page.getByRole("button", { name: /^More(,|$)/ });
      await (((await more.count()) > 0 && (await more.first().isVisible())) ? more.first() : page.getByRole("button", { name: "Demo: Maya" })).click();
      await page.getByRole("button", { name: "Earlier lines", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Earlier lines" });
      await expect(dialog).toBeVisible();
      const items = dialog.getByRole("listitem");
      await expect(items).toHaveCount(said.length);
      for (const [i, line] of said.entries()) await expect(items.nth(i)).toContainText(line);
      await expect(dialog.getByText(`${said.length} lines. The newest is last.`)).toBeVisible();
      await settle(page);
      await shot(page, big ? "earlier-big" : "earlier");
      expect((await axe(page)).violations).toEqual([]);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const close = dialog.getByRole("button", { name: "Close" });
      const box = await close.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      await close.click();
      await expect(dialog).toBeHidden();
    });
  }
}
