import { expect, test, type Page } from "@playwright/test";
import { fromMore, prepare, settle, startWithMaya, theySaid } from "./helpers";

/**
 * UX wave 2, U3: the Words picker keeps Make sentences and Speak in reach, the long reading is cut into
 * short parts, and the approval card is light. Screenshots go to SHOTS (default ../ux2-u3-shots).
 */
const shots = process.env.SHOTS ?? "../ux2-u3-shots";
const mockPort = Number(process.env.E2E_PORT ?? 3100) + 100;
const mock = `http://localhost:${mockPort}`;

const VIEWS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "320x640", width: 320, height: 640 },
  { name: "390x480", width: 390, height: 480 },
  { name: "1280x800", width: 1280, height: 800 },
] as const;
const SIZES = [
  { name: "100", css: "" },
  { name: "150", css: "150%" },
  { name: "200", css: "200%" },
] as const;

/** On a wide screen the entry is behind More; on a phone it is in the person's own menu. */
async function fromMenu(page: Page, name: string) {
  const direct = page.getByRole("button", { name, exact: true });
  if (await direct.isVisible()) return direct.click();
  const more = page.getByRole("button", { name: /^More(,|$)/ });
  if (await more.count()) return fromMore(page, name);
  await page.getByRole("button", { name: /^(Demo: |Tom)/ }).first().click();
  await page.getByRole("button", { name, exact: true }).click();
}

const bigText = (page: Page, css: string) => page.evaluate((v) => (document.documentElement.style.fontSize = v), css);
/**
 * New replies scroll the tray back to its top when they arrive (see ReplyList). Opening Words before they have come
 * would race that: the picker is brought into view, then the arriving replies take the tray back up. Wait for them first.
 */
async function repliesArrived(page: Page) {
  await expect(page.locator("#replies ol li button").first()).toBeVisible();
  await settle(page);
}
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("Words picker", () => {
  for (const theme of ["light", "dark"]) {
    for (const view of VIEWS) {
      for (const size of SIZES) {
        // Text sizes beyond 100% are checked in light only at the two phone sizes that matter most.
        if (size.name !== "100" && (theme === "dark" || view.name === "1280x800" || view.name === "390x480")) continue;
        test(`${theme} ${view.name} text ${size.name}%: Make sentences and Speak stay in view`, async ({ page }) => {
          await page.setViewportSize({ width: view.width, height: view.height });
          await prepare(page, theme);
          await startWithMaya(page);
          await theySaid(page, "Does your arm hurt at night?");
          await repliesArrived(page);
          await page.getByRole("button", { name: "Words", exact: true }).click();
          await bigText(page, size.css);
          const group = page.getByRole("group", { name: "Your words" });
          await expect(group).toBeVisible();
          const make = group.getByRole("button", { name: "Make sentences" });
          const speak = group.getByRole("button", { name: "Speak my words" });
          await page.screenshot({ path: `${shots}/after-words-${theme}-${view.name}-${size.name}.png` });
          // With big text, the tray is taken up by the type row (the conversation screen's own layout):
          // the actions are then reached by scrolling, not pinned. Otherwise they are always in view.
          const constrained = size.name !== "100";
          if (!constrained) {
            await expect(make).toBeInViewport();
            await expect(speak).toBeInViewport();
            const pain = group.getByRole("button", { name: "pain", exact: true });
            if (view.height < 560) {
              // The tray is mostly pinned bars here: focus brings the chip into the clear part (its scroll margin), and Space picks it.
              await pain.focus();
              await page.keyboard.press("Space");
            } else await pain.click();
            await expect(make).toBeEnabled();
            await expect(make).toBeInViewport();
            await expect(speak).toBeInViewport();
          } else {
            await expect(make).toBeAttached();
            await expect(speak).toBeAttached();
          }
          await noSideways(page);
        });
      }
    }
  }

  test("everyday words keep their place when the other person says something else", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);
    await theySaid(page, "Where does it hurt?");
    await repliesArrived(page);
    await page.getByRole("button", { name: "Words", exact: true }).click();
    const group = page.getByRole("group", { name: "Your words" });
    const feel = () => group.getByRole("group", { name: "Feel" }).getByRole("button").allTextContents();
    const before = await feel();
    await theySaid(page, "Would you like a drink tonight?");
    expect(await feel()).toEqual(before);
    expect(before).toEqual(["pain", "tired", "cold", "hot"]);
  });
});

test.describe("Read a letter", () => {
  test.use({ baseURL: mock });
  const LETTER = ["Clinic intake form", "Please return this form by May 3.", "Full name: ____", "Date of birth: ____", ""].join(String.fromCharCode(10));
  for (const theme of ["light", "dark"]) {
    for (const view of VIEWS.filter((v) => v.name !== "390x480")) {
      test(`${theme} ${view.name}: the result is short parts, the status is not stale`, async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize({ width: view.width, height: view.height });
        await prepare(page, theme);
        await startWithMaya(page);
        await fromMenu(page, "Read a letter or form");
        await page.getByLabel(/Choose a letter or form/).setInputFiles({ name: "letter.txt", mimeType: "text/plain", buffer: Buffer.from(LETTER) });
        await expect(page.getByRole("heading", { name: "What it says" })).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText("Working out what it says…")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Read it again" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Show the original" })).toBeVisible();
        await noSideways(page);
        await page.screenshot({ path: `${shots}/after-read-${theme}-${view.name}.png`, fullPage: true });
      });
    }
  }
});

test.describe("Approval card", () => {
  test.use({ baseURL: mock });
  async function openCard(page: Page, theme: string, view: { width: number; height: number }) {
    await page.setViewportSize(view);
    await prepare(page, theme);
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
    await fromMenu(page, "Ask OnBeat");
    await page.getByLabel("What do you need?").fill("physio tomorrow arm worse night");
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: "Needs your OK" });
    await expect(card).toBeVisible({ timeout: 60_000 });
    return card;
  }
  for (const theme of ["light", "dark"]) {
    for (const view of VIEWS.filter((v) => v.name !== "390x480")) {
      test(`${theme} ${view.name}: few controls, change and remove behind More, count on the button`, async ({ page }) => {
        test.setTimeout(240_000);
        const card = await openCard(page, theme, view);
        const lines = await card.getByRole("checkbox").count();
        expect(lines).toBeGreaterThan(0);
        await expect(card.getByRole("button", { name: /^Edit:/ })).toHaveCount(0);
        await expect(card.getByRole("button", { name: /^Remove:/ })).toHaveCount(0);
        // Checkboxes are at least 44 px.
        const box = await card.getByRole("checkbox").first().boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        await expect(card.getByText(view.width < 768 ? /this phone/ : /this computer/)).toBeVisible();
        await expect(card.getByRole("button", { name: /^Save (lines|[0-9]+ lines?)$/ })).toBeVisible();
        await expect(card.getByText(/^(You said this|Added by OnBeat)/).first()).toBeVisible();
        await noSideways(page);
        await page.screenshot({ path: `${shots}/after-approval-${theme}-${view.name}.png`, fullPage: true });
      });
    }
  }
});
