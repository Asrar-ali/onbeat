// Looks at the Settings fixes: drawer, emergency card, profile menu. Run with ONBEAT_URL=http://localhost:3340.
import { start, setupProfile, openSettings } from "./kit.mjs";

const sizes = [["phone", 390, 844], ["small-phone", 320, 640]];
for (const [sizeName, width, height] of sizes) {
  for (const scheme of ["light", "dark"]) {
    const k = await start({ width, height, name: `ux3-settings-${sizeName}-${scheme}`, colorScheme: scheme });
    const { page } = k;
    try {
      await setupProfile(page, { name: "Dana", abilities: { hands: "Both hands" } });
      await openSettings(page);
      const dlg = page.getByRole("dialog", { name: "Settings" });
      await page.waitForTimeout(400);
      await dlg.screenshot({ path: `${k.dir}/settings-closed.png` });
      const m = await dlg.evaluate((d) => ({ sh: d.scrollHeight, ch: d.clientHeight, sw: document.documentElement.scrollWidth, vw: innerWidth }));
      console.log(sizeName, scheme, "settings", JSON.stringify(m));
      // Open every part: still one scroll, Done stays in view.
      for (const name of ["Voice", "Emergency card", "Replies and keys", "Abilities", "Privacy and data", "About OnBeat"]) {
        await dlg.getByRole("button", { name, exact: true }).click().catch((e) => console.log("no section", name));
      }
      await dlg.screenshot({ path: `${k.dir}/settings-all-top.png` });
      const done = dlg.getByRole("button", { name: "Done", exact: true });
      const r = await done.boundingBox();
      console.log(sizeName, scheme, "done rect", JSON.stringify(r), "scrollH", await dlg.evaluate((d) => d.scrollHeight));
      await dlg.evaluate((d) => (d.scrollTop = d.scrollHeight));
      await dlg.screenshot({ path: `${k.dir}/settings-all-bottom.png` });
      await dlg.evaluate((d) => (d.scrollTop = 700));
      await dlg.screenshot({ path: `${k.dir}/settings-all-mid.png` });
      // Caption size row at this width.
      await dlg.evaluate((d) => (d.scrollTop = 0));
      await dlg.getByRole("button", { name: "Voice", exact: true }).click();
      await dlg.getByRole("button", { name: "Replies and keys", exact: true }).click();
      await dlg.getByRole("button", { name: "Privacy and data", exact: true }).click();
      await dlg.getByRole("button", { name: "Emergency card", exact: true }).click();
      await dlg.screenshot({ path: `${k.dir}/settings-emergency-open.png` });
      await done.click();
      // Emergency card.
      await page.getByRole("button", { name: "Emergency" }).first().click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${k.dir}/emergency.png` });
      const call = page.getByRole("link", { name: /Call 911/ });
      console.log(sizeName, scheme, "call911", JSON.stringify(await call.boundingBox()));
      await page.keyboard.press("Escape");
      // Large text.
      await page.evaluate(() => (document.documentElement.style.fontSize = "30px"));
      await page.getByRole("button", { name: "Emergency" }).first().click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${k.dir}/emergency-big.png` });
      console.log(sizeName, scheme, "call911 big", JSON.stringify(await page.getByRole("link", { name: /Call 911/ }).boundingBox()), "vh", height);
      await page.keyboard.press("Escape");
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
      // Profile menu.
      await page.getByRole("button", { name: /^Dana/ }).first().click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${k.dir}/menu.png` });
      await page.getByRole("button", { name: "Delete this profile" }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${k.dir}/menu-delete.png` });
    } catch (e) {
      console.log(sizeName, scheme, "ERROR", e.message);
      await page.screenshot({ path: `${k.dir}/error.png` }).catch(() => {});
    }
    await k.finish();
  }
}
