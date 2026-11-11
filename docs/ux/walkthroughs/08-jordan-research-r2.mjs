import { readFileSync, writeFileSync } from "node:fs";
import * as K from "./kit.mjs";

const k = await K.start({ width: "phone", name: "08-jordan-research-r2" });
const { page } = k;
const spokenLines = [];
const notes = {};
let savedPath = null;

const PLACEHOLDER = /\[|to be added|researcher name|REB number|Join a study|Research study|study code/i;

async function hiddenCheck(label) {
  const hits = await page.evaluate(() => {
    const text = document.body.innerText;
    return text.split("\n").filter((l) => /\[|to be added|researcher name|REB number|Join a study|Research study|study code|Ethics approval/i.test(l));
  });
  return { label, hits };
}

// The "Did you mean ...?" card appears when a tap lands near two controls (this profile has confirmAmbiguous on).
// The person has to choose; the script chooses the option it meant and logs it.
notes.didYouMean = [];
// Answers the card if it is up: picks the option the person meant (exact text, else the option that starts with it).
// Choosing "Neither" would drop the tap, so it is never used here.
async function answer(meant) {
  for (let i = 0; i < 3; i++) {
    const dlg = page.getByRole("alertdialog", { name: "Did you mean?" });
    if (!(await dlg.isVisible().catch(() => false))) return;
    const offered = await dlg.evaluate((el) => [...el.querySelectorAll("button")].map((b) => b.textContent.trim()));
    notes.didYouMean.push({ meant, offered });
    const pick = offered.find((t) => t === meant) ?? offered.find((t) => meant.startsWith(t) || t.startsWith(meant.slice(0, 20)));
    // Nothing the person meant is offered: "Neither" drops the tap, which is what a person would do too. Logged.
    if (!pick) notes.didYouMean.push({ neither: true, meant, offered });
    const choose = pick ?? "Neither";
    await dlg.evaluate((el, want) => {
      const b = [...el.querySelectorAll("button")].find((x) => x.textContent.trim() === want);
      b?.click();
    }, choose);
    await page.waitForTimeout(400);
  }
}

async function theySaidSafe(text) {
  await page.getByRole("button", { name: "They said", exact: true }).click();
  await answer("They said");
  await page.getByLabel("What they said").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await answer("Add");
  await page.mouse.move(0, 0);
}

async function speakSafe(text) {
  const before = await page.evaluate(() => (window.__spoken ?? []).length);
  await page.getByLabel("Type a reply").fill(text);
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await answer("Speak");
  await page.waitForFunction((n) => (window.__spoken?.length ?? 0) > n, before, { timeout: 10000 });
}

async function pickSafe(index) {
  const texts = await page.$$eval("#replies ol li button", (bs) =>
    bs.map((b) => (b.querySelector(".text-card")?.textContent ?? b.innerText ?? "").trim().replace(/\s+/g, " ")),
  );
  const text = texts[index - 1];
  const before = await page.evaluate(() => (window.__spoken?.length ?? 0));
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.locator("#replies ol li button").nth(index - 1).click();
  await answer(text);
  await page.waitForFunction((n) => (window.__spoken?.length ?? 0) > n, before, { timeout: 10000 });
  return text;
}

async function openProfileMenu() {
  const buttons = page.locator('button[aria-expanded="false"][aria-controls$="-panel"]');
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    const label = ((await b.getAttribute("aria-label")) ?? (await b.innerText())).trim();
    if (/^Raj/.test(label) && (await b.isVisible())) {
      // Keyboard activation (detail 0): a pointer tap next to the Menu button opens the "Did you mean?" card.
      await b.focus();
      await page.keyboard.press("Enter");
      return label;
    }
  }
  throw new Error("profile menu button for Raj not found");
}

try {
  await k.step("setup Raj profile", async () => {
    await K.setupProfile(page, {
      name: "Raj",
      about: "I had a stroke. I understand everything. Words are hard. Give me time.",
      abilities: { hands: "Left hand only", reading: "Only key words", typing: "Slowly", speech: "Slurred" },
      people: [{ name: "Maria", text: "my physio" }],
      places: [{ name: "Physio clinic", text: "" }],
    });
  });
  await k.shot("conversation after setup");

  // Story: the study join must be hidden everywhere on this server (no NEXT_PUBLIC_STUDY_* set).
  await k.step("check conversation screen for study text", async () => {
    notes.convHits = await hiddenCheck("conversation");
  });

  await k.step("check profile menu has no Research row", async () => {
    notes.menuLabel = await openProfileMenu();
    await page.getByRole("button", { name: "Settings", exact: true }).waitFor();
    notes.menuResearchRows = await page.getByRole("button", { name: /Research study|Join a study/ }).count();
    notes.menuHits = await hiddenCheck("profile menu");
    await k.shot("profile menu open");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  });

  await k.step("check Settings has no study section", async () => {
    await K.openSettings(page);
    notes.settingsResearchButtons = await page.getByRole("button", { name: /Join a study|Research study|Save study file|Leave the study/ }).count();
    notes.settingsHits = await hiddenCheck("settings");
    await k.shot("settings all the way down");
    await page.getByRole("dialog", { name: "Settings" }).evaluate((el) => el.scrollTo(0, el.scrollHeight)).catch(() => {});
    await page.waitForTimeout(300);
    await k.shot("settings bottom");
    notes.settingsBottomHits = await hiddenCheck("settings bottom");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  });

  // Authorship: 2 picked replies, 2 typed lines, 1 Words sentence.
  await k.step("picked reply 1", async () => {
    await theySaidSafe("How are you feeling today?");
    notes.repliesA = await K.waitForReplies(page, { timeoutMs: 120000 });
    notes.sourcesA = await K.replySources(page);
    await k.shot("replies for feeling line");
    spokenLines.push(["picked", await pickSafe(1)]);
  });
  await k.step("picked reply 2", async () => {
    await theySaidSafe("Does the arm feel stiff or sore?");
    notes.repliesB = await K.waitForReplies(page, { timeoutMs: 120000 });
    notes.sourcesB = await K.replySources(page);
    await k.shot("replies for arm line");
    spokenLines.push(["picked", await pickSafe(1)]);
  });
  await k.shot("after two picked");

  await k.step("typed line 1", async () => {
    await speakSafe("I feel tired today.");
    spokenLines.push(["typed", "I feel tired today."]);
  });
  await k.step("typed line 2", async () => {
    await speakSafe("Stiff, not sore.");
    spokenLines.push(["typed", "Stiff, not sore."]);
  });
  await k.shot("after two typed");

  await k.step("one Words sentence", async () => {
    // Two "Words" toggles exist in the DOM (one hidden); the visible closed one opens the picker.
    const wordsBtn = page.locator('button:visible[aria-pressed="false"]').filter({ hasText: /^\s*Words\s*$/ }).first();
    notes.wordsButtons = await page.getByRole("button", { name: /Words/ }).evaluateAll((bs) => bs.map((b) => b.textContent.trim() + " | pressed=" + b.getAttribute("aria-pressed")));
    console.log("words buttons:", notes.wordsButtons);
    await wordsBtn.click();
    await page.waitForTimeout(500);
    await k.shot("after Words toggle");
    const chips = page.getByRole("group", { name: "Your words" }).getByRole("button", { name: /.+/ });
    await chips.first().waitFor();
    notes.chipLabels = await chips.allInnerTexts();
    await k.shot("words picker open");
    const picks = [];
    for (const c of await chips.all()) {

      if ((await c.getAttribute("aria-pressed")) === "false" && ["stiff", "arm"].includes((await c.innerText()).trim())) {
        picks.push((await c.innerText()).trim());
        await c.click();
        await answer(picks[picks.length - 1]);
      }
    }
    notes.wordsPicked = picks;
    await page.getByRole("button", { name: "Speak my words", exact: true }).click();
    await answer(picks.join(", "));
    await page.waitForTimeout(600);
    spokenLines.push(["words", picks.join(", ")]);
  });
  await k.shot("after words sentence");

  await k.step("open Your record", async () => {
    await openProfileMenu();
    await page.getByRole("button", { name: "Your record", exact: true }).click();
    await answer("Your record");
    await page.getByRole("heading", { name: "Your record" }).waitFor();
  });
  await k.shot("your record");
  notes.recordText = await page.locator('ol[aria-label="Your record"]').innerText().catch(() => "(no list)");
  notes.recordCount = await page.locator('ol[aria-label="Your record"] > li').count().catch(() => 0);
  console.log("record entries:", notes.recordCount);
  console.log(notes.recordText);

  await k.step("record small-phone check", async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(400);
    await k.shot("your record small phone");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
  });

  await k.step("export record (keep my words off)", async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export my record", exact: true }).click(),
    ]);
    savedPath = `${k.dir}/record-export.json`;
    await download.saveAs(savedPath);
    notes.exportName = download.suggestedFilename();
  });

  await k.step("check export for words", async () => {
    const text = readFileSync(savedPath, "utf8");
    notes.exportBytes = text.length;
    notes.exportWordHits = spokenLines.filter(([, line]) => text.includes(line.replace(/[.?!]$/, ""))).map(([, l]) => l);
    notes.exportHasText = /"text"/.test(text);
    writeFileSync(`${k.dir}/record-export-copy.txt`, text);
    console.log("export:", notes.exportName, notes.exportBytes, "bytes; word hits:", notes.exportWordHits, "has text field:", notes.exportHasText);
    console.log(text);
  });

  await k.step("keep my words on, check record shows words", async () => {
    await page.getByRole("checkbox", { name: "Keep my words in the record" }).check();
    await page.waitForTimeout(400);
    notes.recordTextKeepOn = await page.locator('ol[aria-label="Your record"]').innerText().catch(() => "(no list)");
    await k.shot("your record keep words on");
    notes.oldLinesShowWordsWhenOn = spokenLines.filter(([, l]) => notes.recordTextKeepOn.includes(l.replace(/[.?!]$/, ""))).map(([, l]) => l);
    await page.getByRole("checkbox", { name: "Keep my words in the record" }).uncheck();
    await page.waitForTimeout(300);
  });
  await k.shot("your record keep words off again");
  notes.recordAfterOff = await page.locator('ol[aria-label="Your record"]').innerText().catch(() => "(no list)");
  console.log("keep on:", notes.oldLinesShowWordsWhenOn, "| after off, text lines:", spokenLines.filter(([, l]) => notes.recordAfterOff.includes(l)).length);
  console.log(JSON.stringify(notes, null, 2));
  writeFileSync(`${k.dir}/notes.json`, JSON.stringify({ spokenLines, ...notes }, null, 2));
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  console.log("log:", k.log);
  await k.finish();
}
