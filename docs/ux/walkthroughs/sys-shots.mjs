// Screenshots of the visual-system fixes: main, setup, settings, emergency, partner, root error. node sys-shots.mjs
import { start, setupProfile, theySaid, waitForReplies } from "./kit.mjs";

for (const size of ["phone", "small-phone"]) {
  for (const scheme of ["light", "dark"]) {
    const k = await start({ size, colorScheme: scheme, name: `sys-${size}-${scheme}` });
    const p = k.page;
    try {
      await k.shot("first-run");
      await setupProfile(p, { name: "Sam", abilities: { a: "Yes, easily" } });
      await k.shot("main");
      await theySaid(p, "How are you feeling today?");
      await waitForReplies(p, { timeoutMs: 8000 }).catch(() => {});
      await k.shot("replies");
      for (const [label, name] of [["Settings", /settings/i], ["Emergency", /emergency/i]]) {
        const b = p.getByRole("button", { name }).first();
        if (await b.count()) {
          await b.click();
          await p.waitForTimeout(400);
          await k.shot(label);
          await p.keyboard.press("Escape");
          await p.waitForTimeout(300);
        }
      }
      const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, head: document.querySelector("header")?.getBoundingClientRect().height }));
      console.log(size, scheme, JSON.stringify(m));
    } catch (e) {
      console.log(size, scheme, "ERR", e.message);
      await k.shot("error").catch(() => {});
    }
    await k.finish();
  }
}
