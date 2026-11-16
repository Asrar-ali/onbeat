// Top bar with the demo profile at 390 and 320: is the controls row still one row? ONBEAT_URL=http://localhost:3340
import { start } from "./kit.mjs";

for (const [w, h] of [[390, 844], [320, 640]]) {
  const k = await start({ width: w, height: h, name: `ux3-bar-${w}` });
  const { page } = k;
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  await page.getByRole("heading", { name: "Replies" }).waitFor({ state: "attached" });
  await page.waitForTimeout(800);
  const header = page.locator("header").first();
  console.log(w, "row", await header.locator("> div").first().boundingBox(), "bar", await header.boundingBox());
  await page.screenshot({ path: `${k.dir}/bar.png`, clip: { x: 0, y: 0, width: w, height: 220 } });
  await k.finish();
}
