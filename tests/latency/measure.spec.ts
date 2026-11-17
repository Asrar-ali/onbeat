import path from "node:path";
import { appendFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { median, tapStages, turnStages, type Entry } from "./stages";

const wav = path.resolve("tests/fixtures/partner.wav");
const OUT = process.env.LATENCY_OUT ?? "tests/latency/results.jsonl";

test.skip(!process.env.ONBEAT_LIVE, "Downloads real models and calls the real API. Run with ONBEAT_LIVE=1.");
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`] },
  permissions: ["microphone"],
});
// New sessions are capped per address; each run comes from one of its own.
const address = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
test.use({ extraHTTPHeaders: { "x-forwarded-for": address } });
test.beforeAll(() => writeFileSync(OUT, ""));

const trace = (page: Page) => page.evaluate(() => (window as unknown as { __trace?: Entry[] }).__trace ?? []);

async function listenAs(page: Page) {
  await page.addInitScript(() => localStorage.setItem("onbeat:trace", "1"));
  await page.goto("/");
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  await page.getByRole("button", { name: "Listen" }).click();
  const sheet = page.getByRole("dialog", { name: "Before you listen" });
  await sheet.getByRole("checkbox", { name: "Clearer captions" }).setChecked(false);
  await sheet.getByRole("checkbox", { name: "Suggest notes from my conversations" }).setChecked(false);
  await sheet.getByRole("button", { name: "Save and listen" }).click();
  await expect(page.getByText("Listening. Their words appear in the conversation.")).toBeVisible({ timeout: 300_000 });
}

test("end of speech to replies on screen, then tap to voice", async ({ page }) => {
  // Kokoro, the in-browser backup voice, would compete for the CPU while hearing is measured.
  await page.route(/Kokoro|kokoro/, (route) => route.abort());
  await listenAs(page);
  await expect.poll(async () => (await trace(page)).filter((e) => e.name === "screen.repliesShown").length, { timeout: 120_000 }).toBeGreaterThan(0);
  // The recording loops, so the other person keeps talking: wait for a few finished turns.
  await expect.poll(async () => (await trace(page)).filter((e) => e.name === "hear.turnEnd").length, { timeout: 200_000 }).toBeGreaterThanOrEqual(6);
  const log = await trace(page);
  const rows = turnStages(log);
  const keys = ["silenceAndQueue", "readTail", "toScreen", "buildNotes", "server", "firstReply", "paint", "total"] as const;
  const medians: Record<string, number | undefined> = {};
  for (const k of keys) medians[k] = median(rows.map((r) => r[k]));
  appendFileSync(OUT, `${JSON.stringify({ item: "turns", rows, medians, log })}\n`);
  console.log(JSON.stringify({ rows, medians }, null, 1));

  // A tap on the first reply.
  const from = (await trace(page)).length;
  await page.locator("#replies ol > li button").first().click({ timeout: 30_000 });
  await expect.poll(async () => (await trace(page)).slice(from).some((e) => e.name === "voice.audioStart"), { timeout: 30_000 }).toBe(true);
  const tap = tapStages(await trace(page), from);
  appendFileSync(OUT, `${JSON.stringify({ item: "tap", tap })}\n`);
  console.log("tap", JSON.stringify(tap));
  console.log("captions:", await page.getByRole("region", { name: "Conversation" }).innerText());
});
