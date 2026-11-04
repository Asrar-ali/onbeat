// Story 5: Maria, the physio, on the other phone (Partner view). Two browser contexts:
// Raj (phone) starts sharing; Maria (phone, no shared cookies) opens the partner link.
import path from "node:path";
import { start, setupProfile, setContext, speakTyped, openMore, SIZES } from "./kit.mjs";

const STORY = "05-maria-partner";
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

try {
  // Raj's profile, as set up in story 1 (short version: hands left, physio contact, clinic).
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

  // Raj starts sharing: More > Share on their phone > Start sharing.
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

  // Maria: a brand-new phone-size browser context, no cookies or storage from Raj.
  mariaCtx = await k.browser.newContext({
    viewport: { width: SIZES.phone.width, height: SIZES.phone.height },
    colorScheme: "light",
    extraHTTPHeaders: { "x-forwarded-for": "203.0.113.251" },
    permissions: [],
  });
  mariaCtx.setDefaultTimeout(15000);
  maria = await mariaCtx.newPage();
  maria.on("pageerror", (e) => k.log.push(`maria pageerror: ${e.message}`));

  await mariaStep("open the link and read the page", async () => {
    await maria.goto(link, { waitUntil: "domcontentloaded" });
    await maria.getByText("Captions appear here when you speak.").waitFor({ timeout: 20000 });
    await mshot("first-view");
  });

  // Raj types (not yet sent): does Maria see "They are typing"?
  await k.step("Raj: starts typing a reply", async () => {
    await r.getByLabel("Type a reply").fill("Yes, it is stiff in the morning.");
    await r.waitForTimeout(800);
  });
  await mariaStep("see typing signal", async () => {
    await maria.getByText("They are typing…").waitFor({ timeout: 8000 }).catch(() => k.log.push("no typing signal seen by Maria within 8 s"));
    await mshot("typing-signal");
  });

  // Raj speaks the line: Maria sees it in Their replies.
  await k.step("Raj: speaks the line", async () => {
    await speakTyped(r, "Yes, it is stiff in the morning.");
    await r.waitForTimeout(500);
  });
  await mariaStep("see Raj's line", async () => {
    await maria.getByText("Yes, it is stiff in the morning.").waitFor({ timeout: 10000 });
    await mshot("raj-line-arrives");
  });

  // Maria types a question and sends it.
  await mariaStep("type and send a question", async () => {
    await maria.getByLabel("Your message").fill("Show me where it hurts?");
    await maria.getByRole("button", { name: "Send", exact: true }).click();
    await maria.getByText("Sent.").waitFor({ timeout: 10000 });
    await mshot("maria-sent");
  });
  await k.step("Raj: sees Maria's message", async () => {
    await r.waitForTimeout(800);
    await k.shot("raj-sees-maria-message");
  });

  // Raj turns Off the record on: her page should say sharing is paused.
  await k.step("Raj: Off the record on", async () => {
    await r.getByRole("button", { name: /^Where and who/ }).click();
    await r.getByRole("checkbox", { name: "Off the record" }).check();
    await k.shot("raj-off-the-record-on");
    await r.getByRole("button", { name: "Done", exact: true }).click();
  });
  await mariaStep("see paused", async () => {
    await maria.getByText("Sharing is paused").waitFor({ timeout: 10000 });
    await mshot("paused");
  });

  // Raj turns it back off; then stops sharing: her page says the conversation has ended.
  await k.step("Raj: Off the record off", async () => {
    await r.getByRole("button", { name: /^Where and who/ }).click();
    await r.getByRole("checkbox", { name: "Off the record" }).uncheck();
    await r.getByRole("button", { name: "Done", exact: true }).click();
  });
  await k.step("Raj: stop sharing", async () => {
    await openMore(r, "Sharing on their phone");
    await r.getByRole("button", { name: "Stop sharing", exact: true }).click();
    await k.shot("raj-stopped");
  });
  await mariaStep("see ended", async () => {
    await maria.getByText("This conversation has ended").waitFor({ timeout: 15000 });
    await mshot("ended");
  });

  // Checks on the ended page: small phone, and dark mode.
  await mariaStep("ended page, small phone", async () => {
    await maria.setViewportSize({ width: SIZES["small-phone"].width, height: SIZES["small-phone"].height });
    await mshot("ended-small-phone");
    await maria.setViewportSize({ width: SIZES.phone.width, height: SIZES.phone.height });
  });
  await mariaStep("ended page, dark", async () => {
    await maria.emulateMedia({ colorScheme: "dark" });
    await mshot("ended-dark");
  });

  console.log("PASS", k.dir, k.log);
} catch (err) {
  await k.shot("failure").catch(() => {});
  if (maria) await mshot("failure").catch(() => {});
  console.error("FAIL", err.message);
  k.log.push(`FAIL: ${err.message}`);
  process.exitCode = 1;
} finally {
  if (mariaCtx) await mariaCtx.close().catch(() => {});
  await k.finish();
}
