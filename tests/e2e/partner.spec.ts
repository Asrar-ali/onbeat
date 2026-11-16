import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { fromMore, installFakeHearing, listen, prepare, settle, startWithMaya } from "./helpers";

const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function hear(page: Page, event: "partial" | "turnEnd", text: string) {
  await page.evaluate(
    ([e, t]) => {
      const w = window as unknown as { __hear: (event: string, value: unknown) => void };
      w.__hear(e, e === "turnEnd" ? { text: t, endedAt: Date.now() } : t);
    },
    [event, text] as const,
  );
}

/** Opens the share sheet, starts sharing and returns the link the QR code holds. */
async function startSharing(host: Page): Promise<string> {
  await fromMore(host, "Share on their phone");
  const sheet = host.getByRole("dialog", { name: "Share on their phone" });
  await sheet.getByRole("button", { name: "Start sharing" }).click();
  await expect(sheet.getByRole("img", { name: /QR code/ })).toBeVisible();
  const link = await sheet.getByLabel("Link for their phone").inputValue();
  expect(link).toMatch(/\/p\/[A-Z0-9]{6}#k=/);
  // Done is the first thing in the sheet, so it is on screen without scrolling.
  const done = sheet.getByRole("button", { name: "Done, back to talking" });
  await expect(done).toBeInViewport();
  await done.click();
  await expect(sheet).toBeHidden();
  return link;
}

/** The other person's phone: its own browser context, so it has no OnBeat cookie. */
async function openPartner(browser: Browser, baseURL: string | undefined, link: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block", extraHTTPHeaders: ownAddress() });
  const partner = await context.newPage();
  await partner.goto(link);
  await expect(partner.getByRole("heading", { level: 1 })).toBeVisible();
  return partner;
}

/**
 * These tests use the real session cookie and rooms, so each one comes from its own address: the server
 * hands out only 30 new sessions an hour to one address, which a whole run of the end-to-end suite passes.
 */
function ownAddress(): Record<string, string> {
  const part = () => 1 + Math.floor(Math.random() * 253);
  return { "x-forwarded-for": `10.${part()}.${part()}.${part()}` };
}

async function setup(page: Page) {
  await page.context().setExtraHTTPHeaders(ownAddress());
  await prepare(page);
  await installFakeHearing(page);
  await startWithMaya(page);
  await listen(page);
}

test("the other person scans the code and sees captions, my lines and when I type, and can type to me", async ({ page, browser, baseURL }) => {
  await setup(page);
  const link = await startSharing(page);
  const partner = await openPartner(browser, baseURL, link);

  // Tips, and large captions.
  await expect(partner.getByText("Give them time. Ask one question at a time.")).toBeVisible();
  await hear(page, "partial", "Where does it");
  const caption = partner.getByRole("region", { name: "What you said" }).getByText("Where does it", { exact: true });
  await expect(caption).toBeVisible();
  expect(await caption.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(30);
  await hear(page, "turnEnd", "Where does it hurt?");
  await expect(partner.getByRole("region", { name: "What you said" }).getByText("Where does it hurt?")).toBeVisible();

  // My typing is only a signal; my spoken line arrives in the list.
  await page.getByLabel("Type a reply").fill("My left");
  await expect(partner.getByRole("status", { name: "Typing" })).toHaveText("They are typing…");
  await page.getByLabel("Type a reply").fill("My left knee.");
  await page.getByLabel("Type a reply").press("Enter");
  const replies = partner.getByRole("log", { name: "The conversation" });
  await expect(replies.getByRole("listitem")).toHaveText(["My left knee."]);
  await expect(partner.getByRole("status", { name: "Typing" })).toBeEmpty();

  await settle(partner);
  expect((await new AxeBuilder({ page: partner }).withTags(WCAG).analyze()).violations).toEqual([]);

  // Type it to me: it arrives in my thread, labelled with where it came from.
  await partner.getByLabel("Your message").fill("Please breathe in slowly.");
  await partner.getByRole("button", { name: "Send" }).click();
  await expect(partner.getByText("Sent to them.")).toBeVisible();
  const thread = page.getByRole("list", { name: "Conversation lines" });
  await expect(thread.getByRole("listitem").last()).toContainText("Typed by Sam's phone");
  await expect(thread.getByRole("listitem").last()).toContainText("Please breathe in slowly.");

  await partner.context().close();
});

test("off the record stops the sharing at once, and what was said meanwhile never reaches them", async ({ page, browser, baseURL }) => {
  await setup(page);
  const link = await startSharing(page);
  const partner = await openPartner(browser, baseURL, link);
  const replies = partner.getByRole("log", { name: "The conversation" });

  await page.getByLabel("Type a reply").fill("Shared line.");
  await page.getByLabel("Type a reply").press("Enter");
  await expect(replies.getByText("Shared line.")).toBeVisible();

  const publishes: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/partner") && r.method() === "POST") publishes.push(r.postData() ?? "");
  });
  await page.getByRole("button", { name: "Off the record" }).click();
  // Their page is told sharing is paused, with no words.
  await expect(partner.getByRole("status", { name: "Connection" })).toHaveText("The person sharing paused sharing. It starts again by itself.");
  await hear(page, "partial", "Heard off the record");
  await page.getByLabel("Type a reply").fill("Private line.");
  await page.getByLabel("Type a reply").press("Enter");
  await expect(page.getByRole("list", { name: "Conversation lines" })).toContainText("Private line.");
  await page.waitForTimeout(1500);
  // The only thing sent was that sharing is paused.
  expect(publishes.map((body) => JSON.parse(body).events)).toEqual([[{ t: "paused", text: "on" }]]);
  await expect(replies.getByText("Private line.")).toHaveCount(0);

  // Their box is read-only while paused, with the reason, so nothing they type is refused after the fact.
  await expect(partner.getByLabel("Your message")).toBeDisabled();
  await expect(partner.getByRole("button", { name: "Send" })).toBeDisabled();
  await expect(partner.getByText("Sharing is paused. You can type again when it starts again.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Conversation lines" })).not.toContainText("Are you there?");
  await expect(partner.getByText("Heard off the record")).toHaveCount(0);

  // Back on the record: the next line is shared, the private ones never are.
  await page.getByRole("button", { name: "Off the record" }).click();
  await expect(partner.getByRole("status", { name: "Connection" })).toBeEmpty();
  await page.getByLabel("Type a reply").fill("Public again.");
  await page.getByLabel("Type a reply").press("Enter");
  await expect(replies.getByText("Public again.")).toBeVisible();
  await expect(replies.getByText("Private line.")).toHaveCount(0);
  await expect(partner.getByText("Heard off the record")).toHaveCount(0);
  await partner.context().close();
});

test("stopping the share shows This conversation has ended on their phone", async ({ page, browser, baseURL }) => {
  await setup(page);
  const link = await startSharing(page);
  const partner = await openPartner(browser, baseURL, link);

  await fromMore(page, "Sharing on their phone");
  await page.getByRole("dialog", { name: "Share on their phone" }).getByRole("button", { name: "Stop sharing" }).click();
  await page.getByRole("button", { name: "Yes, stop" }).click();
  await expect(partner.getByRole("status", { name: "Connection" })).toHaveText("This conversation has ended. Thank you.");
  await expect(partner.getByLabel("Your message")).toHaveCount(0);
  await settle(partner);
  expect((await new AxeBuilder({ page: partner }).withTags(WCAG).analyze()).violations).toEqual([]);

  // A page opened later from the same link says the same.
  const late = await openPartner(browser, baseURL, link);
  await expect(late.getByRole("status", { name: "Connection" })).toHaveText("This conversation has ended. Thank you.");
  await late.context().close();
  await partner.context().close();
});

test("the rooms refuse a wrong key or host token, and the other person's phone needs no OnBeat session", async ({ page, browser, baseURL }) => {
  await setup(page);
  const link = await startSharing(page);
  const url = new URL(link);
  const code = url.pathname.split("/").pop()!;
  const key = new URLSearchParams(url.hash.slice(1)).get("k")!;

  // Requests made the way the app's own pages make them: from this site.
  const headers = { origin: baseURL ?? "", "sec-fetch-site": "same-origin" };

  // A phone with no cookie at all. A wrong key looks exactly like a room that is not there (404), and
  // the person's own endpoint wants a session.
  const stranger = await browser.newContext({ baseURL, serviceWorkers: "block", extraHTTPHeaders: ownAddress() });
  const asPartner = (k: string) => ({ ...headers, "x-partner-key": k });
  const wrong = await stranger.request.post(`/api/partner/${code}`, { headers: asPartner("wrong-key-wrong-key-wrong"), data: { text: "hi" } });
  const missing = await stranger.request.post("/api/partner/ZZZZZZ", { headers: asPartner(key), data: { text: "hi" } });
  expect([wrong.status(), missing.status()]).toEqual([404, 404]);
  expect(await wrong.text()).toBe(await missing.text());
  // The key in the address is no key.
  expect((await stranger.request.post(`/api/partner/${code}?k=${key}`, { headers, data: { text: "hi" } })).status()).toBe(404);
  expect((await stranger.request.post("/api/partner", { headers, data: { op: "create" } })).status()).toBe(401);
  // The right key needs no cookie.
  expect((await stranger.request.post(`/api/partner/${code}`, { headers: asPartner(key), data: { text: "I have no session." } })).status()).toBe(204);
  // Another site is refused outright, key or not.
  expect((await stranger.request.post(`/api/partner/${code}`, { headers: { ...asPartner(key), origin: "https://evil.example" }, data: { text: "hi" } })).status()).toBe(403);

  // The person's device: the right host token is accepted, a wrong one is refused.
  const publish = (hostToken: string) => page.request.post("/api/partner", { headers, data: { op: "publish", code, hostToken, events: [{ t: "typing" }] } });
  expect((await publish("w".repeat(24))).status()).toBe(403);
  await stranger.close();
});

test("the other person's page is clean on a phone", async ({ page, browser, baseURL }) => {
  await setup(page);
  const link = await startSharing(page);
  const context = await browser.newContext({ baseURL, serviceWorkers: "block", viewport: { width: 320, height: 640 }, extraHTTPHeaders: ownAddress() });
  const phone = await context.newPage();
  await phone.goto(link);
  await expect(phone.getByRole("heading", { level: 1, name: "This conversation is being shared with you." })).toBeVisible();
  await page.getByLabel("Type a reply").fill("A reasonably long line so that the caption text has to wrap on a very narrow screen.");
  await page.getByLabel("Type a reply").press("Enter");
  await expect(phone.getByRole("log", { name: "The conversation" }).getByRole("listitem")).toHaveCount(1);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  for (const target of [phone.getByRole("button", { name: "Send" })]) {
    const box = await target.boundingBox();
    expect(box && box.height >= 44 && box.width >= 44).toBe(true);
  }
  await settle(phone);
  expect((await new AxeBuilder({ page: phone }).withTags(WCAG).analyze()).violations).toEqual([]);
  await context.close();
});

/** A link as the app will make it once the profile name is passed in: the name rides in the fragment. */
const named = (link: string, name = "Raj") => `${link}&n=${encodeURIComponent(name)}`;

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`the named partner page fits, says who is sharing and passes axe at ${size.width} wide`, async ({ page, browser, baseURL }, testInfo) => {
    await setup(page);
    const link = await startSharing(page);
    const context = await browser.newContext({ baseURL, serviceWorkers: "block", viewport: size, extraHTTPHeaders: ownAddress() });
    const phone = await context.newPage();
    await phone.goto(named(link));
    await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Raj is sharing this conversation with you.");
    await page.getByLabel("Type a reply").fill("A reasonably long line so that the text has to wrap on a narrow screen.");
    await page.getByLabel("Type a reply").press("Enter");
    await expect(phone.getByRole("log", { name: "The conversation" }).getByRole("listitem")).toHaveCount(1);
    await phone.getByLabel("Your message").fill("Show me where it hurts?");
    await phone.getByRole("button", { name: "Send" }).click();
    await expect(phone.getByText("Sent to Raj.")).toBeVisible();
    await expect(phone.getByRole("log", { name: "The conversation" }).getByRole("listitem")).toHaveCount(2);
    await noSideScroll(phone);
    await settle(phone);
    expect((await new AxeBuilder({ page: phone }).withTags(WCAG).analyze()).violations).toEqual([]);
    await testInfo.attach(`partner-${size.width}.png`, { body: await phone.screenshot({ fullPage: true }), contentType: "image/png" });
    await context.close();
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the ended partner page at 320 wide (${colorScheme}) says thank you, drops the tips and the box, and passes axe`, async ({ page, browser, baseURL }, testInfo) => {
    await setup(page);
    const link = await startSharing(page);
    const context = await browser.newContext({ baseURL, serviceWorkers: "block", viewport: { width: 320, height: 640 }, colorScheme, extraHTTPHeaders: ownAddress() });
    const phone = await context.newPage();
    await phone.goto(named(link));
    await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Raj is sharing this conversation with you.");
    await fromMore(page, "Sharing on their phone");
    await page.getByRole("dialog", { name: "Share on their phone" }).getByRole("button", { name: "Stop sharing" }).click();
  await page.getByRole("button", { name: "Yes, stop" }).click();
    await expect(phone.getByRole("status", { name: "Connection" })).toHaveText("This conversation has ended. Thank you.");
    await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Raj shared this conversation with you.");
    await expect(phone.getByRole("region", { name: /Tips for talking/ })).toHaveCount(0);
    await expect(phone.getByLabel("Your message")).toHaveCount(0);
    await noSideScroll(phone);
    await settle(phone);
    expect((await new AxeBuilder({ page: phone }).withTags(WCAG).analyze()).violations).toEqual([]);
    await testInfo.attach(`partner-ended-320-${colorScheme}.png`, { body: await phone.screenshot({ fullPage: true }), contentType: "image/png" });
    await context.close();
  });
}

test.describe("on a 390 x 844 phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("after Start sharing from the phone menu, Done is on screen without scrolling and the room stays live", async ({ page, browser, baseURL }) => {
    await setup(page);
    await page.getByRole("button", { name: "Demo: Maya" }).click();
    await page.getByRole("dialog", { name: "Demo: Maya" }).getByRole("button", { name: "Share on their phone" }).click();
    const sheet = page.getByRole("dialog", { name: "Share on their phone" });
    await sheet.getByRole("button", { name: "Start sharing" }).click();
    await expect(sheet.getByRole("img", { name: /QR code/ })).toBeVisible();
    const link = await sheet.getByLabel("Link for their phone").inputValue();
    const done = sheet.getByRole("button", { name: "Done, back to talking" });
    await expect(done).toBeInViewport({ ratio: 1 });
    await done.click();
    await expect(sheet).toBeHidden();
    const partner = await openPartner(browser, baseURL, link);
    await expect(partner.getByRole("status", { name: "Connection" })).toBeEmpty();
    await partner.context().close();
  });
});
