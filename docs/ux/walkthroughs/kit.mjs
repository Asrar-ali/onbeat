// OnBeat walkthrough kit: small Playwright helpers for walking the app as a real user and taking screenshots.
// Plain ESM, run with `node your-script.mjs` from anywhere (playwright is resolved from the worktree's node_modules).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../../package.json"));
const { chromium } = require("@playwright/test");

export const BASE_URL = process.env.ONBEAT_URL ?? "http://localhost:3200";
export const SIZES = {
  phone: { width: 390, height: 844 },
  "small-phone": { width: 320, height: 640 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1280, height: 800 },
};

async function attempt(what, fn) {
  try {
    return await fn();
  } catch (err) {
    const e = new Error(`[kit] ${what} failed: ${String(err?.message ?? err).split("\n")[0]}`);
    e.cause = err;
    throw e;
  }
}
const slug = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "shot";

/**
 * start({ width, height, name, colorScheme }).
 * width may also be a preset name ("phone" | "small-phone" | "tablet" | "desktop"), or pass size: "phone".
 */
export async function start(opts = {}) {
  const preset = SIZES[opts.size] ?? SIZES[opts.width];
  const width = preset?.width ?? (typeof opts.width === "number" ? opts.width : 390);
  const height = preset?.height ?? opts.height ?? 844;
  const name = opts.name ?? "walkthrough";
  const dir = path.join(here, "shots", name);
  mkdirSync(dir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width, height },
    baseURL: BASE_URL,
    colorScheme: opts.colorScheme ?? "light",
    // New sessions are capped per address; each run pretends to be a different visitor (as the repo e2e tests do).
    extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${1 + Math.floor(Math.random() * 250)}` },
    permissions: [], // microphone stays off
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  const log = [];
  const steps = [];
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await installStubs(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });

  let n = 0;
  let lastShot = null;
  return {
    browser, context, page, log, dir, steps,
    /** Full-page numbered PNG; returns its path. */
    async shot(label = "shot") {
      n += 1;
      const file = path.join(dir, `${String(n).padStart(2, "0")}-${slug(label)}.png`);
      await page.waitForTimeout(300); // let fades finish
      await page.screenshot({ path: file, fullPage: true });
      lastShot = file;
      return file;
    },
    /** Times fn and records it (with the last screenshot taken inside) in steps.json. */
    async step(label, fn) {
      const t0 = Date.now();
      lastShot = null;
      const rec = { label, ms: 0, screenshot: null, error: null };
      steps.push(rec);
      try {
        return await fn();
      } catch (err) {
        rec.error = String(err?.message ?? err).split("\n")[0];
        throw err;
      } finally {
        rec.ms = Date.now() - t0;
        rec.screenshot = lastShot;
      }
    },
    async finish() {
      writeFileSync(path.join(dir, "steps.json"), JSON.stringify({ name, viewport: { width, height }, steps, log }, null, 2));
      await browser.close();
    },
  };
}

/** No model downloads, no voice server, and a speechSynthesis that records every line in window.__spoken. */
async function installStubs(page) {
  await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (r) => r.abort());
  await page.route("**/api/speak**", (r) =>
    r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }),
  );
  await page.addInitScript(() => {
    const spoken = [];
    window.__spoken = spoken;
    const synth = {
      speaking: false, pending: false, paused: false,
      getVoices: () => [], cancel() {}, pause() {}, resume() {},
      addEventListener() {}, removeEventListener() {},
      speak(u) {
        spoken.push(u.text);
        setTimeout(() => u.onend && u.onend(new Event("end")), 30);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  });
}

/** What has been spoken so far (array of strings). */
export const spoken = (page) => page.evaluate(() => window.__spoken ?? []);

const btn = (page, name) => page.getByRole("button", { name, exact: true });

/**
 * First-run setup through the real UI. Ends on the conversation screen with the energy question dismissed.
 * abilities: map of field -> on-screen choice, e.g. { hands: "Left hand only", reading: "Short sentences", input: "A switch" }
 *   (fields: typing, hands, speech, hearing, vision, reading, input; only the values are clicked).
 * people / places: [{ name, text }]. voice: name of a voice option to try on the voice step (optional).
 */
export async function setupProfile(page, { name, about = "", abilities, people = [], places = [], voice } = {}) {
  return attempt("setupProfile", async () => {
    await page.getByLabel("What's your name?").fill(name);
    await btn(page, "Next").click();
    if (about) await page.getByLabel("About you", { exact: true }).fill(about);
    await btn(page, "Next").click();
    if (abilities && Object.keys(abilities).length) {
      for (const choice of Object.values(abilities)) await page.getByRole("radio", { name: choice, exact: true }).check();
      await btn(page, "Next").click();
    } else {
      await btn(page, "Skip").click();
    }
    if (voice) await page.getByRole("radio", { name: voice }).check().catch(() => {});
    await btn(page, "Next").click(); // voice step
    for (const p of people) {
      await page.locator("#person-name").fill(p.name);
      await page.locator("#person-text").fill(p.text ?? "");
      await btn(page, "Add person").click();
    }
    for (const p of places) {
      await page.locator("#place-name").fill(p.name);
      await page.locator("#place-text").fill(p.text ?? "");
      await btn(page, "Add place").click();
    }
    await btn(page, "Finish").click();
    await page.getByLabel("Type a reply").waitFor({ timeout: 30000 });
    await energyCheckIn(page, "skip");
  });
}

/** Adds a partner line with "+ They said". */
export async function theySaid(page, text) {
  return attempt(`theySaid("${text}")`, async () => {
    await btn(page, "They said").click();
    await page.getByLabel("What they said").fill(text);
    await btn(page, "Add").click();
  });
}

const REPLY_SEL = '#replies button[aria-keyshortcuts]:not([aria-keyshortcuts^="Alt"])';

async function readReplies(page) {
  return page.$$eval(REPLY_SEL, (bs) => bs.map((b) => (b.innerText || "").trim().replace(/^\d+\s*/, "").replace(/\s+/g, " ")));
}

/**
 * Waits until numbered replies are showing and returns their texts (not the quick reactions).
 * First replies can take 10-30 s (local model). ("Replies ready" text is hidden on phones, so we wait on the buttons.)
 */
export async function waitForReplies(page, { timeoutMs = 60000 } = {}) {
  return attempt("waitForReplies", async () => {
    const paused = page.getByText(/Suggestions are paused/).first();
    const first = page.locator(REPLY_SEL).first();
    const winner = await Promise.race([
      first.waitFor({ timeout: timeoutMs }).then(() => "replies"),
      paused.waitFor({ timeout: timeoutMs }).then(() => "paused"),
    ]);
    if (winner === "paused") {
      throw new Error('the app says "Suggestions are paused" (server rate limit or no model); wait a minute and rerun, or use speakTyped');
    }
    await page.waitForTimeout(500);
    return readReplies(page);
  });
}

/** Speaks reply number `index` (1-based). Returns its text. */
export async function pickReply(page, index = 1) {
  return attempt(`pickReply(${index})`, async () => {
    const before = (await spoken(page)).length;
    const texts = await readReplies(page);
    if (!texts[index - 1]) throw new Error(`only ${texts.length} replies are showing`);
    // The type box has focus after "+ They said"; leaving it re-lays out the tray, and a click made during that is lost.
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(400);
    await page.locator(REPLY_SEL).nth(index - 1).click();
    await page.waitForFunction((n) => (window.__spoken?.length ?? 0) > n, before, { timeout: 10000 });
    return texts[index - 1];
  });
}

/** Types into "Type a reply" and presses Speak. */
export async function speakTyped(page, text) {
  return attempt(`speakTyped("${text}")`, async () => {
    const before = (await spoken(page)).length;
    await page.getByLabel("Type a reply").fill(text);
    // On phones the first click can be lost while the tray re-lays out after the keyboard-sized focus change: retry once.
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(400);
      await btn(page, "Speak").click();
      const ok = await page
        .waitForFunction((n) => (window.__spoken?.length ?? 0) > n, before, { timeout: 3000 })
        .then(() => true, () => false);
      if (ok) return;
    }
    throw new Error("nothing was spoken after pressing Speak");
  });
}

async function openMenuIfNeeded(page, entry) {
  if (await entry.isVisible().catch(() => false)) return;
  // Wide screens: a "More" button. Phones: the profile-name button (first collapsed menu button that is not "Where and who").
  const more = page.getByRole("button", { name: /^More(,|$)/ });
  if (await more.isVisible().catch(() => false)) {
    await more.click();
  } else {
    const menus = page.locator('button[aria-expanded="false"][aria-controls$="-panel"]');
    const count = await menus.count();
    for (let i = 0; i < count; i++) {
      const label = ((await menus.nth(i).getAttribute("aria-label")) ?? (await menus.nth(i).innerText())).trim();
      if (!/^Where and who/.test(label) && (await menus.nth(i).isVisible())) {
        await menus.nth(i).click();
        break;
      }
    }
  }
  await entry.waitFor({ timeout: 5000 }).catch(() => {});
}

export async function openSettings(page) {
  return attempt("openSettings", async () => {
    const entry = btn(page, "Settings");
    await openMenuIfNeeded(page, entry);
    await entry.click();
    await page.getByRole("dialog", { name: "Settings" }).waitFor();
  });
}

/** Presses a top-bar entry, going through "More" when the bar has one. e.g. "Read a letter or form", "Share on their phone". */
export async function openMore(page, entryName) {
  return attempt(`openMore("${entryName}")`, async () => {
    const entry = btn(page, entryName);
    await openMenuIfNeeded(page, entry);
    await entry.click();
  });
}

export async function openAsk(page) {
  await openMore(page, "Ask OnBeat");
  return attempt("openAsk", () => page.getByRole("heading", { name: "Ask OnBeat" }).waitFor());
}

/** Sets place / person / situation pack by visible option label. Handles the phone's "Where and who" sheet. */
export async function setContext(page, { place, person, pack } = {}) {
  return attempt("setContext", async () => {
    const sheetBtn = page.getByRole("button", { name: /^Where and who/ });
    const onSheet = await sheetBtn.isVisible().catch(() => false);
    let scope = page;
    if (onSheet) {
      await sheetBtn.click();
      scope = page.getByRole("dialog", { name: "Where and who" });
    }
    const pick = async (label, v) => {
      const sel = scope.getByLabel(label).first();
      const opts = await sel.evaluate((el) => [...el.options].map((o) => ({ value: o.value, text: o.text })));
      const want = String(v).toLowerCase();
      const hit =
        opts.find((o) => o.text.toLowerCase() === want || o.value === v) ??
        opts.find((o) => o.text.toLowerCase().includes(want));
      if (!hit) throw new Error(`no "${v}" in ${label}: ${opts.map((o) => o.text).join(", ")}`);
      await sel.selectOption(hit.value);
    };
    if (place !== undefined) await pick("Place", place);
    if (person !== undefined) await pick("Talking with", person);
    if (pack !== undefined) await pick("Situation", pack);
    if (onSheet) await scope.getByRole("button", { name: "Done", exact: true }).click();
  });
}

/** Answers "How is your energy today?" if it is showing (waits 2.5 s for it). Returns whether it was there. */
export async function energyCheckIn(page, level = "skip") {
  return attempt(`energyCheckIn(${level})`, async () => {
    const q = page.getByRole("group", { name: "How is your energy today?" });
    await q.waitFor({ timeout: 2500 }).catch(() => {});
    if (!(await q.isVisible().catch(() => false))) return false;
    const label = { good: "Good", okay: "Okay", low: "Low", skip: "Skip" }[level];
    await q.getByRole("button", { name: label }).click();
    return true;
  });
}

/** Text of the switch-scan position ("Replies", "Menu", ...), or null when the switch bar is not showing. */
export async function scanPosition(page) {
  const w = page.getByRole("group", { name: "Switch controls" }).getByRole("status");
  return (await w.isVisible().catch(() => false)) ? await w.textContent() : null;
}

/** Presses a key. In step scan: Space = next, Enter = select, Escape = back out. */
export async function keyStep(page, key) {
  return attempt(`keyStep(${key})`, async () => {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  });
}

/** Presses the on-screen switch bar button n times ("Next" by default; pass "Select" to select). */
export async function pressSwitch(page, n = 1, which = "Next") {
  return attempt(`pressSwitch(${n}, ${which})`, async () => {
    for (let i = 0; i < n; i++) {
      await page.getByRole("button", { name: which, exact: true }).first().click();
      await page.waitForTimeout(150);
    }
  });
}

/** Stores the scan mode ("step" | "auto") and reloads. Call before setupProfile so a switch user starts in that mode. */
export async function setScanMode(page, mode = "step") {
  await page.evaluate((m) => localStorage.setItem("onbeat:scan-mode", m), mode);
  await page.reload({ waitUntil: "domcontentloaded" });
}
