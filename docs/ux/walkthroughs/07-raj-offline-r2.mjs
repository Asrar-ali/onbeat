import * as K from "./kit.mjs";

const k = await K.start({ width: "phone", name: "07-raj-offline-r2" });
const { page, context } = k;
let taps = 0;
const tap = (n = 1) => (taps += n);
const t0 = Date.now();

try {
  // ---------- Online: set up Raj, save a script and a quick phrase ----------
  await k.step("online: setup profile", async () => {
    await K.setupProfile(page, {
      name: "Raj",
      about: "I had a stroke. Words are hard. Give me time.",
      abilities: { hands: "Left hand only", reading: "Only key words", typing: "Slowly", speech: "Slurred" },
      people: [{ name: "Maria", text: "my wife" }],
      places: [{ name: "Home", text: "" }],
    });
  });
  await k.shot("online conversation after setup");

  await k.step("online: save script", async () => {
    await page.getByRole("button", { name: "Raj", exact: true }).first().click(); tap();
    await page.getByRole("button", { name: "Scripts", exact: true }).click(); tap();
    await page.getByRole("button", { name: "New script", exact: true }).click(); tap();
    await page.getByLabel("Title").fill("Tell Maria I am tired"); tap();
    await page.locator("textarea").nth(0).fill("I am tired."); tap();
    await page.getByRole("button", { name: "Add step", exact: true }).click(); tap();
    await page.locator("textarea").nth(1).fill("I need to rest now."); tap();
    await page.getByRole("button", { name: "Save script", exact: true }).click(); tap();
  });
  await k.shot("online script saved");

  await k.step("online: add quick phrase", async () => {
    await page.getByRole("button", { name: "Done", exact: true }).click(); tap();
    await page.getByLabel("Type a word").fill("tired"); tap();
    await page.getByRole("button", { name: "Add word", exact: true }).click(); tap();
  });
  await k.shot("online quick phrase added");

  // Let the service worker cache the app and lazy screens: wait ~15 s, then reload so the page is controlled.
  await k.step("online: wait for service worker cache", async () => {
    await page.waitForTimeout(15000);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(3000);
    // Open the lazy screens once while online so their chunks are cached too.
    await page.getByRole("button", { name: "Raj", exact: true }).first().click();
    await page.getByRole("button", { name: "Scripts", exact: true }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click().catch(() => {});
    await K.openAsk(page).catch((e) => console.log("online ask warm-up:", e.message));
    await page.waitForTimeout(1500);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(3000);
  });
  const sw = await page.evaluate(() => ({ controlled: !!navigator.serviceWorker?.controller }));
  console.log("service worker controlling page:", sw);
  await k.shot("online after cache");

  // ---------- Offline: Wi-Fi drops ----------
  await context.setOffline(true);
  console.log("offline set at", Date.now() - t0, "ms");

  await k.step("offline: reload app", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByLabel("Type a reply").waitFor({ timeout: 15000 });
  });
  await k.shot("offline app opened");

  await k.step("offline: open Scripts", async () => {
    await page.getByRole("button", { name: "Raj", exact: true }).first().click(); tap();
    await page.getByRole("button", { name: "Scripts", exact: true }).click(); tap();
  });
  await k.shot("offline scripts list");

  await k.step("offline: run script", async () => {
    await page.getByRole("button", { name: /^Run/ }).first().click(); tap();
  });
  await k.shot("offline script step 1");
  await k.step("offline: say step 1", async () => {
    await page.getByRole("button", { name: "Say it", exact: true }).click(); tap();
  });
  await k.shot("offline script step 2");
  await k.step("offline: say step 2", async () => {
    await page.getByRole("button", { name: "Say it", exact: true }).click(); tap();
  });
  await k.shot("offline script finished");
  console.log("spoken:", await K.spoken(page));

  // Close the script panel if it is still open.
  await page.getByRole("button", { name: "Done", exact: true }).click({ timeout: 2000 }).catch(() => {});

  // ---------- Emergency check (never follow tel:, never press Call) ----------
  await k.step("offline: open Emergency", async () => {
    await page.getByRole("button", { name: "Emergency", exact: true }).click(); tap();
    await page.waitForTimeout(800);
  });
  await k.shot("offline emergency card");
  const spokenOnOpen = await K.spoken(page);
  console.log("spoken after opening Emergency:", spokenOnOpen.slice(-2));

  await k.step("offline: Stop speaking", async () => {
    await page.getByRole("button", { name: "Stop speaking", exact: true }).first().click().catch((e) => console.log("stop:", e.message.split("\n")[0])); tap();
    await page.waitForTimeout(500);
  });
  await k.shot("offline after stop speaking");

  await k.step("offline: close Emergency card", async () => {
    await page.getByRole("button", { name: "Close emergency card", exact: true }).first().click(); tap();
    await page.waitForTimeout(500);
  });
  await k.shot("offline emergency closed");

  // ---------- Ask OnBeat offline ----------
  await k.step("offline: open Ask OnBeat", async () => {
    await page.getByRole("button", { name: "Raj", exact: true }).first().click(); tap();
    await page.getByRole("button", { name: "Ask OnBeat", exact: true }).click(); tap();
    await page.waitForTimeout(4000);
  });
  await k.shot("offline ask onbeat");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // ---------- Settings > Check your emergency message, offline ----------
  await k.step("offline: Settings, check emergency message", async () => {
    await K.openSettings(page); tap();
    await page.getByRole("button", { name: "Check your emergency message", exact: true }).click(); tap();
    await page.waitForTimeout(800);
  });
  await k.shot("offline settings emergency check");
  console.log("spoken after settings check:", (await K.spoken(page)).slice(-2));
  await page.getByRole("button", { name: /^Stop speaking/ }).first().click({ timeout: 2000 }).catch(() => {});
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await k.shot("offline after settings check closed");

  // Main screen again, offline: small phone, then dark.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByLabel("Type a reply").waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 320, height: 640 });
  await k.shot("offline main small-phone 320x640");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await k.shot("offline main dark");
  await page.emulateMedia({ colorScheme: "light" });

  console.log("total taps:", taps, "elapsed s:", ((Date.now() - t0) / 1000).toFixed(1));
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
