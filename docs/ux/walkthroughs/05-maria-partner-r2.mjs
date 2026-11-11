// Story 5 (round 2): Maria, the physio, on the other phone (Partner view). Two browser contexts:
// Raj (phone) starts sharing; Maria (phone, no shared cookies) opens the partner link.
// Extra checks: a line Raj speaks while Off the record never reaches Maria's page; Maria's typed message
// is refused or ignored while sharing is paused.
import path from "node:path";
import { start, setupProfile, setContext, speakTyped, openMore, spoken, SIZES } from "./kit.mjs";

const STORY = "05-maria-partner-r2";
const SECRET = "Secret off the record line about my medicine";
const MARIA_PAUSED_MSG = "Can you check my leg while paused?";
const k = await start({ width: "phone", name: STORY });
const r = k.page; // Raj
let maria = null;
let mariaCtx = null;
let mShots = 0;
const mshot = async (label) => {
  mShots += 1;
  const file = path.join(k.dir, `m${String(mShots).padStart(2, "0")}-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`);
  await maria.waitForTimeout(300);
  await maria.screenshot({ path: file, fullPage: true });
  return file;
};
const mariaStep = (label, fn) => k.step(`Maria: ${label}`, fn);
const mariaText = () => maria.evaluate(() => document.body.innerText);

const checks = {};

try {
  await k.step("Raj: first-run setup", async () => {
    await setupProfile(r, {
      name: "Raj",
      about: "I had a stroke. I understand everything. Words are hard. Give me time.",
      abilities: { hands: "Left hand only" },
      people: [{ name: "Maria", text: "my physio" }],
      places: [{ name: "Physio clinic" }],
    });
    await setContext(r, { place: "Physio clinic", person: "Maria" }).catch((e) => k.log.push(`setContext: ${e.message}`));
    await k.shot("raj-conversation-screen");
  });

  let link = "";
  await k.step("Raj: start sharing", async () => {
    await openMore(r, "Share on their phone");
    await r.getByRole("button", { name: "Start sharing", exact: true }).click();
    await r.locator("#partner-link").waitFor({ timeout: 20000 });
    link = await r.locator("#partner-link").inputValue();
    k.log.push(`partner link (Maria opens this; the QR code is not scannable in the test): ${link.replace(/#k=.*/, "#k=…")}`);
    await k.shot("raj-share-sheet-live");
    await r.getByRole("button", { name: "Close sharing", exact: true }).click();
  });

  mariaCtx = await k.browser.newContext({
    viewport: { width: SIZES.phone.width, height: SIZES.phone.height },
    colorScheme: "light",
    extraHTTPHeaders: { "x-forwarded-for": "203.0.113.252" },
    permissions: [],
  });
  mariaCtx.setDefaultTimeout(15000);
  maria = await mariaCtx.newPage();
  maria.on("pageerror", (e) => k.log.push(`maria pageerror: ${e.message}`));

  await mariaStep("open the link and read the page", async () => {
    await maria.goto(link, { waitUntil: "domcontentloaded" });
    await maria.getByText("Your words appear here when you speak.").waitFor({ timeout: 20000 });
    await mshot("first-view");
  });

  await k.step("Raj: starts typing a reply", async () => {
    await r.getByLabel("Type a reply").fill("Yes, it is stiff in the morning.");
    await r.waitForTimeout(800);
  });
  await mariaStep("see typing signal", async () => {
    await maria.getByText("They are typing…").waitFor({ timeout: 8000 }).catch(() => k.log.push("no typing signal seen by Maria within 8 s"));
    await mshot("typing-signal");
  });

  await k.step("Raj: speaks the line", async () => {
    await speakTyped(r, "Yes, it is stiff in the morning.");
    await r.waitForTimeout(500);
  });
  await mariaStep("see Raj's line", async () => {
    await maria.getByText("Yes, it is stiff in the morning.").waitFor({ timeout: 10000 });
    await mshot("raj-line-arrives");
    await maria.setViewportSize({ width: SIZES["small-phone"].width, height: SIZES["small-phone"].height });
    await mshot("live-small-phone");
    await maria.setViewportSize({ width: SIZES.phone.width, height: SIZES.phone.height });
  });

  await mariaStep("type and send a question", async () => {
    await maria.getByLabel("Your message").fill("Show me where it hurts?");
    await maria.getByRole("button", { name: "Send", exact: true }).click();
    await maria.getByText(/^Sent/).waitFor({ timeout: 10000 });
    await mshot("maria-sent");
  });
  await k.step("Raj: sees Maria's message", async () => {
    await r.waitForTimeout(800);
    await k.shot("raj-sees-maria-message");
  });

  // Off the record on, then Raj speaks a line while it is on.
  await k.step("Raj: Off the record on", async () => {
    await r.getByRole("button", { name: /^Where and who/ }).click();
    await r.getByRole("checkbox", { name: "Off the record" }).check();
    await k.shot("raj-off-the-record-on");
    await r.getByRole("button", { name: "Done", exact: true }).click();
  });
  await mariaStep("see paused", async () => {
    await maria.getByText(/paused/i).first().waitFor({ timeout: 10000 });
    await mshot("paused");
  });

  await k.step("Raj: speaks a line while Off the record", async () => {
    await r.getByRole("button", { name: /^Where and who/ }).click().catch(() => {});
    await r.getByRole("button", { name: "Done", exact: true }).click().catch(() => {});
    await speakTyped(r, SECRET).catch((e) => k.log.push(`speakTyped while off the record: ${e.message}`));
    await r.waitForTimeout(2000);
    checks.secretOnRajPage = (await r.evaluate((t) => document.body.innerText.includes(t), SECRET)) ? "on Raj's page (spoken/shown to him)" : "NOT on Raj's page";
    checks.secretSpoken = (await spoken(r)).includes(SECRET) ? "spoken aloud on Raj's phone" : "not in spoken list";
    await k.shot("raj-spoke-off-the-record");
  });
  await mariaStep("check the secret line never reaches Maria", async () => {
    await maria.waitForTimeout(3000);
    checks.secretOnMariaPage = (await mariaText()).includes(SECRET);
    checks.secretOnMariaPage = checks.secretOnMariaPage ? "FOUND (leak)" : "not present";
    await mshot("paused-after-raj-spoke");
  });

  await mariaStep("Maria types while paused and presses Send", async () => {
    const box = maria.getByLabel("Your message");
    const boxVisible = await box.isVisible().catch(() => false);
    checks.messageBoxWhilePaused = boxVisible ? "box visible" : "box hidden";
    if (boxVisible) {
      await box.fill(MARIA_PAUSED_MSG);
      await maria.getByRole("button", { name: "Send", exact: true }).click({ timeout: 5000 }).catch((e) => {
        checks.sendWhilePaused = `send button not clickable: ${e.message.split("\n")[0]}`;
      });
      await maria.waitForTimeout(3000);
      checks.sentNoteWhilePaused = (await maria.getByText(/^Sent/).isVisible().catch(() => false)) ? "'Sent' note shown" : "no 'Sent' note";
      checks.textStillInBoxAfterSend = (await box.inputValue().catch(() => "")) === MARIA_PAUSED_MSG ? "kept" : "cleared or gone";
    }
    await mshot("maria-send-while-paused");
  });
  await k.step("Raj: sees whether Maria's paused message arrived", async () => {
    await r.waitForTimeout(1500);
    checks.paused_msg_on_raj_page = (await r.evaluate((t) => document.body.innerText.includes(t), MARIA_PAUSED_MSG))
      ? "FOUND on Raj's page"
      : "not on Raj's page";
    await k.shot("raj-after-maria-paused-send");
  });

  await k.step("Raj: Off the record off", async () => {
    await r.getByRole("button", { name: /^Where and who/ }).click();
    await r.getByRole("checkbox", { name: "Off the record" }).uncheck();
    await r.getByRole("button", { name: "Done", exact: true }).click();
  });
  await k.step("Raj: stop sharing", async () => {
    await openMore(r, "Sharing on their phone");
    await r.getByRole("button", { name: "Stop sharing", exact: true }).first().click();
    await k.shot("raj-stopped");
  });
  await mariaStep("see ended", async () => {
    await maria.getByText("This conversation has ended").waitFor({ timeout: 15000 });
    await mshot("ended");
  });

  await mariaStep("ended page, small phone", async () => {
    await maria.setViewportSize({ width: SIZES["small-phone"].width, height: SIZES["small-phone"].height });
    await mshot("ended-small-phone");
    await maria.setViewportSize({ width: SIZES.phone.width, height: SIZES.phone.height });
  });
  await mariaStep("ended page, dark", async () => {
    await maria.emulateMedia({ colorScheme: "dark" });
    await mshot("ended-dark");
    await maria.emulateMedia({ colorScheme: "light" });
  });

  console.log("CHECKS", JSON.stringify(checks, null, 2));
  console.log("PASS", k.dir, k.log);
} catch (err) {
  await k.shot("failure").catch(() => {});
  if (maria) await mshot("failure").catch(() => {});
  console.error("FAIL", err.message);
  k.log.push(`FAIL: ${err.message}`);
  process.exitCode = 1;
} finally {
  k.log.push(`CHECKS: ${JSON.stringify(checks)}`);
  if (mariaCtx) await mariaCtx.close().catch(() => {});
  await k.finish();
}
