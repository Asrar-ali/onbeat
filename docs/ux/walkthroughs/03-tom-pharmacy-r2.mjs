import * as K from "./kit.mjs";
import { writeFileSync } from "node:fs";
import path from "node:path";

// Round 2 re-walk of story 3 (Tom, laryngectomy, pharmacy pickup). Same notes and questions as round 1.
const NAME = "03-tom-pharmacy-r2";
const NOTES =
  "Medications: baclofen 10 mg, tamsulosin 0.4 mg. Allergic to penicillin. Date of birth: March 3, 1968. Phone: 807-555-0142.";

const k = await K.start({ width: "phone", name: NAME });
const { page, browser } = k;
const record = { questions: [], dosage: null, shares: null, staleTappable: [], dosage_visibility: null };
let pctx = null;
let pharm = null;

async function pharmShot(label) {
  await pharm.waitForTimeout(300);
  const file = path.join(k.dir, `pharm-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`);
  await pharm.screenshot({ path: file, fullPage: true });
  return file;
}

const REPLY_SEL = "#replies ol li button";

// One sample of the reply tray: texts, whether every button is enabled, and whether the tray says it is thinking.
const sample = () =>
  page.evaluate((sel) => {
    const bs = [...document.querySelectorAll(sel)];
    const texts = bs.map((b) => (b.querySelector(".text-card")?.textContent ?? b.innerText ?? "").trim().replace(/\s+/g, " "));
    const enabled = bs.length > 0 && bs.every((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true");
    const root = document.querySelector("#replies");
    const thinking = /Thinking about replies/.test(root?.innerText ?? "");
    const ol = document.querySelector("#replies ol");
    const stale = !ol || ol.hasAttribute("data-stale") || ol.getAttribute("aria-busy") === "true";
    return { texts, enabled, thinking, stale };
  }, REPLY_SEL);

// Waits for the reply list for the newest question. Logs every sample in which the PREVIOUS question's replies were
// enabled (tappable) after the new question was added.
async function waitForFresh(question, prev) {
  const t0 = Date.now();
  let lastKey = null;
  let stableSince = null;
  let arrivedAt = null;
  while (Date.now() - t0 < 120000) {
    const s = await sample();
    const key = JSON.stringify(s.texts);
    const isPrev = prev.length > 0 && key === JSON.stringify(prev);
    if (isPrev && s.enabled) {
      record.staleTappable.push({ question, t: +((Date.now() - t0) / 1000).toFixed(2), texts: s.texts, thinking: s.thinking, stale: s.stale });
    }
    const fresh = s.texts.length > 0 && !isPrev && s.enabled && !s.thinking && !s.stale;
    if (fresh) {
      if (arrivedAt === null) arrivedAt = (Date.now() - t0) / 1000;
      if (key !== lastKey) {
        lastKey = key;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= 1000) {
        return { replies: s.texts, seconds: (Date.now() - t0) / 1000, arrivedAt };
      }
    } else {
      lastKey = null;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`no fresh enabled replies for "${question}" within 120 s`);
}

async function askAndAnswer({ q, pick, fallback, label }) {
  const prev = await sample().then((s) => s.texts);
  const tSaid = Date.now();
  await K.theySaid(page, q);
  await k.shot(`${label} right after they said`);
  const { replies, seconds, arrivedAt } = await waitForFresh(q, prev);
  const sources = await K.replySources(page);
  const cards = replies.map((text, i) => ({ text, source: sources[i] }));
  await k.shot(`${label} replies offered`);
  const idx = replies.findIndex((r) => pick.test(r));
  let chosen;
  let method;
  if (idx >= 0) {
    chosen = await K.pickReply(page, idx + 1);
    method = `picked reply ${idx + 1}`;
  } else {
    await K.speakTyped(page, fallback);
    chosen = fallback;
    method = "typed by Tom (no suggested reply fit)";
  }
  await k.shot(`${label} after answer`);
  record.questions.push({
    question: q,
    previousListShownBeforeQuestion: prev,
    repliesOffered: cards,
    chosen,
    method,
    secondsToFirstFreshEnabled: arrivedAt === null ? null : +arrivedAt.toFixed(2),
    secondsToStableList: +seconds.toFixed(2),
    secondsFromTheySaidToStable: +((Date.now() - tSaid) / 1000).toFixed(2),
  });
  console.log(`Q: ${q}\n  offered: ${JSON.stringify(cards)}\n  chosen: ${chosen} (${method})`);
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
  await page.getByRole("button", { name: "Close sharing", exact: true }).click();
  await page.getByRole("dialog", { name: "Share on their phone" }).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await k.shot("sheet closed, sharing still on");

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

  await k.step("Q1 date of birth", () =>
    askAndAnswer({ q: "Can you confirm your date of birth?", pick: /1968|march/i, fallback: "March 3, 1968", label: "Q1 dob" }),
  );
  await k.step("Q2 allergies", () =>
    askAndAnswer({ q: "Any allergies?", pick: /penicillin/i, fallback: "Penicillin", label: "Q2 allergies" }),
  );
  await k.step("Q3 baclofen", () =>
    askAndAnswer({ q: "Are you still taking baclofen 10?", pick: /\byes\b/i, fallback: "Yes, baclofen 10 mg.", label: "Q3 baclofen" }),
  );
  await k.step("Q4 first time", () =>
    askAndAnswer({ q: "Is this your first time on this one?", pick: /not sure/i, fallback: "I'm not sure.", label: "Q4 first time" }),
  );

  const dosageText = "Take one tablet twice a day with food";
  const tType = Date.now();
  await k.step("pharmacist types dosage", async () => {
    await pharm.getByLabel("Your message").fill(dosageText);
    await pharm.getByRole("button", { name: "Send", exact: true }).click();
  });
  await pharmShot("dosage sent");
  await page.getByText(dosageText, { exact: false }).first().waitFor({ timeout: 30000 });
  const secondsToTom = (Date.now() - tType) / 1000;
  await page.waitForTimeout(1500);
  const inView = await page.getByText(dosageText, { exact: false }).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = Math.min(window.innerWidth - 5, Math.max(5, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 5, Math.max(5, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    const notCovered = Boolean(hit && (el === hit || el.contains(hit)));
    return {
      top: Math.round(r.top), bottom: Math.round(r.bottom), viewportHeight: window.innerHeight,
      inViewport: r.top >= 0 && r.bottom <= window.innerHeight,
      notCoveredAtCentre: notCovered,
      coveredBy: notCovered ? null : String(hit?.tagName) + " " + String(hit?.className?.toString?.() ?? "").slice(0, 80),
      visibleWithoutScrolling: r.top >= 0 && r.bottom <= window.innerHeight && notCovered,
    };
  });
  record.dosage_visibility = inView;
  await k.shot("tom sees typed dosage");
  const context = await page.evaluate((t) => {
    const body = document.body.innerText;
    const i = body.indexOf(t);
    return i < 0 ? null : body.slice(Math.max(0, i - 200), i + t.length + 100);
  }, dosageText);
  record.dosage = { text: dosageText, secondsToTom: +secondsToTom.toFixed(2), surroundingText: context };

  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(500);
  await k.shot("small-phone main screen");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500);
  await k.shot("dark main screen");
  await page.emulateMedia({ colorScheme: "light" });
} catch (e) {
  record.failure = e.message;
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  writeFileSync(path.join(k.dir, "record.json"), JSON.stringify(record, null, 2));
  if (pctx) await pctx.close().catch(() => {});
  await k.finish();
}
