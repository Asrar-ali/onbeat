// Story 6 round 2 (Ana, the supporter): set up Raj's profile from a discharge summary, check the suggested notes are
// unticked by default, keep the ones Raj picks, export, import in a fresh context, re-export and compare.
// Also: dark-mode review screen, and the small-phone main screen.
import * as K from "./kit.mjs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const DOC = path.join(here, "fixtures", "raj-discharge-summary.txt");
const STORY = "06-ana-supporter-r2";
const exportFile = path.join(here, "shots", STORY, "raj-profile-export.json");
const reExportFile = path.join(here, "shots", STORY, "raj-profile-reexport.json");

const k = await K.start({ width: "phone", name: STORY });
const { page } = k;

async function readDocument(p, log) {
  const t0 = Date.now();
  await p.getByLabel(/Choose a document/).setInputFiles(DOC);
  await p.getByRole("heading", { name: "Check these notes" }).waitFor({ timeout: 120000 });
  log.push(`document read took ${Math.round((Date.now() - t0) / 1000)} s`);
  const items = await p.locator("ul li").allInnerTexts();
  const ticked = await p.locator("ul li input[type=checkbox]").evaluateAll((els) => els.map((e) => e.checked));
  const keepBtn = p.getByRole("button", { name: /^Keep \d+ notes?$/ });
  const keepLabel = (await keepBtn.textContent())?.trim();
  const keepDisabled = await keepBtn.isDisabled();
  const edits = await p.getByRole("button", { name: /^Edit:/ }).count();
  log.push("review items: " + JSON.stringify(items.map((t) => t.replace(/\s+/g, " ").trim())));
  log.push("ticked by default: " + JSON.stringify(ticked));
  log.push(`keep button before tick: "${keepLabel}" disabled=${keepDisabled}; Edit buttons: ${edits}`);
  return { items, ticked };
}

try {
  await k.step("A: name the profile", async () => {
    await page.getByLabel("What's your name?").fill("Raj");
    await page.getByRole("button", { name: "Next", exact: true }).click();
  });
  await k.shot("setup about step");

  await k.step("B: start from a document", async () => {
    await page.getByRole("button", { name: "Start from a document", exact: true }).click();
  });
  await k.shot("document chooser");

  await k.step("C: choose discharge summary and wait for suggestions", async () => {
    await readDocument(page, k.log);
  });
  await k.shot("suggested notes review (nothing ticked)");

  await k.step("D: Raj ticks the notes he picks, then Keep", async () => {
    // Keep starts disabled; Raj ticks two lines (the first two suggestions) and keeps them.
    const boxes = page.locator("ul li input[type=checkbox]");
    const n = await boxes.count();
    k.log.push(`suggestions: ${n}`);
    await boxes.nth(0).check();
    if (n > 1) await boxes.nth(1).check();
    await k.shot("two notes ticked");
    const label = await K.approve(page, { lines: "none" });
    k.log.push(`pressed: "${label}"`);
    await page.getByText(/notes? from your document will be added/).waitFor({ timeout: 10000 }).catch(() => {});
  });
  await k.shot("after keeping");

  await k.step("E: rest of setup", async () => {
    await page.getByRole("button", { name: "Next", exact: true }).click(); // abilities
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
  try {
    await k2.step("G: import in fresh context", async () => {
      await k2.page.getByLabel("Have an OnBeat export? Import it").setInputFiles(exportFile);
      await k2.page.getByLabel("Type a reply").waitFor({ timeout: 30000 });
    });
    await k2.shot("after import");
    k2.log.push("energy question after import: " + (await k2.page.getByRole("group", { name: "How is your energy today?" }).isVisible().catch(() => false)));
    await k2.step("H: re-export and compare", async () => {
      await k2.page.getByRole("button", { name: /Raj/ }).first().click();
      const dl = k2.page.waitForEvent("download");
      await k2.page.getByRole("button", { name: "Export this profile", exact: true }).click();
      const download = await dl;
      await download.saveAs(reExportFile);
    });
    const a = JSON.parse(readFileSync(exportFile, "utf8"));
    const b = JSON.parse(readFileSync(reExportFile, "utf8"));
    const strip = (notes) => notes.map(({ id, ...rest }) => rest);
    k.log.push(`import check: name ${a.profile.name} -> ${b.profile.name}; notes ${a.notes.length} -> ${b.notes.length}; same notes ignoring ids: ${JSON.stringify(strip(a.notes)) === JSON.stringify(strip(b.notes))}; phrases ${a.phrases.length} -> ${b.phrases.length}`);
    k.log.push("exported notes: " + JSON.stringify(a.notes));
  } finally {
    await k2.finish();
  }

  // Dark mode: the review screen and the main screen.
  const kd = await K.start({ width: "phone", name: `${STORY}-dark`, colorScheme: "dark" });
  try {
    await kd.step("dark: review screen", async () => {
      await kd.page.getByLabel("What's your name?").fill("Raj");
      await kd.page.getByRole("button", { name: "Next", exact: true }).click();
      await kd.page.getByRole("button", { name: "Start from a document", exact: true }).click();
      await readDocument(kd.page, kd.log);
    });
    await kd.shot("dark review");
  } catch (err) {
    await kd.shot("dark failure").catch(() => {});
    k.log.push("DARK FAILED: " + err.message);
  } finally {
    await kd.finish();
  }

  // Small phone, main screen.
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
  console.log("DONE", k.dir, k.log);
} catch (err) {
  await k.shot("failure").catch(() => {});
  console.error("FAIL", err.message);
  k.log.push("FAIL: " + err.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
