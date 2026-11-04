// Story 4 (Priya): first-time user, no kit setup helper. Clicks through first-run by hand.
import * as K from "./kit.mjs";

const T0 = Date.now();
const secs = () => ((Date.now() - T0) / 1000).toFixed(1);
const k = await K.start({ width: "phone", name: "04-priya-first-use" });
const p = k.page;
const log = [];
const note = (s) => { log.push(`[${secs()}s] ${s}`); console.log(`[${secs()}s] ${s}`); };
const tap = async (name, opts = {}) => {
  await p.getByRole("button", { name, exact: true }).click(opts);
  await p.waitForTimeout(300);
};

try {
  note("page loaded (start() returned; t0 includes browser launch)");
  await k.step("setup: name", async () => {
    await p.getByLabel("What's your name?").fill("Priya");
    await tap("Next");
  });
  await k.shot("setup-name-filled-about");
  await k.step("setup: skip about", async () => tap("Next"));
  await k.step("setup: skip abilities", async () => tap("Skip"));
  await k.shot("setup-voice");
  await k.step("setup: keep default voice", async () => tap("Next"));
  await k.shot("setup-people-places");
  await k.step("setup: finish with no people or places", async () => tap("Finish"));
  await p.getByLabel("Type a reply").waitFor({ timeout: 30000 });
  note("conversation screen reached");
  await k.step("dismiss energy check-in", async () => K.energyCheckIn(p, "skip"));
  await k.shot("conversation-ready");

  await k.step("They said: question from mum", async () => K.theySaid(p, "Are you in pain? Do you want soup?"));
  await k.shot("they-said-added-waiting");
  const replies = await k.step("wait for replies", async () => K.waitForReplies(p, { timeoutMs: 120000 }));
  note(`replies: ${JSON.stringify(replies)}`);
  await k.shot("replies");
  const picked = await k.step("pick first reply", async () => K.pickReply(p, 1));
  note(`first spoken reply at ${secs()}s from t0: "${picked}"`);
  await k.shot("after-first-reply");

  await k.step("tap Ha!", async () => tap("Ha!"));
  note(`spoken so far: ${JSON.stringify(await K.spoken(p))}`);
  await k.shot("after-ha");

  await k.step("tap Wait, I have more", async () => tap("Wait, I have more."));
  await k.shot("after-wait");

  await k.step("type longer answer and speak", async () =>
    K.speakTyped(p, "Yes, my throat hurts. Soup would be lovely, thank you."));
  note(`spoken: ${JSON.stringify(await K.spoken(p))}`);
  await k.shot("after-typed");
} catch (e) {
  note(`FAILED: ${e.message}`);
  await k.shot("failure");
  process.exitCode = 1;
} finally {
  note("spoken total: " + JSON.stringify(await K.spoken(p).catch(() => [])));
  await k.finish();
}
