import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare, settle } from "./helpers";

/**
 * Ask OnBeat end to end with the scripted model (AGENT_MOCK only works outside a production build,
 * the shared mock development server from playwright.config.ts on E2E_PORT + 100 serves it).
 * The mock answers "/share <text>" with a handoff.share that needs a yes, and anything else with "You said: <text>".
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 100;
const base = `http://localhost:${port}`;

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);
test.use({ baseURL: base });

// The development server adds its own tools button, which is not OnBeat's.
const axe = (page: Page) => new AxeBuilder({ page }).withTags(WCAG).exclude("nextjs-portal").analyze();

async function setUp(page: Page) {
  await prepare(page);
  // A share sheet that records what it was given.
  await page.addInitScript(() => {
    const shared: { title: string; text: string }[] = [];
    (window as unknown as { __shared: typeof shared }).__shared = shared;
    Object.defineProperty(navigator, "share", { value: async (d: { title: string; text: string }) => void shared.push(d), configurable: true });
  });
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
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  await expect(page.getByRole("heading", { name: "Ask OnBeat" })).toBeFocused();
}

const say = async (page: Page, text: string) => {
  await page.getByLabel("What do you need?").fill(text);
  await page.keyboard.press("Enter");
};

test("asks first, shares only after Do it, gives a receipt and adds to your record", async ({ page }) => {
  await setUp(page);
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);

  await say(page, "/share Can I walk further?");
  const card = page.getByRole("region", { name: "Needs your OK" });
  await expect(card).toBeVisible();
  // Everything that would go out, not only the summary.
  await expect(card).toContainText("Title: Message");
  await expect(card).toContainText("Can I walk further?");
  expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(0);
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);

  // "/share" is part of what was typed, so the line is not word for word theirs: it arrives unticked, and Do it waits for a tick.
  await expect(card.getByRole("button", { name: "Do it" })).toBeDisabled();
  await card.getByRole("checkbox", { name: "Can I walk further?" }).check();
  await card.getByRole("button", { name: "Do it" }).click();
  await expect(page.getByRole("region", { name: "Done" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share again" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared)).toEqual([{ title: "Message", text: "Can I walk further?" }]);
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);

  // Your record: what was approved, and an export.
  await page.getByRole("button", { name: /^Tom/ }).click();
  await page.getByRole("button", { name: "Your record" }).click();
  await expect(page.getByRole("heading", { name: "Your record" })).toBeFocused();
  const item = page.getByRole("list", { name: "Your record" }).getByRole("listitem");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("You approved: handoff.share");
  await expect(item).toContainText("OnBeat drafted it and you said yes");
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export my record" }).click();
  expect((await download).suggestedFilename()).toMatch(/^onbeat-record-\d{4}-\d{2}-\d{2}\.json$/);
});

test("help me write what to tell my physio: asks first, shows every line, saves the lines you tick", async ({ page }) => {
  await setUp(page);
  await say(page, "help me write what to tell my physio about my arm");
  const card = page.getByRole("region", { name: "Needs your OK" });
  await expect(card).toBeVisible();
  const lines = ["I use this device to talk.", "Please give me time to answer.", "Can you write that down for me?"];
  // The person's turn is an instruction to OnBeat, not words to say: only what follows the verb is offered, unticked. Nothing is ticked.
  await expect(card.getByRole("checkbox", { name: "help me write what to tell my physio about my arm" })).toHaveCount(0);
  const own = card.getByRole("checkbox", { name: "what to tell my physio about my arm", exact: true });
  await expect(own).not.toBeChecked();
  for (const line of lines) await expect(card.getByRole("checkbox", { name: line })).not.toBeChecked();
  await expect(card.getByRole("button", { name: /^Save (lines|[0-9]+ lines?)$/ })).toBeDisabled();
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);

  // Nothing is saved until Do it.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /^Tom/ }).click();
  await page.getByRole("button", { name: "Scripts" }).click();
  await expect(page.getByText("You have no scripts yet.")).toBeVisible();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  const again = page.getByRole("region", { name: "Needs your OK" });
  for (const line of lines) await again.getByRole("checkbox", { name: line }).check();
  await again.getByRole("button", { name: /^Save (lines|[0-9]+ lines?)$/ }).click();
  await expect(page.getByRole("region", { name: "Done" })).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /^Tom/ }).click();
  await page.getByRole("button", { name: "Scripts" }).click();
  // "Physio" does not start what the person typed, so the title is the plain dated one.
  await expect(page.getByText(/^My script(, \d{1,2} [A-Z][a-z]{2})?$/)).toBeVisible();
  await expect(page.getByText("3 steps")).toBeVisible();
  await page.getByRole("button", { name: /^Run My script/ }).click();
  await page.getByRole("button", { name: "Say it", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toContain("I use this device to talk.");
});

test("Don't shares nothing", async ({ page }) => {
  await setUp(page);
  await say(page, "/share Running late");
  await page.getByRole("button", { name: "Don't" }).click();
  await expect(page.getByRole("region", { name: "Needs your OK" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Done" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(0);
});

test("Stop in the top bar drops a question that is waiting", async ({ page }) => {
  await setUp(page);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  await say(page, "/share Running late");
  await expect(page.getByRole("button", { name: "Do it" })).toBeVisible();
  const stop = page.getByRole("banner").getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeVisible();
  // It is there on every screen, not only this one.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  await expect(page.getByRole("button", { name: "Do it" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(0);
});

test("says you're offline, and the rest of OnBeat still works", async ({ page, context }) => {
  await setUp(page);
  await context.setOffline(true);
  await say(page, "Hello");
  await expect(page.getByRole("main").getByText("No internet. Scripts, words and Emergency still work.")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);
  await context.setOffline(false);
});

test("arm worse night: every line arrives unticked, the pain line left out, nothing saved until a tick, and the saved script lacks the pain line (UX-01)", async ({ page }) => {
  await setUp(page);
  // Telegraphic words: no line OnBeat writes from them is what was typed, so none of those arrives ticked.
  await say(page, "physio tomorrow arm worse night");
  const card = page.getByRole("region", { name: "Needs your OK" });
  const own = card.getByRole("checkbox", { name: "My arm is worse at night." });
  const added = card.getByRole("checkbox", { name: "My arm pain is worse at night." });
  await expect(own).not.toBeChecked();
  await expect(own).toHaveAccessibleDescription(/Added by OnBeat/);
  // The pain line says something the person did not type, so OnBeat leaves it out of the card altogether.
  await expect(added).toHaveCount(0);
  // Only the person's own turn, which leads the card, arrives ticked. Untick it: nothing is saved until a tick.
  const turn = card.getByRole("checkbox", { checked: true });
  await expect(turn).toHaveCount(1);
  await turn.uncheck();
  await expect(card.getByRole("checkbox", { checked: true })).toHaveCount(0);
  const save = card.getByRole("button", { name: /^Save (lines|[0-9]+ lines?)$/ });
  await expect(save).toBeDisabled();
  await settle(page);
  expect((await axe(page)).violations).toEqual([]);

  await own.check();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("region", { name: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /^Tom/ }).click();
  await page.getByRole("button", { name: "Scripts" }).click();
  // "Physio" starts what the person typed (and that turn has no not, modal or question), so it stays the title.
  await expect(page.getByText("Physio", { exact: true })).toBeVisible();
  await expect(page.getByText("1 step", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Run Physio" }).click();
  await expect(page.getByText("My arm is worse at night.")).toBeVisible();
  await expect(page.getByText(/arm pain/)).toHaveCount(0);
});

test("a request that never answers: plain message after 45 s, and the typed words come back (UX-08)", async ({ page }) => {
  test.setTimeout(240_000);
  await setUp(page);
  await say(page, "/wait please");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(page.getByRole("main").getByText("OnBeat is working on it\u2026")).toBeVisible();
  await expect(page.getByRole("list", { name: "Conversation with OnBeat" }).getByText("This is taking too long. Try again, or type fewer words.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("What do you need?")).toHaveValue("/wait please");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
});

test("Cancel stops a request at once and gives the typed words back", async ({ page }) => {
  await setUp(page);
  await say(page, "/wait please");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("What do you need?")).toHaveValue("/wait please");
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("offline, Ask OnBeat says so at once: no spinner, no Something went wrong (UX-17)", async ({ page, context }) => {
  await setUp(page);
  await page.getByRole("button", { name: "Back" }).click();
  // A fresh page, so Ask's code has not been fetched yet.
  await page.reload({ timeout: 180_000 });
  await context.setOffline(true);
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  await expect(page.getByRole("main").getByText("You're offline. Ask OnBeat needs the internet. Your scripts, words and Emergency still work.")).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByText("Opening Ask OnBeat")).toHaveCount(0);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("What do you need?")).toHaveCount(0);
  await context.setOffline(false);
});

test("when the model's allowance is used up, says plainly it can't answer and when to try again", async ({ page }) => {
  await setUp(page);
  const message = "OnBeat can't answer right now. Please try again later today. Typing and your phrases still work.";
  await page.route("**/api/agent", (route) => route.fulfill({ status: 200, contentType: "application/x-ndjson", body: `${JSON.stringify({ t: "stop", reason: "error", message })}\n` }));
  await say(page, "hello there");
  await expect(page.getByText(message)).toBeVisible();
  await page.unroute("**/api/agent");
  // Nothing is stuck: the box is usable and the next ask goes through.
  await say(page, "hello again");
  await expect(page.getByText("You said: hello again").first()).toBeVisible();
});
