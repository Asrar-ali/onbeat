import { readFileSync } from "node:fs";
import * as K from "./kit.mjs";

const k = await K.start({ width: "phone", name: "08-jordan-research" });
const { page } = k;
const spokenLines = [];
let savedPath = null;

try {
  await k.step("setup Raj profile", async () => {
    await K.setupProfile(page, {
      name: "Raj",
      about: "I had a stroke. I understand everything. Words are hard. Give me time.",
      abilities: { hands: "Left hand only", reading: "Only key words", typing: "Slowly", speech: "Slurred" },
      people: [{ name: "Maria", text: "my physio" }],
      places: [{ name: "Physio clinic", text: "" }],
    });
  });
  await k.shot("conversation after setup");

  await k.step("use app: a few replies before joining", async () => {
    await K.theySaid(page, "How are you feeling today?");
    const texts = await K.waitForReplies(page, { timeoutMs: 120000 });
    console.log("replies:", texts);
    await k.shot("replies before joining");
    spokenLines.push(await K.pickReply(page, 1));
    await K.speakTyped(page, "I feel tired today.");
    spokenLines.push("I feel tired today.");
  });
  await k.shot("after two lines spoken");

  await k.step("open Settings", async () => {
    await K.openSettings(page);
  });
  await k.shot("settings top");

  await k.step("Join a study: open", async () => {
    await page.getByRole("button", { name: "Join a study", exact: true }).click();
  });
  await k.shot("join a study: code step");

  await k.step("Join a study: enter code and continue", async () => {
    await page.getByLabel("Study code").fill("LU-STROKE-01");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "I agree", exact: true }).waitFor();
  });
  await k.shot("consent text top");
  await page.getByRole("heading", { name: "Ethics approval" }).scrollIntoViewIfNeeded();
  await k.shot("consent text bottom");

  await k.step("read consent and I agree", async () => {
    await page.getByRole("button", { name: "I agree", exact: true }).click();
    await page.getByText(/You are in the study/).waitFor();
  });
  await k.shot("joined");

  await k.step("use app: more replies after joining", async () => {
    await page.getByRole("button", { name: "Close", exact: true }).click().catch(() => {});
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await K.theySaid(page, "Does the arm feel stiff or sore?");
    await K.waitForReplies(page, { timeoutMs: 120000 });
    spokenLines.push(await K.pickReply(page, 1));
    await K.speakTyped(page, "Stiff, not sore.");
    spokenLines.push("Stiff, not sore.");
  });
  await k.shot("after more lines");

  await k.step("export and save study file", async () => {
    await K.openSettings(page);
    await page.getByRole("button", { name: "Save study file", exact: true }).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Save study file", exact: true }).click(),
    ]);
    savedPath = `${k.dir}/study-file.json`;
    await download.saveAs(savedPath);
    console.log("saved:", download.suggestedFilename());
    await page.getByText(/Saved\. Nothing was sent\./).waitFor();
  });
  await k.shot("study file saved");

  await k.step("open the study file and check for words", async () => {
    const text = readFileSync(savedPath, "utf8");
    const leaks = spokenLines.filter((line) => text.toLowerCase().includes(line.toLowerCase().replace(/[.?!]$/, "")));
    const replyLeaks = ["How are you feeling today?", "Does the arm feel stiff or sore?", "I feel tired today.", "Stiff, not sore."].filter((s) =>
      text.includes(s),
    );
    console.log("file bytes:", text.length);
    console.log("spoken/typed lines found in file:", leaks, replyLeaks);
    console.log(text);
  });

  await k.step("leave the study", async () => {
    await page.getByRole("button", { name: "Leave the study", exact: true }).click();
    await page.getByText("Leave the study?").waitFor();
  });
  await k.shot("leave: two choices");
  await k.step("leave and delete stats", async () => {
    await page.getByRole("button", { name: "Leave and delete my stats", exact: true }).click();
    await page.getByRole("button", { name: "Join a study", exact: true }).waitFor();
  });
  await k.shot("left the study");
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
