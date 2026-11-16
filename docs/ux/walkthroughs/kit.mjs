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
 * First-run setup through the real UI. It has 6 steps: name, about you, abilities 1 ("how you use your phone or
 * computer"), abilities 2 ("how you talk, hear and see"), voice, people and places. Ends on the conversation screen.
 * abilities: map of field -> on-screen choice, e.g. { hands: "Left hand only", speech: "Slurred", input: "A switch" }
 *   (only the values are clicked; each is looked for on whichever abilities screen shows it). Omit it to press Skip.
 * people / places: [{ name, text }]. voice: name of a voice option to try on the voice step (optional).
 * The energy question is not asked on a profile's first day, so nothing needs dismissing here.
 */
export async function setupProfile(page, { name, about = "", abilities, people = [], places = [], voice } = {}) {
  return attempt("setupProfile", async () => {
    const wanted = abilities ? Object.values(abilities) : [];
    const found = new Set();
    const finish = btn(page, "Finish");
    await page.getByLabel("What's your name?").fill(name);
    await btn(page, "Next").click();
    for (let step = 0; step < 8; step++) {
      if (await page.getByLabel("About you", { exact: true }).isVisible().catch(() => false)) {
        if (about) await page.getByLabel("About you", { exact: true }).fill(about);
        await btn(page, "Next").click();
      } else if (await page.getByRole("heading", { name: /How do you use your phone|How do you talk, hear and see/ }).isVisible().catch(() => false)) {
        for (const choice of wanted) {
          const radio = page.getByRole("radio", { name: choice, exact: true });
          if (await radio.isVisible().catch(() => false)) {
            await radio.check();
            found.add(choice);
          }
        }
        // Skip on the first screen drops every choice and jumps to the voice; use it only when none was asked for.
        await btn(page, wanted.length ? "Next" : /^Skip( abilities)?$/).click();
      } else if (await page.getByRole("heading", { name: /How should your voice sound/ }).isVisible().catch(() => false)) {
        if (voice) await page.getByRole("radio", { name: voice }).check().catch(() => {});
        await btn(page, "Next").click();
      } else if (await page.locator("#person-name").isVisible().catch(() => false)) {
        for (const p of people) {
          await page.locator("#person-name").fill(p.name);
          await page.getByLabel("Who they are to you").fill(p.text ?? "");
          await btn(page, "Add person").click();
        }
        for (const p of places) {
          await page.locator("#place-name").fill(p.name);
          await page.getByLabel("A few words about it").fill(p.text ?? "");
          await btn(page, "Add place").click();
        }
        await finish.click();
        break;
      } else {
        await page.waitForTimeout(300);
      }
    }
    const missing = wanted.filter((c) => !found.has(c));
    if (missing.length) throw new Error(`no such ability choice on screen: ${missing.join(", ")}`);
    await page.getByLabel("Type a reply").waitFor({ timeout: 30000 });
    await energyCheckIn(page, "skip"); // only appears from a profile's second day: returns false quickly otherwise
  });
}

/** Adds a partner line with "+ They said". */
export async function theySaid(page, text) {
  return attempt(`theySaid("${text}")`, async () => {
    await btn(page, "They said").click();
    await page.getByLabel("What they said").fill(text);
    await btn(page, "Add").click();
    // From 1024 px the tray sits beside the thread and new replies wait while the pointer rests on it: move it away.
    await page.mouse.move(0, 0);
  });
}

// Numbered replies only (the quick reactions are outside this list and use Alt+n).
const REPLY_SEL = "#replies ol li button";

async function readReplies(page) {
  return page.$$eval(REPLY_SEL, (bs) =>
    bs.map((b) => (b.querySelector(".text-card")?.textContent ?? b.innerText ?? "").trim().replace(/\s+/g, " ")),
  );
}

/**
 * Waits until replies for the CURRENT line are showing and enabled (not "Thinking about replies…", not stale/aria-busy),
 * then returns their texts (not the quick reactions). Some may be labelled "From your notes" / "From your phrases":
 * see replySources(). First replies can take 10-60 s (local model). ("Replies ready" is hidden on phones, so the
 * buttons are what we wait on.)
 */
export async function waitForReplies(page, { timeoutMs = 60000 } = {}) {
  return attempt("waitForReplies", async () => {
    await page.waitForTimeout(400); // let "Thinking about replies…" take over from the previous line's replies
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const state = await page.evaluate((sel) => {
        const ol = document.querySelector("#replies ol");
        const buttons = [...document.querySelectorAll(sel)];
        const thinking = [...document.querySelectorAll("#replies *")].some(
          (e) => e.children.length === 0 && /Thinking about replies/.test(e.textContent ?? "") && e.getClientRects().length > 0,
        );
        const stale = !ol || ol.hasAttribute("data-stale") || ol.getAttribute("aria-busy") === "true";
        const enabled = buttons.length > 0 && buttons.every((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true");
        const paused = /Suggestions are paused/.test(document.body.innerText);
        return { ok: !thinking && !stale && enabled, paused, n: buttons.length };
      }, REPLY_SEL);
      if (state.ok) {
        await page.waitForTimeout(500); // fade-in
        return readReplies(page);
      }
      if (state.paused && state.n === 0) {
        throw new Error('the app says "Suggestions are paused" (server rate limit or no model); wait a minute and rerun, or use speakTyped');
      }
      await page.waitForTimeout(250);
    }
    throw new Error(`no enabled replies after ${timeoutMs} ms (still "Thinking about replies…" or stale)`);
  });
}

/** Source label under each showing reply: "notes" ("From your notes"), "phrase" ("From your phrases") or "model". */
export async function replySources(page) {
  return page.$$eval(REPLY_SEL, (bs) =>
    bs.map((b) => {
      const t = b.innerText;
      return /From your notes/.test(t) ? "notes" : /From your phrases/.test(t) ? "phrase" : "model";
    }),
  );
}

/** Speaks reply number `index` (1-based). Returns its text. Waits for the replies to be enabled first. */
export async function pickReply(page, index = 1) {
  return attempt(`pickReply(${index})`, async () => {
    const before = (await spoken(page)).length;
    await page.waitForFunction(
      (sel) => {
        const bs = [...document.querySelectorAll(sel)];
        return bs.length > 0 && bs.every((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true");
      },
      REPLY_SEL,
      { timeout: 60000 },
    );
    const texts = await readReplies(page);
    if (!texts[index - 1]) throw new Error(`only ${texts.length} replies are showing`);
    // The type box has focus after "+ They said"; leaving it re-lays out the tray, and a click made during that is lost.
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.mouse.move(0, 0);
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

/**
 * Answers "How is your energy today?" if it is showing. The question only appears from a profile's SECOND day
 * (never right after setup), so this returns false after `timeoutMs` (default 1 s) when it is not there.
 */
export async function energyCheckIn(page, level = "skip", { timeoutMs = 1000 } = {}) {
  return attempt(`energyCheckIn(${level})`, async () => {
    const q = page.getByRole("group", { name: "How is your energy today?" });
    await q.waitFor({ timeout: timeoutMs }).catch(() => {});
    if (!(await q.isVisible().catch(() => false))) return false;
    const label = { good: "Good", okay: "Okay", low: "Low", skip: "Skip" }[level];
    await q.getByRole("button", { name: label }).click();
    return true;
  });
}

// ---- Approval cards ("Needs your OK") -------------------------------------------------------------------------

const approvalCard = (page) => page.getByRole("region", { name: "Needs your OK" });

/**
 * Ticks one line of a tick-to-keep list: an approval card's lines (every line OnBeat wrote arrives unticked, tagged
 * "Added by OnBeat") or a document-import note. text: string (exact match, then substring) or RegExp.
 */
export async function tickLine(page, text) {
  return attempt(`tickLine("${text}")`, async () => {
    const card = approvalCard(page);
    const scope = (await card.isVisible().catch(() => false)) ? card : page;
    let box = scope.getByRole("checkbox", typeof text === "string" ? { name: text, exact: true } : { name: text }).first();
    if (typeof text === "string" && !(await box.count())) box = scope.getByRole("checkbox", { name: text }).first();
    await box.check();
  });
}

/**
 * Presses the approval card's go-ahead ("Do it", "Save on this phone", ...) after ticking lines.
 * lines: "all" (default: tick every unticked line), an array of line texts to tick, or "none" (tick nothing: a plain
 * "Do it" card, or lines that arrived ticked). The button stays disabled until a line is ticked on a lines card.
 * Falls back to a document-import "Keep N notes" button when no card is showing. Returns the label pressed.
 */
export async function approve(page, { lines = "all" } = {}) {
  return attempt("approve", async () => {
    const card = approvalCard(page);
    const onCard = await card.isVisible().catch(() => false);
    const scope = onCard ? card : page;
    if (!onCard && !(await page.getByRole("button", { name: /^Keep \d+ notes?$/ }).isVisible().catch(() => false))) {
      throw new Error('no "Needs your OK" card (or "Keep N notes" list) is showing');
    }
    if (Array.isArray(lines)) {
      for (const l of lines) await tickLine(page, l);
    } else if (lines === "all") {
      for (const b of await scope.getByRole("checkbox").all()) if (!(await b.isChecked())) await b.check();
    }
    let go;
    if (onCard) {
      const all = await card.getByRole("button").all();
      for (const b of all) {
        const label = ((await b.getAttribute("aria-label")) ?? (await b.textContent()) ?? "").trim();
        if (/^(Don't|Back|Done changing|Cancel|Edit:|Remove:)/.test(label)) continue;
        go = { b, label };
        break;
      }
    } else {
      const b = page.getByRole("button", { name: /^Keep \d+ notes?$/ });
      go = { b, label: ((await b.textContent()) ?? "").trim() };
    }
    if (!go) throw new Error("no go-ahead button on the approval card");
    if (await go.b.isDisabled()) throw new Error(`"${go.label}" is disabled: tick a line first (tickLine)`);
    await go.b.click();
    return go.label;
  });
}

// ---- Switch scanning -------------------------------------------------------------------------------------------
// Scan order: Replies > Floor lines > Type > Menu > Emergency. In AUTO scan any key selects whatever is lit, and
// Emergency needs a second press ("Press again to call for help"). Panels and sheets are scanned on their own,
// with their own switch bar inside; the emergency card starts on "Stop speaking", then "Close".

const switchBar = (page) => page.getByRole("group", { name: "Switch controls" }).last();

/** Text of the switch-scan position ("Replies", "Menu", ...), or null when the switch bar is not showing. */
export async function scanPosition(page) {
  const w = switchBar(page).getByRole("status");
  return (await w.isVisible().catch(() => false)) ? await w.textContent() : null;
}

/** Presses a key. In step scan: Space = next, Enter = select, Escape = back out. In auto scan any key selects. */
export async function keyStep(page, key) {
  return attempt(`keyStep(${key})`, async () => {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  });
}

/** Presses the on-screen switch bar button n times ("Next" by default; pass "Select" to select). Uses the open panel's bar if any. */
export async function pressSwitch(page, n = 1, which = "Next") {
  return attempt(`pressSwitch(${n}, ${which})`, async () => {
    for (let i = 0; i < n; i++) {
      await switchBar(page).getByRole("button", { name: which, exact: true }).click();
      await page.waitForTimeout(150);
    }
  });
}

/**
 * Selects the scan target whose highlight text matches `label` (string = exact, or RegExp), in whichever mode is stored.
 * Auto: waits for the highlight to reach it, then presses a key. Step: presses the bar's Next until it is lit, then Select.
 * Returns the number of presses made (waiting is not a press). Emergency in auto scan needs a second call with
 * "Press again to call for help".
 */
export async function scanSelect(page, label, { timeoutMs = 40000, mode } = {}) {
  return attempt(`scanSelect(${label})`, async () => {
    const m = mode ?? (await page.evaluate(() => localStorage.getItem("onbeat:scan-mode"))) ?? "auto";
    const re = typeof label === "string" ? new RegExp("^" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") : label;
    const deadline = Date.now() + timeoutMs;
    let presses = 0;
    while (Date.now() < deadline) {
      const now = (await scanPosition(page)) ?? "";
      if (re.test(now)) {
        if (m === "step") await switchBar(page).getByRole("button", { name: "Select", exact: true }).click();
        else await page.keyboard.press("x");
        return presses + 1;
      }
      if (m === "step") {
        // The bar's Next button, not the Space key: once the Menu toggle has focus, Space would click it and shut the menu.
        await switchBar(page).getByRole("button", { name: "Next", exact: true }).click();
        presses += 1;
        await page.waitForTimeout(120);
      } else {
        await page.waitForTimeout(30);
      }
    }
    throw new Error(`the highlight never reached "${label}" (last: "${await scanPosition(page)}")`);
  });
}

/** Stores the scan mode ("step" | "auto") and reloads. Call before setupProfile so a switch user starts in that mode. */
export async function setScanMode(page, mode = "step") {
  await page.evaluate((m) => localStorage.setItem("onbeat:scan-mode", m), mode);
  await page.reload({ waitUntil: "domcontentloaded" });
}
