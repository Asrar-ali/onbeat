// Story 4 variants: small-phone and dark, main conversation screen, same first-run path (by hand).
import * as K from "./kit.mjs";

async function firstRun(p) {
  await p.getByLabel("What's your name?").fill("Priya");
  for (const n of ["Next", "Next", "Skip", "Next", "Finish"]) {
    await p.getByRole("button", { name: n, exact: true }).click();
    await p.waitForTimeout(300);
  }
  await p.getByLabel("Type a reply").waitFor({ timeout: 30000 });
  await K.energyCheckIn(p, "skip");
}

for (const [size, scheme] of [["small-phone", "light"], ["phone", "dark"]]) {
  const t0 = Date.now();
  const k = await K.start({ size, name: `04-priya-${size}-${scheme}`, colorScheme: scheme });
  const p = k.page;
  try {
    await firstRun(p);
    await K.theySaid(p, "Are you in pain? Do you want soup?");
    const replies = await K.waitForReplies(p, { timeoutMs: 120000 });
    console.log(size, scheme, "replies:", JSON.stringify(replies), "at", (Date.now() - t0) / 1000, "s");
    await k.shot(`conversation-${size}-${scheme}`);
    const boxes = await p.evaluate(() => {
      const r = (t) => { const el = [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === t && b.offsetParent); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth }; };
      return { Emergency: r("Emergency"), HaChip: r("Ha!"), Speak: r("Speak"), Words: r("Words") };
    });
    console.log(size, scheme, "boxes:", JSON.stringify(boxes));
  } catch (e) {
    console.log(size, scheme, "FAILED:", e.message);
    await k.shot(`failure-${size}-${scheme}`);
  } finally {
    await k.finish();
  }
}
