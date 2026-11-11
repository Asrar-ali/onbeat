// Round 2 walkthrough 02: Lena, spinal cord injury (C5), one head switch. Tablet 820x1180, light mode.
// Once scanning is on, every action is a switch press made with the kit's scanSelect / keyStep (counted).
// Waiting for the highlight to travel is time, not a press. Setup is by pointer (a supporter does it).
// Three sessions: (1) auto scan: Story A and the menu attempt; (2) auto scan, fresh profile: Story C;
// (3) step scan, fresh profile: the paperwork route (Story B) and the Space-key check on the Menu control.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  start, setupProfile, theySaid, waitForReplies, spoken, scanPosition, setScanMode, scanSelect, keyStep,
} from "./kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const STORY = "02-lena-switch-r2";
const FORM = path.join(here, "fixtures", "ontario-disability-support-application.pdf");
const ABOUT = "I'm Lena. Born 14 March 1992. I live at 12 Shore Road, Thunder Bay. My phone is 807-555-0199. My main condition is a spinal cord injury (C5).";
const ABILITIES = { input: "A switch", hands: "Neither hand is steady", typing: "Slowly" };
const rows = [];
const notes = [];
let presses = 0;
let k = null;

/** A switch press through the kit. In auto, scanSelect presses once when the highlight is on the target. */
async function sw(re, what, opts = {}) {
  const mode = opts.mode ?? "auto";
  const n = await scanSelect(k.page, re, { ...opts, mode });
  presses += n;
  notes.push(`[${mode}] ${what}: ${n} press(es); bar was "${(await scanPosition(k.page)) ?? "(no bar)"}" after`);
  return n;
}

/** Times a block as a step and records its presses, seconds and any error. Errors do not stop the run. */
async function timed(label, fn) {
  const p0 = presses;
  const t0 = Date.now();
  let err = null;
  try {
    return await k.step(label, fn);
  } catch (e) {
    err = e.message.split("\n")[0];
    notes.push(`ERROR in "${label}": ${err}`);
    await k.shot(`error-${label.slice(0, 24)}`).catch(() => {});
    return undefined;
  } finally {
    rows.push({ label, presses: presses - p0, seconds: ((Date.now() - t0) / 1000).toFixed(1), error: err });
  }
}

async function session(name, mode) {
  if (k) await k.finish();
  k = await start({ width: "tablet", name });
  await setScanMode(k.page, mode);
  await setupProfile(k.page, { name: "Lena", about: ABOUT, abilities: ABILITIES });
  await k.shot("conversation-after-setup");
}

try {
  // ---------- Session 1: auto scan, Story A and the menu ----------
  await session(STORY, "auto"); // setup by pointer, not timed
  const page = () => k.page;

  await timed("A: friend asks (typed by tester, not Lena)", async () => {
    await theySaid(page(), "Want to watch the game tonight?");
    await k.shot("friend-asks");
  });

  let replies = [];
  await timed("A: replies appear (model wait, no press)", async () => {
    replies = await waitForReplies(page(), { timeoutMs: 120000 });
    notes.push(`replies: ${replies.join(" | ")}`);
    await k.shot("replies-ready");
  });

  await timed("A: reply 1 by switch (Replies group, then reply)", async () => {
    await sw(/^Replies/, "Replies group");
    await sw(new RegExp(replies[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "reply 1");
    await page().waitForTimeout(400);
    await k.shot("reply-selected");
  });

  await timed("A: floor line 'Wait, I have more.' by switch", async () => {
    await sw(/^Floor lines/, "Floor lines group");
    await sw(/Wait, I have more/, "floor line");
    await page().waitForTimeout(400);
    await k.shot("floor-line-said");
  });

  await timed("A: stop the voice mid-sentence (speech lengthened to 8 s in the test page)", async () => {
    // The kit's speech stub ends in ~30 ms, so Stop would never show. Only this test page's speak is lengthened.
    await page().evaluate(() => {
      window.speechSynthesis.speak = (u) => {
        window.__spoken.push(u.text);
        setTimeout(() => u.onend && u.onend(new Event("end")), 8000);
      };
    });
    await sw(/^Floor lines/, "Floor lines group (long line)");
    await sw(/Wait, I have more/, "floor line to start a long speech");
    await page().waitForTimeout(500);
    await k.shot("speaking-stop-check");
    await sw(/^Stop$/, "Stop while speaking", { maxMs: 4000 });
    await page().waitForTimeout(400);
    await k.shot("after-stop");
  });

  await timed("B: open the profile menu by switch (auto)", async () => {
    await sw(/^Menu$/, "Menu group");
    await page().waitForTimeout(300);
    await k.shot("menu-group-lit");
  });

  await timed("B: reach the profile button and 'Read a letter or form' by switch (auto, no press)", async () => {
    // Watch only: the highlight is given 20 s to reach the profile button, then the menu item.
    const seen = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      const s = (await scanPosition(page())) ?? "";
      if (seen.at(-1) !== s) seen.push(s);
      await page().waitForTimeout(60);
    }
    notes.push(`auto, 20 s after Menu was selected, statuses: ${[...new Set(seen)].join(" > ")}`);
    await k.shot("menu-auto-trace");
  });

  // ---------- Session 2: auto scan, fresh profile, Story C ----------
  await session(`${STORY}-emergency`, "auto"); // fresh profile, setup by pointer, not timed

  await timed("C: Emergency by switch, first press", async () => {
    await sw(/^Emergency$/, "Emergency (first press)", { maxMs: 60000 });
    await page().waitForTimeout(800);
    await k.shot("emergency-first-press");
  });
  notes.push(`spoken after first Emergency press: ${(await spoken(page())).join(" | ")}`);

  await timed("C: Emergency confirm, second press", async () => {
    await sw(/Press again/, "Emergency confirm", { maxMs: 40000 });
    await page().waitForTimeout(800);
    await k.shot("emergency-card");
  });

  await timed("C: Stop speaking by switch", async () => {
    await sw(/^Stop speaking$/, "Stop speaking on the card", { maxMs: 40000 });
    await page().waitForTimeout(400);
    await k.shot("emergency-stopped");
  });

  await timed("C: Close the card by switch", async () => {
    await sw(/^Close$/, "Close the card", { maxMs: 40000 });
    await page().waitForTimeout(400);
    await k.shot("emergency-closed");
  });

  // ---------- Session 3: step scan, fresh profile, paperwork route ----------
  await session(`${STORY}-paperwork`, "step"); // fresh profile, setup by pointer, not timed

  await timed("B (step): open the profile menu by switch (Menu group, then profile button)", async () => {
    await sw(/^Menu$/, "Menu group (step)", { mode: "step" });
    await sw(/^Lena$/, "profile menu button (step)", { mode: "step" });
    await page().waitForTimeout(400);
    await k.shot("menu-open-step");
  });

  await timed("B (step): reach and select Read a letter or form by switch", async () => {
    // Step mode: the kit presses the bar Next until the item is lit, then Select. Every press is counted.
    await sw(/^Read a letter or form$/, "Read a letter or form (Next presses, then Select)", { mode: "step", maxMs: 60000 });
    await page().waitForTimeout(500);
    await k.shot("read-screen");
  });

  await timed("B: upload the form (pointer, a switch cannot pick a file)", async () => {
    await page().getByLabel(/Choose a letter or form/).setInputFiles(FORM);
    await k.shot("form-uploaded");
  });

  await timed("B: plain-language summary (wait, no press)", async () => {
    await page().getByText("What it says").waitFor({ timeout: 120000 });
    await k.shot("summary");
  });

  await timed("B: 'Fill in the form with me' by switch", async () => {
    await sw(/^Fill in the form with me$/, "Fill in the form", { mode: "step", maxMs: 60000 });
    await k.shot("field-1");
  });

  for (let f = 1; f <= 3; f++) {
    await timed(`B: field ${f}: 'Use this answer' by switch`, async () => {
      await sw(/^Use this answer$/, `field ${f} Use this answer`, { mode: "step", maxMs: 60000 });
      await k.shot(`field-${f}-answered`);
    });
  }
} catch (err) {
  await k?.shot("failure").catch(() => {});
  console.error("FAIL", err.message);
  notes.push(`FAIL: ${err.message}`);
  process.exitCode = 1;
} finally {
  if (k) {
    writeFileSync(path.join(here, "shots", STORY, "run.json"), JSON.stringify({ rows, presses, notes }, null, 2));
    await k.finish();
  }
  console.log(JSON.stringify({ rows, presses, notes }, null, 2));
}
