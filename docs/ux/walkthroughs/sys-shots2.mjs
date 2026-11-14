import { start, setupProfile } from "./kit.mjs";
for (const [size, scheme] of [["phone","light"],["small-phone","dark"]]) {
  const k = await start({ size, colorScheme: scheme, name: `sys2-${size}-${scheme}` });
  const p = k.page;
  await setupProfile(p, { name: "Sam", abilities: { a: "Yes, easily" } });
  await p.locator("[data-scan-menu-button]").click();
  await p.waitForTimeout(300);
  await k.shot("menu");
  await p.getByRole("button", { name: /^settings/i }).or(p.getByRole("menuitem", { name: /settings/i })).first().click();
  await p.waitForTimeout(500);
  await k.shot("settings-top");
  await p.locator("dialog[open]").evaluate((d) => d.scrollTo(0, 900));
  await p.waitForTimeout(300);
  await k.shot("settings-scrolled");
  const r = await p.evaluate(() => { const h=document.querySelector("dialog[open] .sheet-head").getBoundingClientRect(); return {top:h.top,h:h.height,active:document.activeElement?.tagName}; });
  console.log(size, scheme, JSON.stringify(r));
  await k.finish();
}
