// The first-Listen sheet and the access gate, fixed: ONBEAT_URL=http://localhost:3330 node sheet-shots.mjs
import { start } from "../../walkthroughs/kit.mjs";

for (const [size, scheme] of [["phone", "light"], ["small-phone", "dark"]]) {
  const k = await start({ size, colorScheme: scheme, name: `fixed-sheet-${size}-${scheme}` });
  const { page } = k;
  await page.getByLabel("What's your name?").fill("Maya");
  const b = (n) => page.getByRole("button", { name: n, exact: true });
  await b("Next").click();
  await b("Next").click();
  await b("Skip abilities").click();
  await b("Next").click();
  await b("Finish").click();
  await page.getByLabel("Type a reply").waitFor();
  await page.getByRole("button", { name: /^Listen/ }).first().click();
  const dlg = page.getByRole("dialog", { name: "Before you listen" });
  await dlg.waitFor();
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => {
    const d = document.querySelector("dialog[open]");
    const b = [...d.querySelectorAll("button")].find((x) => x.textContent.includes("Save and listen"));
    const r = b.getBoundingClientRect();
    const dr = d.getBoundingClientRect();
    return { saveTop: Math.round(r.top), saveBottom: Math.round(r.bottom), dialogBottom: Math.round(dr.bottom), vh: innerHeight, scrollable: d.scrollHeight > d.clientHeight };
  });
  console.log(size, scheme, JSON.stringify(m));
  await page.screenshot({ path: `${k.dir}/sheet.png` });
  await k.finish();
}
