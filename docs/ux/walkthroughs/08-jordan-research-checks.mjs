import * as K from "./kit.mjs";

const k = await K.start({ width: "small-phone", name: "08-jordan-research-checks" });
const { page } = k;
try {
  await K.setupProfile(page, {
    name: "Raj",
    abilities: { hands: "Left hand only", reading: "Only key words", typing: "Slowly", speech: "Slurred" },
  });
  await k.shot("small phone conversation");
  await K.openSettings(page);
  await page.getByRole("button", { name: "Join a study", exact: true }).click();
  await page.getByLabel("Study code").fill("LU-STROKE-01");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "I agree", exact: true }).click();
  await page.getByText(/You are in the study/).waitFor();
  const box = page.getByRole("checkbox", { name: "Keep my timing stats" });
  console.log("timing stats checked after join:", await box.isChecked());
  await page.getByText(/You are in the study/).scrollIntoViewIfNeeded();
  await k.shot("small phone joined");
  await page.getByRole("button", { name: "Leave the study", exact: true }).click();
  await page.getByRole("button", { name: "Leave and delete my stats", exact: true }).click();
  await page.getByRole("button", { name: "Join a study", exact: true }).waitFor();
  console.log("left study ok");
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
