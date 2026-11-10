// Walkthrough 02: Lena, spinal cord injury (C5), one head switch. Tablet 820x1180.
// Once scanning is on, every action is a switch press (the on-screen "Select" bar, counted).
// Waiting for the highlight to travel is time, not a press. Setup (profile) is done by pointer, as a supporter would.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { start, setupProfile, theySaid, waitForReplies, spoken, scanPosition, setScanMode, pressSwitch } from "./kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const STORY = "02-lena-switch";
let presses = 0;
const notes = [];

/** One switch press on "Select". */
async function select(page) {
  await pressSwitch(page, 1, "Select");
  presses += 1;
}

/** Watch the highlight (auto mode moves it by itself) until its status matches, then press Select. Throws if it never comes. */
async function scanSelect(page, re, { maxMs = 60000, what = re.toString() } = {}) {
  const t0 = Date.now();
  const seen = [];
  let cur = "";
  while (Date.now() - t0 < maxMs) {
    cur = (await scanPosition(page)) ?? "";
    if (seen.at(-1) !== cur) seen.push(cur);
    if (re.test(cur)) break;
    await page.waitForTimeout(80);
  }
  if (!re.test(cur)) {
    throw new Error(`scan never reached ${what} in ${maxMs} ms; saw: ${[...new Set(seen)].join(" > ")}`);
  }
  const waitS = ((Date.now() - t0) / 1000).toFixed(1);
  await select(page);
  notes.push(`${what}: highlight waited ${waitS} s; path ${[...new Set(seen)].join(" > ")}`);
  return Number(waitS);
}

/** Like scanSelect but presses nothing: reports whether the highlight ever reaches the item. */
async function canReach(page, re, what, maxMs) {
  const t0 = Date.now();
  const seen = [];
  let cur = "";
  while (Date.now() - t0 < maxMs) {
    cur = (await scanPosition(page)) ?? "";
    if (seen.at(-1) !== cur) seen.push(cur);
    if (re.test(cur)) break;
    await page.waitForTimeout(80);
  }
  const found = re.test(cur);
  notes.push(`${what}: ${found ? "reached" : "NOT reached"} in ${((Date.now() - t0) / 1000).toFixed(1)} s; statuses seen: ${[...new Set(seen)].join(" > ")}`);
  return found;
}

const k = await start({ width: "tablet", name: STORY });
const rows = [];
async function timed(label, fn) {
  const p0 = presses;
  const t0 = Date.now();
  let err = null;
  try {
    return await k.step(label, fn);
  } catch (e) {
    err = e.message;
    throw e;
  } finally {
    rows.push({ label, presses: presses - p0, seconds: ((Date.now() - t0) / 1000).toFixed(1), error: err });
  }
}

try {
  const page = k.page;

  await timed("Setup by supporter (pointer): name, abilities, scan auto", async () => {
    await setScanMode(page, "auto");
    await setupProfile(page, {
      name: "Lena",
      abilities: { typing: "Slowly", hands: "Neither hand is steady", input: "A switch" },
    });
    await k.shot("conversation-after-setup");
  });

  // ---------- Story A: conversation ----------
  await timed("A: friend asks (typed by tester, not Lena)", async () => {
    await theySaid(page, "Want to watch the game tonight?");
    await k.shot("friend-asks");
  });

  let replies = [];
  await timed("A: replies appear (model wait, no press)", async () => {
    replies = await waitForReplies(page, { timeoutMs: 120000 });
    notes.push(`replies: ${replies.join(" | ")}`);
    await k.shot("replies-ready");
  });

  await timed("A: scan to reply 1 and select (Replies group, then reply)", async () => {
    const want = replies[0];
    const esc = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await scanSelect(page, /^Replies/, { what: "Replies group" });
    await scanSelect(page, new RegExp(esc), { what: `reply "${want}"` });
    await page.waitForTimeout(400);
    await k.shot("reply-selected");
  });
  notes.push(`spoken after reply: ${(await spoken(page)).join(" | ")}`);

  await timed("A: floor line 'Wait, I have more.' (Quick lines group, then line)", async () => {
    await scanSelect(page, /^Quick lines/, { what: "Quick lines group" });
    await scanSelect(page, /Wait, I have more/, { what: "floor line" });
    await page.waitForTimeout(400);
    await k.shot("floor-line-said");
  });

  await timed("A: stop voice mid-sentence (look for Stop on the bar)", async () => {
    // Speech is stubbed in this kit and ends in ~30 ms, so Stop may never be on the bar. Look, press nothing.
    const reached = await canReach(page, /^Stop$/, "Stop on the bar during speech", 1500);
    await k.shot("stop-check");
    notes.push(`Stop reachable during the stub speech window: ${reached}`);
  });

  // ---------- Story B: paperwork ----------
  await timed("B: open profile menu by switch (Menu region, then profile button)", async () => {
    await scanSelect(page, /^Menu$/, { what: "Menu region" });
    await scanSelect(page, /^Lena$/, { what: "profile menu button" });
    await page.waitForTimeout(400);
    await k.shot("menu-open");
  });

  const readReachable = await timed("B: can the switch reach Read a letter or form? (no press)", async () => {
    const ok = await canReach(page, /Read a letter or form/, "Read a letter or form (sheet open)", 20000);
    await k.shot("read-by-switch-check");
    return ok;
  });
  const settingsReachable = await timed("B: can the switch reach Settings? (no press)", async () => {
    const ok = await canReach(page, /^Settings$/, "Settings (sheet open)", 15000);
    await k.shot("settings-by-switch-check");
    return ok;
  });
  notes.push(`sheet items reachable by switch: Read a letter or form=${readReachable}, Settings=${settingsReachable}`);

  // Story B cannot continue by switch past this point. Read-and-fill is not reached, so the upload, the
  // plain-language summary and the three approvals are not run. Recorded as a blocker in the report.

  // ---------- Story C: emergency (top bar) ----------
  await timed("C: Emergency by switch (one press)", async () => {
    await scanSelect(page, /^Emergency$/, { what: "Emergency", maxMs: 20000 });
    await page.waitForTimeout(800);
    await k.shot("emergency-card");
  });
  notes.push(`spoken after emergency: ${(await spoken(page)).join(" | ")}`);

  await timed("C: can the switch reach Stop or Close on the emergency card? (no press)", async () => {
    const ok = await canReach(page, /^(Stop|Close emergency card|Close)$/, "Stop/Close on emergency card", 15000);
    await k.shot("emergency-stop-check");
    notes.push(`emergency card Stop/Close reachable by switch: ${ok}`);
  });

  console.log("DONE", k.dir);
} catch (err) {
  await k.shot("failure").catch(() => {});
  console.error("FAIL", err.message);
  notes.push(`FAIL: ${err.message}`);
  process.exitCode = 1;
} finally {
  writeFileSync(path.join(here, "shots", STORY, "run.json"), JSON.stringify({ rows, presses, notes, log: k.log }, null, 2));
  await k.finish();
  console.log(JSON.stringify({ rows, presses, notes }, null, 2));
}
