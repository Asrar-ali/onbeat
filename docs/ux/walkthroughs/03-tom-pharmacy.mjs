import * as K from "./kit.mjs";
import { writeFileSync } from "node:fs";
import path from "node:path";

const NAME = "03-tom-pharmacy";
const NOTES =
  "Medications: baclofen 10 mg, tamsulosin 0.4 mg. Allergic to penicillin. Date of birth: March 3, 1968. Phone: 807-555-0142.";

const k = await K.start({ width: "phone", name: NAME });
const { page, browser } = k;
const record = { questions: [], dosage: null, shares: null, notes: [] };
let pctx = null;
let pharm = null;

async function pharmShot(label) {
  await pharm.waitForTimeout(300);
  const file = path.join(k.dir, `pharm-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`);
  await pharm.screenshot({ path: file, fullPage: true });
  return file;
}

const REPLY_SEL = '#replies button[aria-keyshortcuts]:not([aria-keyshortcuts^="Alt"])';
const readNow = () =>
  page.$$eval(REPLY_SEL, (bs) => bs.map((b) => (b.innerText || "").trim().replace(/^\d+\s*/, "").replace(/\s+/g, " ")));

// Waits for a reply list that differs from the one showing before the question (the tray keeps the
// previous question's replies until the new ones arrive), then for it to stop changing for 1.5 s.
async function waitForFreshReplies(before) {
  const t0 = Date.now();
  let last = null;
  let stableSince = null;
  while (Date.now() - t0 < 120000) {
    const now = await readNow();
    const s = JSON.stringify(now);
    if (now.length && s !== JSON.stringify(before)) {
      if (s !== last) {
        last = s;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= 1500) {
        return { replies: now, seconds: (Date.now() - t0) / 1000 };
      }
    }
    await page.waitForTimeout(300);
  }
  throw new Error("no fresh replies within 120 s");
}

async function askAndAnswer({ q, pick, fallback, label }) {
  const before = await readNow();
  const tSaid = Date.now();
  await K.theySaid(page, q);
  await page.waitForTimeout(800);
  const stillShowingBefore = await readNow();
  await k.shot(`${label} previous replies still showing`);
  const { replies, seconds } = await waitForFreshReplies(before);
  const secondsToReplies = (Date.now() - tSaid) / 1000;
  await k.shot(`${label} replies offered`);
  record.notesOnTray = record.notesOnTray ?? [];
  record.notesOnTray.push({ question: q, previousListShownAfterQuestion: stillShowingBefore, secondsToFreshReplies: seconds });
  const idx = replies.findIndex((r) => pick.test(r));
  let chosen;
  let method;
  const t1 = Date.now();
  if (idx >= 0) {
    chosen = await K.pickReply(page, idx + 1);
    method = `picked reply ${idx + 1}`;
  } else {
    await K.speakTyped(page, fallback);
    chosen = fallback;
    method = "typed by Tom (no suggested reply fit)";
  }
  const secondsToSpoken = (Date.now() - t1) / 1000;
  await k.shot(`${label} after answer`);
  record.questions.push({ question: q, replies, chosen, method, secondsToReplies, secondsToSpoken });
  console.log(`Q: ${q}\n  replies: ${JSON.stringify(replies)}\n  chosen: ${chosen} (${method}) replies in ${secondsToReplies.toFixed(1)}s`);
}

try {
  await k.step("setup profile", async () => {
    await K.setupProfile(page, {
      name: "Tom",
      about: NOTES,
      abilities: { typing: "Yes, easily", speech: "Quiet", input: "Touch or mouse" },
    });
  });
  await k.shot("conversation after setup");

  await k.step("set situation to Pharmacy", async () => {
    await K.setContext(page, { pack: "Pharmacy" });
  });
  await k.shot("situation pharmacy");

  // Tom shares Partner view from More.
  await k.step("open share sheet and start sharing", async () => {
    await K.openMore(page, "Share on their phone");
    await page.getByRole("dialog", { name: "Share on their phone" }).waitFor();
    await k.shot("share sheet before start");
    await page.getByRole("button", { name: "Start sharing", exact: true }).click();
    await page.locator("#partner-link").waitFor({ timeout: 30000 });
  });
  const link = await page.locator("#partner-link").inputValue();
  record.shares = { linkShown: Boolean(link), hasKeyFragment: link.includes("#") };
  await k.shot("sharing on, QR and link");
  // Close the sheet (sharing stays on) so the main screen is usable again.
  await page.getByRole("button", { name: "Close sharing", exact: true }).click();
  await page.getByRole("dialog", { name: "Share on their phone" }).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await k.shot("sheet closed, sharing still on");

  // Pharmacist's phone: a second browser context at phone size.
  pctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${1 + Math.floor(Math.random() * 250)}` },
  });
  pctx.setDefaultTimeout(15000);
  pharm = await pctx.newPage();
  await k.step("pharmacist opens partner link", async () => {
    await pharm.goto(link, { waitUntil: "domcontentloaded" });
    await pharm.getByLabel("Your message").waitFor({ timeout: 30000 });
  });
  await pharmShot("partner page open");

  // Pharmacist questions, in order, as typed into Tom's app.
  await k.step("Q1 date of birth", () =>
    askAndAnswer({
      q: "Can you confirm your date of birth?",
      pick: /1968|march|3\/3|03\/03/i,
      fallback: "March 3, 1968",
      label: "Q1 dob",
    }),
  );
  await k.step("Q2 allergies", () =>
    askAndAnswer({
      q: "Any allergies?",
      pick: /penicillin/i,
      fallback: "Penicillin",
      label: "Q2 allergies",
    }),
  );
  await k.step("Q3 baclofen", () =>
    askAndAnswer({
      q: "Are you still taking baclofen 10?",
      pick: /\byes\b/i,
      fallback: "Yes, baclofen 10 mg.",
      label: "Q3 baclofen",
    }),
  );
  await k.step("Q4 first time", () =>
    askAndAnswer({
      q: "Is this your first time on this one?",
      pick: /not sure|don'?t know|do not know/i,
      fallback: "I'm not sure.",
      label: "Q4 first time",
    }),
  );

  // Pharmacist types dosage on her phone.
  const dosageText = "Take one tablet twice a day with food";
  const tType = Date.now();
  await k.step("pharmacist types dosage", async () => {
    await pharm.getByLabel("Your message").fill(dosageText);
    await pharm.getByRole("button", { name: "Send", exact: true }).click();
  });
  await pharmShot("dosage sent");
  await pharm.waitForTimeout(500);
  await page.getByText(dosageText, { exact: false }).first().waitFor({ timeout: 30000 });
  const secondsToTom = (Date.now() - tType) / 1000;
  const inView = await page.getByText(dosageText, { exact: false }).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), viewportHeight: window.innerHeight, visibleWithoutScrolling: r.top >= 0 && r.bottom <= window.innerHeight };
  });
  record.dosage_visibility = inView;
  console.log("Dosage visibility:", JSON.stringify(inView));
  await k.shot("tom sees typed dosage");
  const context = await page.evaluate((t) => {
    const body = document.body.innerText;
    const i = body.indexOf(t);
    return i < 0 ? null : body.slice(Math.max(0, i - 200), i + t.length + 100);
  }, dosageText);
  record.dosage = { text: dosageText, secondsToTom, surroundingText: context };
  console.log("Dosage context on Tom's screen:\n" + context);

  // Other screens: small phone and dark, main screen.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(500);
  await k.shot("small-phone main screen");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500);
  await k.shot("dark main screen");
  await page.emulateMedia({ colorScheme: "light" });
} catch (e) {
  record.notes.push(`FAILURE: ${e.message}`);
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  writeFileSync(path.join(k.dir, "record.json"), JSON.stringify(record, null, 2));
  if (pctx) await pctx.close().catch(() => {});
  await k.finish();
}
