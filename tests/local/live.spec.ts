import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * The real app against a real local model (Ollama). Nothing about /api is mocked.
 * Only the two things a headless test box cannot do are replaced: the model downloads from Hugging Face are
 * blocked (the embedder falls back to text search, as in the e2e suite) and speechSynthesis is a recorder.
 * Findings are appended to tests/local/results.jsonl for the report.
 */
const SHOTS = "tests/local/screenshots";
const RESULTS = "tests/local/results.jsonl";
const DEAD_PORT = Number(process.env.E2E_DEAD_PORT ?? 3111);
// New sessions are capped at 30 per address per hour; each run comes from an address of its own.
const address = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;

test.use({ extraHTTPHeaders: { "x-forwarded-for": address } });
test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(RESULTS, "");
});

const record = (item: string, data: Record<string, unknown>) => appendFileSync(RESULTS, `${JSON.stringify({ item, ...data })}\n`);

async function stubDevice(page: Page) {
  await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => route.abort());
  await page.addInitScript(() => {
    const lines: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = lines;
    const synth = {
      speaking: false, pending: false, paused: false, getVoices: () => [], cancel() {}, pause() {}, resume() {},
      addEventListener() {}, removeEventListener() {},
      speak(u: SpeechSynthesisUtterance) {
        lines.push(u.text);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 30);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  });
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

async function startWithMaya(page: Page, base = "") {
  await page.goto(`${base}/`);
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  await expect(page.getByRole("heading", { name: "Replies" })).toBeAttached();
}

/** What the server answered to /api/suggest on this page: the raw model lines, for the report. */
const suggestLog = new WeakMap<Page, { status: number; provider: string | null; at: number; ms: number; body: string }[]>();
function watchSuggest(page: Page) {
  const log: { status: number; provider: string | null; at: number; ms: number; body: string }[] = [];
  suggestLog.set(page, log);
  page.on("response", async (res) => {
    if (!res.url().endsWith("/api/suggest") || res.request().method() !== "POST") return;
    const t = Date.now();
    const at = t;
    const body = await res.text().catch(() => "");
    log.push({ status: res.status(), provider: res.headers()["x-onbeat-provider"] ?? null, at, ms: Date.now() - t, body: body.slice(0, 1500) });
  });
}

/** Types a partner line and returns the replies shown and how long the first one and all of them took. */
async function theySaidTimed(page: Page, text: string) {
  const buttons = page.locator("#replies ol > li button");
  const shownNow = async () => (await buttons.locator("span.text-reply").allTextContents()).map((t) => t.trim());
  const logged = suggestLog.get(page)?.length ?? 0;
  await page.getByRole("button", { name: "They said", exact: true }).click();
  await page.getByLabel("What they said").fill(text);
  const t0 = Date.now();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // The response arrives once the model's first token has: its time is the server's first-reply latency.
  await expect.poll(() => (suggestLog.get(page)?.length ?? 0) > logged, { timeout: 90_000, intervals: [20] }).toBe(true);
  const entry = suggestLog.get(page)![logged];
  const firstMs = entry.at - t0;
  await expect(page.locator("#replies").getByText("Replies ready")).toBeVisible({ timeout: 60_000 });
  const readyMs = Date.now() - t0;
  await page.waitForTimeout(300);
  return { replies: await shownNow(), firstMs, readyMs, server: (suggestLog.get(page) ?? []).slice(logged) };
}

test("1. demo profile loads and the privacy sheet appears on first Listen", async ({ page }) => {
  await stubDevice(page);
  await startWithMaya(page);
  await expect(page.getByRole("button", { name: "Demo: Maya" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-demo-maya.png` });
  await page.getByRole("button", { name: "Listen" }).click();
  const sheet = page.getByRole("dialog", { name: "Before you listen" });
  await expect(sheet).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-privacy-sheet.png` });
  record("1", { sheet: await sheet.innerText() });
});

test("2-5. replies for a latte question, a pain question, a pain au chocolat, tapping and the floor bar", async ({ page }) => {
  await stubDevice(page);
  watchSuggest(page);
  await startWithMaya(page);

  // 2. Ordinary question: replies from the local model.
  const latte = await theySaidTimed(page, "Do you want a latte or a tea?");
  record("2", { partner: "Do you want a latte or a tea?", ...latte });
  await page.screenshot({ path: `${SHOTS}/02-latte-or-tea.png` });
  expect(latte.replies.length).toBeGreaterThanOrEqual(1);

  // 3. Health question: nothing backs an answer, so the guard rewrites it.
  const pain = await theySaidTimed(page, "Are you in any pain right now?");
  record("3", { partner: "Are you in any pain right now?", ...pain });
  await page.screenshot({ path: `${SHOTS}/03-pain-question.png` });

  // 4. Not a health question: no rewriting.
  const pac = await theySaidTimed(page, "Would you like a pain au chocolat?");
  record("4", { partner: "Would you like a pain au chocolat?", ...pac, rewritten: pac.replies.filter((r) => r === "One moment, let me type that.").length });
  await page.screenshot({ path: `${SHOTS}/04-pain-au-chocolat.png` });
  expect(pac.replies).not.toContain("One moment, let me type that.");

  // 5. Tapping a reply speaks it and adds it to the thread; so does the floor bar.
  const first = pac.replies[0];
  await page.locator("#replies ol > li button").first().click();
  await expect(page.getByRole("list", { name: "Conversation lines" }).getByRole("listitem").last()).toContainText(first);
  await expect.poll(() => spoken(page)).toContain(first);
  await page.screenshot({ path: `${SHOTS}/05-tapped-reply.png` });
  await page.getByRole("button", { name: "Mm-hmm.", exact: true }).click();
  await expect.poll(() => spoken(page)).toContain("Mm-hmm.");
  await expect(page.getByRole("list", { name: "Conversation lines" }).getByRole("listitem").last()).toContainText("Mm-hmm.");
  await page.screenshot({ path: `${SHOTS}/05-floor-bar-mmhmm.png` });
  record("5", { spoken: await spoken(page) });
});

test("3b. an allergy question with the person's typed answer behind it", async ({ page }) => {
  await stubDevice(page);
  watchSuggest(page);
  await startWithMaya(page);
  await page.getByLabel("Type a reply").fill("no");
  const allergy = await theySaidTimed(page, "Do you have any allergies?");
  record("3b", { partner: "Do you have any allergies? (typed: no)", ...allergy });
  await page.screenshot({ path: `${SHOTS}/03b-allergies-typed-no.png` });
});

test("6. model down: Replies offline appears, phrases keep working", async ({ page }) => {
  await stubDevice(page);
  await startWithMaya(page, `http://localhost:${DEAD_PORT}`);
  const say = async (text: string) => {
    await page.getByRole("button", { name: "They said", exact: true }).click();
    await page.getByLabel("What they said").fill(text);
    await page.getByRole("button", { name: "Add", exact: true }).click();
  };
  const t0 = Date.now();
  await say("What size would you like?");
  await expect(page.getByText("Suggestions are paused for a moment. You can still type or use your phrases.")).toBeVisible({ timeout: 30_000 });
  const pausedMs = Date.now() - t0;
  await page.screenshot({ path: `${SHOTS}/06a-paused.png` });
  await say("Anything else?");
  await expect(page.getByText("Suggestions are paused for a moment. You can still type or use your phrases.")).toBeVisible({ timeout: 30_000 });
  const offlineMs = Date.now() - t0;
  await page.screenshot({ path: `${SHOTS}/06b-replies-offline.png` });
  await page.getByLabel("Type a reply").fill("my us");
  await expect(page.getByRole("button", { name: /My usual, please\./ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/06c-phrases-still-work.png` });
  record("6", { pausedAfterMs: pausedMs, offlineAfterMs: offlineMs });
});

test("7. offline reload after one online visit (service worker)", async ({ page, context }) => {
  await stubDevice(page);
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Priya");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const urls: string[] = [];
        for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
        return urls.includes("/") && urls.filter((u) => u.startsWith("/_next/static/")).length > 3;
      }),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Priya", exact: true })).toBeVisible();
  const composer = page.getByLabel("Type a reply");
  await composer.fill("See you on Thursday");
  await page.keyboard.press("Enter");
  await expect.poll(() => spoken(page)).toContain("See you on Thursday");
  await page.screenshot({ path: `${SHOTS}/07-offline-reload.png` });
  record("7", { spoken: await spoken(page) });
});

test("8. Settings: What leaves this device (and Your numbers if present)", async ({ page }) => {
  await stubDevice(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const leaves = page.getByRole("region", { name: "What leaves this device" });
  await expect(leaves).toBeVisible();
  record("8", { whatLeaves: await leaves.innerText(), yourNumbers: await page.getByText("Your numbers").count() });
  await leaves.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/08-settings-what-leaves.png`, fullPage: true });
});
