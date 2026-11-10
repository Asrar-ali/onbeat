// Story 6 (Ana, the supporter): set up Raj's profile from a discharge summary, export it, import it in a fresh context.
import * as K from "./kit.mjs";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const DOC = path.join(here, "fixtures", "raj-discharge-summary.txt");
const STORY = "06-ana-supporter";
const exportFile = path.join(here, "shots", STORY, "raj-profile-export.json");
const reExportFile = path.join(here, "shots", STORY, "raj-profile-reexport.json");

const k = await K.start({ width: "phone", name: STORY });
const { page } = k;
let suggested = [];
let importStarted = false;

try {
  await k.step("A: name the profile", async () => {
    await page.getByLabel("What's your name?").fill("Raj");
    await page.getByRole("button", { name: "Next", exact: true }).click();
  });
  await k.shot("setup about step");

  await k.step("B: start from document", async () => {
    await page.getByRole("button", { name: "Start from a document", exact: true }).click();
  });
  await k.shot("document chooser");

  const tRead = Date.now();
  await k.step("C: choose discharge summary", async () => {
    await page.getByLabel(/Choose a document/).setInputFiles(DOC);
    await page.getByRole("heading", { name: "Check these notes" }).waitFor({ timeout: 120000 });
  });
  k.log.push(`document read took ${Math.round((Date.now() - tRead) / 1000)} s`);
  await k.shot("suggested notes review");
  suggested = await page.locator("ul li label").allInnerTexts();
  k.log.push("suggested: " + JSON.stringify(suggested));
  const checked = await page.locator("ul li input[type=checkbox]").evaluateAll((els) => els.map((e) => e.checked));
  k.log.push("default ticked: " + JSON.stringify(checked));

  await k.step("D: Raj ticks the notes he wants (nothing is ticked to begin with)", async () => {
    // UX-02: every box starts unticked and Keep waits for a tick.
    if (checked.some(Boolean)) k.log.push("FAIL: a suggested note was ticked by default");
    await page.getByRole("button", { name: "Keep 0 notes" }).waitFor();
    const boxes = page.locator("ul li input[type=checkbox]");
    for (const i of [0, 1]) await boxes.nth(i).check();
    await page.getByRole("button", { name: "Keep 2 notes" }).click();
    await page.getByText(/notes? from your document will be added/).waitFor();
  });
  await k.shot("after saving suggested notes");

  await k.step("E: rest of setup", async () => {
    await page.getByRole("button", { name: "Next", exact: true }).click(); // to abilities
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click(); // voice
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page.getByLabel("Type a reply").waitFor({ timeout: 30000 });
    await K.energyCheckIn(page, "skip");
  });
  await k.shot("conversation after setup");

  await k.step("F: export profile", async () => {
    await page.getByRole("button", { name: /Raj/ }).first().click();
    await page.getByRole("button", { name: "Export this profile", exact: true }).waitFor();
    await k.shot("profile menu open");
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export this profile", exact: true }).click();
    const download = await dl;
    await download.saveAs(exportFile);
    k.log.push(`exported as ${download.suggestedFilename()}`);
  });

  // Fresh browser context: nothing carried over.
  const k2 = await K.start({ width: "phone", name: `${STORY}-import` });
  importStarted = true;
  try {
    await k2.step("G: import in fresh context", async () => {
      await k2.page.getByLabel("Have an OnBeat export? Import it").setInputFiles(exportFile);
      await k2.page.getByLabel("Type a reply").waitFor({ timeout: 30000 });
    });
    await k2.shot("after import");
    await k2.step("H: re-export and compare", async () => {
      await k2.page.getByRole("button", { name: /Raj/ }).first().click();
      const dl = k2.page.waitForEvent("download");
      await k2.page.getByRole("button", { name: "Export this profile", exact: true }).click();
      const download = await dl;
      await download.saveAs(reExportFile);
    });
    const a = JSON.parse(readFileSync(exportFile, "utf8"));
    const b = JSON.parse(readFileSync(reExportFile, "utf8"));
    const same = (x) => JSON.stringify(x);
    k.log.push(`import check: name ${a.profile.name} -> ${b.profile.name}; notes ${a.notes.length} -> ${b.notes.length}; same notes: ${same(a.notes) === same(b.notes)}; phrases ${a.phrases.length} -> ${b.phrases.length}`);
    k.log.push("exported notes: " + JSON.stringify(a.notes.map((n) => n.text ?? n)));
  } catch (err) {
    await k2.shot("import failure").catch(() => {});
    k.log.push("IMPORT FAILED: " + err.message);
    throw err;
  } finally {
    await k2.finish();
  }
  // Small phone, main screen (story-agnostic check from AGENT.md).
  const ks = await K.start({ size: "small-phone", name: `${STORY}-small-phone` });
  try {
    await ks.step("small phone: setup and conversation", async () => {
      await K.setupProfile(ks.page, { name: "Raj" });
    });
    await ks.shot("conversation small phone");
  } catch (err) {
    await ks.shot("failure").catch(() => {});
    k.log.push("SMALL PHONE FAILED: " + err.message);
  } finally {
    await ks.finish();
  }
  console.log("PASS", k.dir, k.log);
} catch (err) {
  await k.shot("failure").catch(() => {});
  console.error("FAIL", err.message);
  k.log.push("FAIL: " + err.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
