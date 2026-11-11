import * as K from "./kit.mjs";

// Round 2 re-walk of 01-raj-physio (Raj: stroke, aphasia, left hand, physio visit). Stories A and B.
const k = await K.start({ width: "phone", name: "01-raj-physio-r2" });
const { page } = k;
const note = (s) => console.log("NOTE:", s);
const regionText = () =>
  page.evaluate(() => {
    const r = [...document.querySelectorAll("section")].find((s) => /Needs your OK/.test(s.innerText));
    return r ? r.innerText.replace(/\n+/g, " | ") : null;
  });
const cardLines = () =>
  page.evaluate(() => {
    const ul = document.querySelector('ul[aria-label="Lines"]');
    if (!ul) return [];
    return [...ul.querySelectorAll("li")].map((li) => ({
      text: (li.querySelector("p, span, div")?.textContent ?? li.textContent ?? "").trim().slice(0, 200),
      tagged: /Added by OnBeat|You said this/.test(li.innerText),
      tag: (li.innerText.match(/Added by OnBeat|You said this/) ?? [""])[0],
      checked: !!li.querySelector('input[type="checkbox"]')?.checked,
      all: li.innerText.replace(/\n+/g, " | ").slice(0, 300),
    }));
  });

// Words the person actually typed for Story A. A line is ticked only when every word in it is one of these.
const RAJ_WORDS = /^(physio|tomorrow|arm|worse|night|the|my|is|at|of|a|to|for|it)$/i;

// A tap near two controls can open "Did you mean ...?". Record it, then choose the control Raj meant.
const askedDidYouMean = () => page.evaluate(() => [...document.querySelectorAll("*")].some((e) => e.children.length === 0 && /^Did you mean/.test(e.textContent || "")));
const answerDidYouMean = (want) =>
  page.evaluate((want) => {
    const h = [...document.querySelectorAll("*")].find((e) => e.children.length === 0 && /^Did you mean/.test(e.textContent || ""));
    if (!h) return false;
    let box = h.parentElement;
    while (box && ![...box.querySelectorAll("button")].some((b) => b.innerText.trim() === want)) box = box.parentElement;
    const b = box && [...box.querySelectorAll("button")].find((b) => b.innerText.trim() === want);
    if (!b) return false;
    b.click();
    return true;
  }, want);
const domClick = (name) => page.getByRole("button", { name, exact: true }).evaluate((b) => b.click());
const theySaidSafe = async (text) => {
  // Mouse taps on "They said" and "Add" kept landing on the reply list that moves under them, which opened
  // "Did you mean ...?" (recorded as a finding). The partner line is entered with DOM clicks so the walk can go on.
  for (let i = 0; i < 3; i++) {
    if (await askedDidYouMean()) {
      note('Did you mean? open before a "They said" line; answering "They said" by DOM');
      await k.shot("did you mean open");
      await answerDidYouMean("They said");
      await page.waitForTimeout(600);
    }
    if (!(await page.getByLabel("What they said").isVisible().catch(() => false))) await domClick("They said");
    await page.getByLabel("What they said").fill(text);
    await domClick("Add");
    await page.waitForTimeout(500);
    if (await askedDidYouMean()) {
      note('Did you mean? appeared after "Add"');
      await k.shot("did you mean after add");
      await answerDidYouMean("Add");
      await page.waitForTimeout(600);
    }
    if (await page.getByText(text).first().isVisible().catch(() => false)) return;
  }
  throw new Error("could not add partner line: " + text);
};

try {
  // ---------- Setup (daughter, 5 minutes) ----------
  await k.step("setup profile", async () => {
    await K.setupProfile(page, {
      name: "Raj",
      about: "I had a stroke. I understand everything. Words are hard. Give me time.",
      abilities: { hands: "Left hand only", reading: "Only key words", typing: "Slowly", speech: "Slurred" },
      people: [{ name: "Maria", text: "my physio" }],
      places: [{ name: "Physio clinic", text: "" }],
    });
  });
  await k.shot("setup done");

  // ---------- Story A: morning, prepared at home ----------
  await k.step("A: open Ask OnBeat", async () => {
    await K.openAsk(page);
  });
  await k.step("A: type and send request", async () => {
    await page.getByLabel("What do you need?").fill("physio tomorrow arm worse night");
    await page.getByRole("button", { name: "Send", exact: true }).click();
  });
  await k.step("A: wait for the draft card", async () => {
    await page.getByRole("region", { name: "Needs your OK" }).waitFor({ timeout: 240000 });
  }).catch((e) => note("A draft card did not appear: " + e.message));
  await k.shot("A draft card");

  const lines = await cardLines();
  console.log("A card lines:", JSON.stringify(lines, null, 1));
  console.log("A card text:", await regionText());

  // Raj ticks only what he wrote. Lines OnBeat added are left unticked.
  await k.step("A: tick only Raj's own words, then Do it", async () => {
    // Line text is the first segment of each row ("Arm worse night | Added by OnBeat ...").
    const headline = (l) => l.all.split(" | ")[0].trim();
    const pick = lines
      .filter((l) => headline(l).split(/[^A-Za-z]+/).filter(Boolean).every((w) => RAJ_WORDS.test(w)))
      .map(headline);
    console.log("A ticking:", pick);
    if (pick.length) {
      await K.approve(page, { lines: pick });
    } else {
      note("A: no line Raj could tick without adding words; card left open");
    }
  });
  await k.shot("A after approve");
  console.log("A after approve:", await regionText());

  // ---------- Story B: the visit (afternoon) ----------
  await k.step("B: back to the conversation", async () => {
    await page.getByRole("button", { name: "Back", exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(800);
  });
  await k.step("B: energy check-in Low (next day)", async () => {
    await page.clock.setFixedTime(Date.now() + 36 * 3600 * 1000).catch((e) => note("clock: " + e.message));
    await page.reload({ waitUntil: "domcontentloaded" });
    const ok = await K.energyCheckIn(page, "low", { timeoutMs: 8000 });
    if (!ok) note("B: energy check-in not shown");
  });
  await k.shot("B conversation with context");

  await k.step("B: set place, Talking with, Situation", async () => {
    await page.getByRole("button", { name: /^Where and who/ }).click();
    // Order in the sheet: Place, Talking with, Situation.
    await page.locator("select").nth(0).selectOption({ label: "Physio clinic" });
    await page.locator("select").nth(1).selectOption({ label: "Maria" });
    await page.locator("select").nth(2).selectOption({ label: "Physio" });
    await page.getByRole("button", { name: "Done", exact: true }).click();
  });
  await k.shot("B context set");

  await k.step("B: start sharing with Maria", async () => {
    await K.openMore(page, "Share on their phone");
    await page.getByRole("button", { name: "Start sharing", exact: true }).click();
    await page.getByRole("button", { name: "Done, back to talking" }).waitFor({ timeout: 10000 });
  });
  await k.shot("B sharing started");
  await k.step("B: Done, back to talking", async () => {
    await page.getByRole("button", { name: "Done, back to talking" }).click();
    await page.waitForTimeout(600);
  });
  await k.shot("B back to talking");

  await k.step("B: Maria asks about the arm", async () => {
    await theySaidSafe("How's the arm been this week?");
  });
  const r1 = await K.waitForReplies(page, { timeoutMs: 120000 }).catch((e) => {
    note("B replies: " + e.message);
    return [];
  });
  console.log("B replies:", r1, await K.replySources(page).catch(() => []));
  await k.shot("B replies to arm question");

  // Run the saved script one step at a time, if Raj saved one.
  await k.step("B: run my script, say step 1", async () => {
    // Scripts live in the profile menu ("Scripts"), then "Run <title>".
    await K.openMore(page, "Scripts").catch((e) => note("Scripts entry: " + String(e.message).split("\n")[0]));
    const run = page.getByRole("button", { name: /^Run / }).first();
    if (await run.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await run.click();
      await page.locator('section[aria-label^="Script:"]').first().waitFor({ timeout: 5000 });
      await page.getByRole("button", { name: "Say it", exact: true }).click().catch(() => note("no Say it"));
      await page.waitForTimeout(800);
    } else {
      note("B: no saved script to run (Story A saved none); back to the conversation");
      // Leave the Scripts view the way a person would: its Back button.
      await page.getByRole("button", { name: "Back", exact: true }).first().click().catch(() => note("no Back from Scripts"));
      await page.getByLabel("Type a reply").waitFor({ timeout: 5000 }).catch(() => note("conversation did not come back"));
    }
  });
  await k.shot("B script step 1");

  await k.step("B: Maria interrupts", async () => {
    await theySaidSafe("Does it hurt at night or just feel stiff?");
    await page.waitForTimeout(500);
  });
  await k.shot("B maria interrupts");

  // Words: the picker is open by default for a reader of key words. Check before touching it.
  await k.step("B: Words open and shows chips", async () => {
    const group = page.getByRole("group", { name: "Your words" });
    if (!(await group.isVisible().catch(() => false))) {
      await page.getByRole("button", { name: "Words", exact: true }).first().click();
      await group.waitFor({ timeout: 5000 });
    }
    const chips = await group.getByRole("button").allInnerTexts();
    console.log("B Words chips:", chips);
  });
  await k.shot("B words open");

  const pickChip = async (w) => {
    const chip = page.getByRole("group", { name: "Your words" }).getByRole("button", { name: w, exact: true });
    if (await chip.count()) await chip.first().click();
    else note("Words: chip missing: " + w);
    await page.waitForTimeout(250);
  };
  await k.step("B: pick night and stiff", async () => {
    await pickChip("night");
    await pickChip("stiff");
  });
  await k.step("B: type 'not pain' and Add", async () => {
    await page.getByLabel("Type a word").fill("not pain");
    await page.getByRole("button", { name: "Add word" }).click();
    await page.waitForTimeout(250);
  });
  await k.shot("B words picked");
  console.log("B Words still open after picks:", await page.getByRole("group", { name: "Your words" }).isVisible().catch(() => false));

  await k.step("B: press Words again (does the panel hide?), then reopen", async () => {
    await page.getByRole("button", { name: "Words", exact: true }).first().click();
    await page.waitForTimeout(400);
    console.log("B Words after second press, still showing:", await page.getByRole("group", { name: "Your words" }).isVisible().catch(() => false));
    await page.getByRole("button", { name: "Words", exact: true }).first().click();
    await page.getByRole("group", { name: "Your words" }).waitFor({ timeout: 5000 }).catch(() => note("Words did not reopen"));
  });
  await k.shot("B words after toggle");

  await k.step("B: Make sentences, tap a sentence that uses only Raj's words", async () => {
    await page.getByRole("button", { name: "Make sentences", exact: true }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("Making"), null, { timeout: 120000 }).catch(() => note("sentences timed out"));
    const sents = await page.locator('ol[aria-label="Sentences"] button').allInnerTexts();
    console.log("B sentences:", sents);
    await k.shot("B sentences");
    const allowed = /^(night|stiff|not|pain|it|is|at|the|or|just|my|feel|does|hurt|a|no|yes)$/i;
    const ok = sents.find((s) => s.split(/[^A-Za-z']+/).filter(Boolean).every((w) => allowed.test(w)));
    if (ok) await page.getByRole("button", { name: ok, exact: true }).click();
    else {
      note("B: no sentence used only Raj's words; speaking the words as they are");
      await page.getByRole("button", { name: "Speak my words", exact: true }).click();
    }
  });
  await k.shot("B spoken");
  console.log("B spoken so far:", await K.spoken(page));

  await k.step("B: back to my script (if a script is saved)", async () => {
    const back = page.getByRole("button", { name: "Back to my script" });
    if (await back.count()) await back.click();
    else note("B: no running script to return to");
  });
  await k.shot("B end");

  console.log("ALL SPOKEN:", await K.spoken(page));
  await k.finish();
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
  console.log("ALL SPOKEN:", await K.spoken(page).catch(() => []));
  await k.finish();
}

// Small-phone check of the main screen (AGENT.md asks for 320x640).
const small = await K.start({ size: "small-phone", name: "01-raj-physio-r2-small" });
try {
  await K.setupProfile(small.page, { name: "Raj", abilities: { hands: "Left hand only" } });
  await small.shot("small phone conversation");
} catch (e) {
  await small.shot("small phone failure");
  console.error("small:", e.message);
} finally {
  await small.finish();
}
