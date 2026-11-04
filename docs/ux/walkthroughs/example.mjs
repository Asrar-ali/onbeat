// End-to-end example: phone size, set up "Test", get replies, pick one, open Settings.
// Run: node docs/ux/walkthroughs/example.mjs   (server must be up at http://localhost:3200)
import { start, setupProfile, theySaid, waitForReplies, pickReply, openSettings, spoken } from "./kit.mjs";

const k = await start({ width: "phone", name: "example" });
try {
  await k.step("setup", async () => {
    await setupProfile(k.page, { name: "Test", about: "I type to talk. I can hear fine." });
    await k.shot("conversation-screen");
  });
  await k.step("they said + replies", async () => {
    await theySaid(k.page, "How are you today?");
    const replies = await waitForReplies(k.page);
    k.log.push(`replies: ${replies.join(" | ")}`);
    await k.shot("replies");
  });
  await k.step("pick reply 1", async () => {
    const text = await pickReply(k.page, 1);
    k.log.push(`spoken: ${(await spoken(k.page)).join(" | ")} (picked "${text}")`);
    await k.shot("after-pick");
  });
  await k.step("settings", async () => {
    await openSettings(k.page);
    await k.shot("settings");
  });
  console.log("PASS", k.dir, k.log);
} catch (err) {
  await k.shot("failure").catch(() => {});
  console.error("FAIL", err.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
