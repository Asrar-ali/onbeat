import * as K from "./kit.mjs";

const k = await K.start({ width: "phone", name: "01-raj-physio" });
const { page } = k;
const note = (s) => console.log("NOTE:", s);
const buttons = () => page.evaluate(() => [...document.querySelectorAll("button,a,[role=button]")].map(b => (b.innerText || b.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ")).filter(Boolean).join(" | "));
const txt = (n = 900) => page.evaluate((n) => document.body.innerText.slice(-n), n);
const waitAny = async (labels, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    for (const l of labels) if (await page.getByText(l).first().isVisible().catch(() => false)) return l;
    await page.waitForTimeout(2000);
  }
  return "none";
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
  await k.step("A: open Ask OnBeat", async () => { await K.openAsk(page); });
  await k.step("A: send request", async () => {
    await page.getByLabel("What do you need?").fill("physio tomorrow arm worse night");
    await page.getByRole("button", { name: "Send", exact: true }).click();
  });
  const a1 = await waitAny(["Needs your OK", "Visit sheet", "couldn't finish that"], 240000);
  note("Story A first result: " + a1);
  await k.shot("A draft arrived");
  console.log("A text:", await txt(700));

  if (a1 === "Needs your OK") {
    await k.step("A: review and Do it (save script)", async () => {
      await page.getByRole("button", { name: "Do it", exact: true }).first().click();
      await page.waitForTimeout(3000);
    });
    await k.shot("A saved script");
    console.log("A after save:", await txt(600));
  }
  console.log("A buttons:", await buttons());

  // ---------- Story B: the visit (afternoon, energy Low) ----------
  await k.step("B: back to conversation and energy Low", async () => {
    await page.getByRole("button", { name: "Back", exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    await K.energyCheckIn(page, "low");
  });
  await k.step("B: set place, person, situation", async () => {
    await page.getByRole("button", { name: /^Where and who/ }).click();
    await page.locator("select").nth(0).selectOption({ label: "Physio clinic" });
    await page.locator("select").nth(1).selectOption({ label: "Maria" });
    await page.locator("select").nth(2).selectOption({ label: "Physio" });
    await page.getByRole("button", { name: "Done", exact: true }).click();
  });
  await k.shot("B context set");

  await k.step("B: start sharing partner view", async () => {
    await K.openMore(page, "Share on their phone");
    await page.getByRole("button", { name: "Start sharing", exact: true }).click();
    await page.waitForTimeout(1500);
  });
  await k.shot("B sharing started");
  await k.step("B: close share sheet", async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(800);
  });
  await k.shot("B share sheet closed");
  console.log("B after share:", await txt(500));

  await k.step("B: Maria asks about the arm", async () => {
    await K.theySaid(page, "How's the arm been this week?");
  });
  await k.shot("B maria asks");
  const r1 = await K.waitForReplies(page, { timeoutMs: 150000 }).catch((e) => { note("B replies: " + e.message); return []; });
  console.log("B replies:", r1);
  await k.shot("B replies to arm question");

  await k.step("B: Maria interrupts with a question", async () => {
    await K.theySaid(page, "Does it hurt at night or just feel stiff?");
  });
  await k.shot("B maria interrupts");

  await k.step("B: open Words and pick night, stiff, not pain", async () => {
    await page.getByRole("button", { name: "Words", exact: true }).first().click();
    await page.waitForTimeout(800);
    for (const w of ["night", "stiff", "not pain"]) {
      const chip = page.getByRole("button", { name: w, exact: true }).first();
      if (await chip.isVisible().catch(() => false)) await chip.click();
      else note("Words: chip not visible: " + w);
      await page.waitForTimeout(300);
    }
  });
  await k.shot("B words picked");
  console.log("B words panel:", await txt(400));

  await k.step("B: make sentence and speak", async () => {
    await page.getByRole("button", { name: "Make sentences", exact: true }).first().click().catch(() => note("no Make sentences button"));
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Speak my words", exact: true }).first().click().catch(() => note("no Speak my words button"));
    await page.waitForTimeout(1000);
  });
  await k.shot("B spoken");
  console.log("B spoken lines:", await K.spoken(page));

  await k.finish();
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
  await k.finish();
}
