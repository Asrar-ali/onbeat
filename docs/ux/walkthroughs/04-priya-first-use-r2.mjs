// Story 4 (Priya), round 2: first-time user. Clicks through first-run by hand (no setupProfile).
// Usage: node docs/ux/walkthroughs/04-priya-first-use-r2.mjs [phone|small-phone]
import * as K from "./kit.mjs";

const size = process.argv[2] === "small-phone" ? "small-phone" : "phone";
const name = size === "small-phone" ? "04-priya-first-use-r2-small" : "04-priya-first-use-r2";
const T0 = Date.now();
const secs = () => ((Date.now() - T0) / 1000).toFixed(1);
const log = [];
const note = (s) => { log.push(`[${secs()}s] ${s}`); console.log(`[${secs()}s] ${s}`); };

const k = await K.start({ size, name });
const p = k.page;
note(`page loaded (${size}); T0 includes browser launch and the first navigation`);

const tap = async (label, opts = {}) => {
  await p.getByRole("button", { name: label, exact: true }).click(opts);
  await p.waitForTimeout(300);
};
const visibleHeading = async () => {
  const hs = await p.getByRole("heading").allInnerTexts().catch(() => []);
  return hs.map((h) => h.trim()).filter(Boolean);
};

// Layout checks on the conversation screen: is each control on screen without scrolling, and how big is it?
const layout = () =>
  p.evaluate(() => {
    const vh = innerHeight;
    const find = (t) => [...document.querySelectorAll("button")].find((b) => b.offsetParent && b.innerText.trim() === t);
    const box = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height), inViewport: b.bottom <= vh && b.right <= innerWidth && b.top >= 0 };
    };
    const ha = [...document.querySelectorAll("button")].find((b) => b.offsetParent && /^Ha!/.test(b.innerText.trim()));
    return {
      vw: innerWidth, vh,
      Ha: box(ha),
      Speak: box(find("Speak")),
      Emergency: box([...document.querySelectorAll("button")].find((b) => b.offsetParent && /Emergency/.test(b.getAttribute("aria-label") ?? b.innerText))),
      docScrollWidth: document.documentElement.scrollWidth,
    };
  });

try {
  // ---- First-run, by hand, as Priya would: read the screen, tap what makes sense.
  await k.step("setup: name", async () => {
    await p.getByLabel("What's your name?").fill("Priya");
    await tap("Next");
  });
  await k.shot("setup-after-name");
  note(`screen after name: ${JSON.stringify(await visibleHeading())}`);

  // Loop over the rest of setup, screen by screen, until the conversation screen shows.
  let tapsInSetup = 1;
  for (let i = 0; i < 8; i++) {
    if (await p.getByLabel("Type a reply").isVisible().catch(() => false)) break;
    const heads = await visibleHeading();
    const onAbilities = heads.some((h) => /How do you use your phone|How do you talk, hear and see/.test(h));
    const onAbout = await p.getByLabel("About you", { exact: true }).isVisible().catch(() => false);
    const onVoice = heads.some((h) => /How should your voice sound/.test(h));
    const onPeople = await p.locator("#person-name").isVisible().catch(() => false);
    if (onAbout) {
      await k.step("setup: skip about you", async () => tap("Next"));
    } else if (onAbilities) {
      await k.step("setup: skip abilities", async () => tap("Skip"));
    } else if (onVoice) {
      await k.step("setup: keep default voice", async () => tap("Next"));
    } else if (onPeople) {
      await k.step("setup: finish with no people or places", async () => tap("Finish"));
    } else {
      await p.waitForTimeout(400);
      continue;
    }
    tapsInSetup += 1;
    await k.shot(`setup-screen-${i + 1}`);
    note(`setup screen ${i + 1}: ${JSON.stringify(heads)}`);
  }
  await p.getByLabel("Type a reply").waitFor({ timeout: 30000 });
  note("conversation screen reached");
  await k.shot("conversation-ready");
  const readyLayout = await layout();
  note(`conversation layout before any line: ${JSON.stringify(readyLayout)}`);

  // ---- The story: mum asks, Priya answers from the replies.
  await k.step("They said: mum's question", async () => K.theySaid(p, "Are you in pain? Do you want soup?"));
  await k.shot("they-said-waiting");
  note("question added; waiting for replies");
  const replies = await k.step("wait for replies", async () => K.waitForReplies(p, { timeoutMs: 120000 }));
  note(`replies: ${JSON.stringify(replies)}; sources: ${JSON.stringify(await K.replySources(p))}`);
  await k.shot("replies");

  const pickedText = await k.step("pick reply 1", async () => K.pickReply(p, 1));
  const firstSpokenAt = secs();
  note(`first spoken reply at ${firstSpokenAt}s from T0: "${pickedText}"`);
  await k.shot("after-first-reply");

  await k.step("tap Ha!", async () => p.getByRole("button", { name: /^Ha!/ }).first().click().then(() => p.waitForTimeout(300)));
  await k.shot("after-ha");
  note(`spoken so far: ${JSON.stringify(await K.spoken(p))}`);

  await k.step("tap Wait, I have more", async () => tap("Wait, I have more."));
  await k.shot("after-wait");

  await k.step("type longer answer and speak", async () =>
    K.speakTyped(p, "Yes, my throat hurts. Soup would be lovely, thank you."));
  await k.shot("after-typed");
  note(`spoken: ${JSON.stringify(await K.spoken(p))}`);
  note(`layout after speaking: ${JSON.stringify(await layout())}`);

  console.log(JSON.stringify({ firstSpokenAt, picked: pickedText, layout: readyLayout }, null, 2));
} catch (e) {
  note(`FAILED: ${e.message}`);
  await k.shot("failure");
  process.exitCode = 1;
} finally {
  note("spoken total: " + JSON.stringify(await K.spoken(p).catch(() => [])));
  await k.finish();
}
