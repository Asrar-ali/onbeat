// After-WP6 capture: the same screens as design-review.mjs (setup, conversation, settings, menus, share, site pages) at phone/desktop x light/dark -> shots/design-after/.
// Point it at a running build with ONBEAT_URL=http://localhost:3136 node design-after.mjs. The setup walk loops Next until the people step, so it survives setup changes.
import * as K from "./kit.mjs";
import path from "node:path";
import { mkdirSync } from "node:fs";
const out = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "shots", "design-after");
mkdirSync(out, { recursive: true });
const combos = [["phone","light"],["phone","dark"],["desktop","light"],["desktop","dark"]];
for (const [size, scheme] of combos) {
  const tag = `${size}-${scheme}`;
  const k = await K.start({ width: size, name: `design-after/${tag}`, colorScheme: scheme });
  const p = k.page;
  const safe = async (label, fn) => { try { await fn(); } catch (e) { console.log(tag, label, "FAILED", e.message); await k.shot(`FAIL-${label}`).catch(()=>{}); } };
  await safe("setup", async () => {
    await k.shot("setup-1-name");
    await p.getByLabel("What's your name?").fill("Raj");
    await p.getByRole("button",{name:"Next",exact:true}).click(); await k.shot("setup-2-about");
    await p.getByLabel("About you",{exact:true}).fill("I had a stroke. I understand everything. Words are hard. Give me time.");
    await p.getByRole("button",{name:"Next",exact:true}).click(); await k.shot("setup-3-abilities");
    for (let i = 0; i < 6 && !(await p.locator("#person-name").isVisible().catch(()=>false)); i++) {
      const hand = p.getByRole("radio",{name:"Left hand only",exact:true});
      if (await hand.isVisible().catch(()=>false)) await hand.check();
      await k.shot(`setup-step-${i+3}`);
      await p.getByRole("button",{name:"Next",exact:true}).click(); await p.waitForTimeout(300);
    }
    await k.shot("setup-people");
    await p.locator("#person-name").fill("Maria"); await p.locator("#person-text").fill("my physio");
    await p.getByRole("button",{name:"Add person",exact:true}).click();
    await p.getByRole("button",{name:"Finish",exact:true}).click();
    await p.getByLabel("Type a reply").waitFor({timeout:30000});
    await k.shot("conversation-first-view-energy");
    await K.energyCheckIn(p,"skip");
    await k.shot("conversation-empty");
  });
  await safe("replies", async () => {
    await K.theySaid(p, "How has your arm been this week?");
    await k.shot("they-said-waiting");
    await K.waitForReplies(p,{timeoutMs:60000});
    await k.shot("conversation-replies");
    await p.evaluate(()=>{ window.speechSynthesis.speak = (u)=>{ window.__spoken.push(u.text); }; });
    await K.pickReply(p,1).catch(()=>{});
    await k.shot("conversation-speaking");
    await p.evaluate(()=>{ window.speechSynthesis.speak = (u)=>{ window.__spoken.push(u.text); setTimeout(()=>u.onend&&u.onend(new Event("end")),30)}; });
  });
  await safe("settings", async () => { await K.openSettings(p); await k.shot("settings-top"); await p.mouse.wheel(0,900); await k.shot("settings-scrolled");
    await p.keyboard.press("Escape"); await p.getByRole("button",{name:/Close/}).first().click({timeout:1500}).catch(()=>{}); });
  await safe("notes", async () => { if (size==="desktop") await p.getByRole("button",{name:"Raj",exact:true}).click(); await K.openMore(p,"Your notes"); await p.waitForTimeout(500); await k.shot("notes"); await p.keyboard.press("Escape"); await p.getByRole("button",{name:/Close|Done|Back/}).first().click({timeout:1500}).catch(()=>{}); });
  await safe("ask", async () => { await p.reload({waitUntil:"domcontentloaded"}); await p.getByLabel("Type a reply").waitFor(); await K.energyCheckIn(p,"skip"); await K.openAsk(p); await p.waitForTimeout(800); await k.shot("ask"); });
  await safe("scripts", async () => { await p.reload({waitUntil:"domcontentloaded"}); await p.getByLabel("Type a reply").waitFor(); await K.energyCheckIn(p,"skip"); if (size==="desktop") await p.getByRole("button",{name:"Raj",exact:true}).click(); await K.openMore(p,"Scripts"); await p.waitForTimeout(500); await k.shot("scripts"); });
  await safe("menu", async () => { await p.reload({waitUntil:"domcontentloaded"}); await p.getByLabel("Type a reply").waitFor(); await K.energyCheckIn(p,"skip"); 
     const more = p.getByRole("button",{name:/^More(,|$)/});
     if (await more.isVisible().catch(()=>false)) await more.click(); else { const m = p.locator('button[aria-expanded="false"][aria-controls$="-panel"]'); for (let i=0;i<await m.count();i++){ const l=((await m.nth(i).getAttribute("aria-label"))??(await m.nth(i).innerText())).trim(); if(!/^Where and who/.test(l)){await m.nth(i).click();break;} } }
     await p.waitForTimeout(500); await k.shot("menu-open"); });
  await safe("profile-menu", async () => { if (size!=="desktop") return; await p.reload({waitUntil:"domcontentloaded"}); await p.getByLabel("Type a reply").waitFor(); await K.energyCheckIn(p,"skip"); await p.getByRole("button",{name:"Raj",exact:true}).click(); await p.waitForTimeout(400); await k.shot("profile-menu-open"); });
  await safe("share", async () => { await p.reload({waitUntil:"domcontentloaded"}); await p.getByLabel("Type a reply").waitFor(); await K.energyCheckIn(p,"skip"); await K.openMore(p,"Share on their phone"); await p.waitForTimeout(500); await k.shot("share-before");
     await p.getByRole("button",{name:"Start sharing",exact:true}).click(); await p.locator("#partner-link").waitFor({timeout:20000}); const link = await p.locator("#partner-link").inputValue(); await k.shot("share-live");
     const ctx = await k.browser.newContext({viewport: size==="phone"?{width:390,height:844}:{width:1280,height:800}, colorScheme: scheme, extraHTTPHeaders:{"x-forwarded-for":"203.0.113.250"}});
     const m = await ctx.newPage(); await m.goto(link,{waitUntil:"domcontentloaded"}); await m.waitForTimeout(2500); await m.screenshot({path:path.join(k.dir,"partner-page.png"),fullPage:true}); await ctx.close(); });
  for (const route of ["/about","/privacy","/safety"]) await safe(route, async () => { await p.goto(route,{waitUntil:"domcontentloaded"}); await p.waitForTimeout(500); await k.shot(`page${route.replace("/","-")}`); });
  await k.finish();
}
console.log("done");
