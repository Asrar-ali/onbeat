import * as K from "./kit.mjs";

const k = await K.start({ width: "phone", name: "07-raj-offline" });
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

  // Let the service worker cache the app: load once, wait ~10 s, and reload so the page is controlled.
  await k.step("online: wait for service worker cache", async () => {
    await page.waitForTimeout(10000);
    await page.reload({ waitUntil: "load" });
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

  await k.step("offline: open Emergency", async () => {
    await page.getByRole("button", { name: "Emergency", exact: true }).click(); tap();
  });
  await k.shot("offline emergency card");
  console.log("emergency text:", (await page.locator("body").innerText()).slice(0, 600));


  console.log("spoken after opening Emergency (nothing should be added by itself):", await K.spoken(page));
  const callHref = await page.locator("a, button").evaluateAll(els => els.filter(e => /Call 911/.test(e.innerText)).map(e => ({ tag: e.tagName, href: e.getAttribute("href") })));
  console.log("Call 911 element (read only, not clicked):", callHref);

  console.log("emergency buttons:", await page.getByRole("button").evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().top > 380).map(b => (b.getAttribute("aria-label") || b.innerText || "").trim().slice(0, 40))));

  await k.step("offline: press Stop on Emergency (does it close?)", async () => {
    await page.getByRole("button", { name: "Stop", exact: true }).first().click(); tap();
    await page.waitForTimeout(500);
  });
  await k.shot("offline after Stop");
  const stillOpen = await page.getByText("I need help. I can't speak well.").isVisible().catch(() => false);
  console.log("emergency card still open after Stop:", stillOpen);

  await k.step("offline: close Emergency card (X)", async () => {
    await page.getByRole("button", { name: /^(Close|Dismiss|Cancel)/ }).first().click(); tap();
    await page.waitForTimeout(500);
  });
  await k.shot("offline emergency closed");

  await k.step("offline: open Ask OnBeat (needs network)", async () => {
    await page.getByRole("button", { name: "Raj", exact: true }).first().click(); tap();
    await page.getByRole("button", { name: "Ask OnBeat", exact: true }).click(); tap();
    await page.waitForTimeout(4000);
  });
  await k.shot("offline ask onbeat");

  // Main screen again, offline: small phone, then dark (the check AGENT.md asks for).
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
