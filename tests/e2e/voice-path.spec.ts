import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { prepare, startWithMaya, theySaid } from "./helpers";

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
/** The length of each buffer Web Audio was asked to start, in samples. */
const played = (page: Page) => page.evaluate(() => (window as unknown as { __played: number[] }).__played);

const FIXTURES = path.resolve("tests/fixtures");
const OPUS = fs.readFileSync(path.join(FIXTURES, "tone.opus.ogg"));
const MP3 = fs.readFileSync(path.join(FIXTURES, "tone.mp3"));

/** 0.1 s of silence as 24 kHz 16-bit mono WAV. */
function silence(): Buffer {
  const n = 2400;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

type Body = { text: string; voice: string; speed: number; format?: string };
/** "fail": the voice server is down (503). "session": it refuses the call, wake call included (401, no session cookie). */
type Answer = "fail" | "session" | { type: string; body: Buffer };

/** A voice server that wakes at once and answers each line the same way. Returns the lines asked for. */
async function voiceServer(page: Page, answer: Answer = { type: "audio/wav", body: silence() }) {
  const bodies: Body[] = [];
  await page.route("**/api/speak**", async (route) => {
    if (answer === "session") return route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"session"}' });
    if (route.request().url().includes("warm=1")) return route.fulfill({ status: 204 });
    bodies.push(route.request().postDataJSON());
    return answer === "fail"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : route.fulfill({ status: 200, contentType: answer.type, body: answer.body });
  });
  return bodies;
}

/** Counts requests for Kokoro's files (the other models, such as search, come from the same host and aren't ours). */
async function watchKokoro(page: Page) {
  const urls: string[] = [];
  await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => {
    if (/kokoro/i.test(route.request().url())) urls.push(route.request().url());
    return route.abort();
  });
  return urls;
}

/** Records what Web Audio is asked to play, so a test can tell a decoded clip from silence. */
async function watchAudio(page: Page) {
  await page.addInitScript(() => {
    const played: number[] = [];
    (window as unknown as { __played: number[] }).__played = played;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: Parameters<typeof start>) {
      played.push(this.buffer?.length ?? 0);
      return start.apply(this, args);
    };
  });
}

async function setUpTom(page: Page) {
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("radio", { name: "Male", exact: true }).check();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
}

test("no Kokoro model request before the first spoken line", async ({ page }) => {
  await prepare(page);
  const kokoro = await watchKokoro(page);
  const bodies = await voiceServer(page);
  await page.goto("/");
  await setUpTom(page);
  // The app is up and the voice server is awake. A download that was going to start at startup would have by now.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  expect(kokoro).toEqual([]);
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  await expect.poll(() => bodies.map((b) => b.text)).toContain("Hello there");
  await page.waitForTimeout(1000);
  // The voice server made the line, so the backup voice is still not needed.
  expect(kokoro).toEqual([]);
  expect(await spoken(page)).toEqual([]);
});

test("Kokoro is requested after the voice server fails once, and that line is said by the device voice at once", async ({ page }) => {
  await prepare(page);
  const kokoro = await watchKokoro(page);
  await voiceServer(page, "fail");
  await page.goto("/");
  await setUpTom(page);
  await page.waitForLoadState("networkidle");
  expect(kokoro).toEqual([]);
  await page.getByLabel("Type a reply").fill("Hello there");
  const asked = Date.now();
  await page.keyboard.press("Enter");
  // Not after the 2 s wait: a 503 is an answer.
  await expect.poll(() => spoken(page), { timeout: 5000 }).toContain("Hello there");
  expect(Date.now() - asked).toBeLessThan(1500);
  await expect(page.getByText("Said in this device's voice this time.")).toBeVisible();
  await expect.poll(() => kokoro.length).toBeGreaterThan(0);
});

test("a missing session (401) is said by the device voice at once, and the backup voice starts loading for the next line", async ({ page }) => {
  await prepare(page);
  const kokoro = await watchKokoro(page);
  await voiceServer(page, "session");
  await page.goto("/");
  await setUpTom(page);
  await page.getByLabel("Type a reply").fill("Hello there");
  const asked = Date.now();
  await page.keyboard.press("Enter");
  await expect.poll(() => spoken(page), { timeout: 5000 }).toContain("Hello there");
  expect(Date.now() - asked).toBeLessThan(1500);
  await page.waitForTimeout(1500);
  // The wake call was refused at open: the backup voice loads at once, so a later line need not wait for it.
  await expect.poll(() => kokoro.length).toBeGreaterThan(0);
});

test("a data saver keeps Kokoro away when the voice server refuses the session", async ({ page }) => {
  await prepare(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true }));
  const kokoro = await watchKokoro(page);
  await voiceServer(page, "session");
  await page.goto("/");
  await setUpTom(page);
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  await expect.poll(() => spoken(page), { timeout: 5000 }).toContain("Hello there");
  await page.waitForTimeout(1500);
  expect(kokoro).toEqual([]);
});

test("a data saver keeps Kokoro away even after the voice server fails", async ({ page }) => {
  await prepare(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true }));
  const kokoro = await watchKokoro(page);
  await voiceServer(page, "fail");
  await page.goto("/");
  await setUpTom(page);
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  await expect.poll(() => spoken(page), { timeout: 5000 }).toContain("Hello there");
  await page.waitForTimeout(1500);
  expect(kokoro).toEqual([]);
});

test("plays an Ogg Opus clip, which Chromium asks for", async ({ page }) => {
  await prepare(page);
  await watchAudio(page);
  const bodies = await voiceServer(page, { type: "audio/ogg", body: OPUS });
  await page.goto("/");
  await setUpTom(page);
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  // The tone is 6000 samples at 24 kHz; Web Audio was handed the decoded clip.
  await expect.poll(async () => (await played(page)).some((n) => n > 4000 && n < 9000)).toBe(true);
  expect(bodies.map((b) => b.format)).toEqual(["opus"]);
  expect(await spoken(page)).toEqual([]);
});

test("plays an MP3 clip, which a browser that can't play Ogg Opus asks for", async ({ page }) => {
  await prepare(page);
  await watchAudio(page);
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.canPlayType = () => "";
  });
  const bodies = await voiceServer(page, { type: "audio/mpeg", body: MP3 });
  await page.goto("/");
  await setUpTom(page);
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await played(page)).some((n) => n > 4000 && n < 9000)).toBe(true);
  expect(bodies.map((b) => b.format)).toEqual(["mp3"]);
  expect(await spoken(page)).toEqual([]);
});

test("a tap plays one-sample silent buffers to unlock audio until the context is running, then stops", async ({ page }) => {
  await prepare(page);
  await watchAudio(page);
  await voiceServer(page);
  await page.goto("/");
  await setUpTom(page);
  const silent = async () => (await played(page)).filter((n) => n === 1).length;
  // A tap is pointerdown, pointerup and click, each of which tries; a few more only if the context was slow to start.
  const first = await silent();
  expect(first).toBeGreaterThanOrEqual(1);
  expect(first).toBeLessThanOrEqual(6);
  // Setting up took many more taps and key presses: the context was running, so none of them added one.
  await page.mouse.click(5, 5);
  await page.keyboard.press("Shift");
  expect(await silent()).toBe(first);
});

test("only the first reply's clip is made ahead; hovering or focusing another makes it", async ({ page }) => {
  await prepare(page);
  const bodies = await voiceServer(page);
  await startWithMaya(page);
  await theySaid(page, "What size?");
  await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
  await expect.poll(() => bodies.map((b) => b.text)).toEqual(["Large, please."]);
  await page.waitForTimeout(500);
  expect(bodies.map((b) => b.text)).toEqual(["Large, please."]);

  await page.getByRole("button", { name: "Hi Sam, my usual please." }).hover();
  await expect.poll(() => bodies.map((b) => b.text)).toEqual(["Large, please.", "Hi Sam, my usual please."]);

  await page.getByRole("button", { name: "What sizes do you have?" }).focus();
  await expect.poll(() => bodies.map((b) => b.text)).toEqual(["Large, please.", "Hi Sam, my usual please.", "What sizes do you have?"]);

  // Tapping one that was prefetched asks for nothing more.
  await page.getByRole("button", { name: "Hi Sam, my usual please." }).click();
  await page.waitForTimeout(500);
  expect(bodies).toHaveLength(3);
});
