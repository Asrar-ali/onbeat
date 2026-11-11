# OnBeat walkthrough kit

Playwright helpers so an agent can use OnBeat like a person and screenshot each step. The server must be up (`http://localhost:3200`, or set `ONBEAT_URL`).

1. Write a script next to `kit.mjs`: `import * as K from "./kit.mjs"`. Run it with `node myscript.mjs`.
2. `const k = await K.start({ width: "phone", name: "my-run" })` (presets phone 390x844, small-phone 320x640, tablet 820x1180, desktop 1280x800; or `width`, `height`, `colorScheme: "dark"`). Returns `{ page, shot, step, log, finish }`.
3. `await K.setupProfile(k.page, { name, about, abilities: { hands: "Left hand only", speech: "Slurred", input: "A switch" }, people: [{ name: "Sam", text: "my barista" }], places: [{ name: "Cafe", text: "..." }] })` goes through first-run setup (6 steps: name, about you, two abilities screens, voice, people and places) to the conversation screen. Each ability choice is clicked on whichever of the two abilities screens shows it; with no `abilities` it presses Skip (which jumps to the voice step). A fresh profile gets no energy question (see 5).
4. `K.theySaid(page, text)`, `K.waitForReplies(page)` (waits for replies for the CURRENT line that are enabled: no "Thinking about replies…", not stale; returns their texts; the local model needs 10-60 s; pass `{ timeoutMs }`), `K.replySources(page)` ("model" | "notes" | "phrase" per reply: "From your notes" are quick answers that skipped the model), `K.pickReply(page, 1)` (waits until enabled), `K.speakTyped(page, text)`; `K.spoken(page)` lists what was spoken (speech is stubbed, nothing plays).
5. `K.openSettings`, `K.openMore(page, "Read a letter or form" | "Share on their phone")`, `K.openAsk`, `K.setContext(page, { place, person, pack })`, `K.energyCheckIn(page, "good"|"okay"|"low"|"skip")`. They work on phones (everything is in the menu sheet behind the profile-name button) and wide layouts (Ask is a top-bar button; Read and Share are behind "More"). `energyCheckIn` only finds the question from a profile's SECOND day, so it returns false after 1 s on a new profile; to see it, `page.clock.setFixedTime(Date.now() + 36 h)` and reload.
6. Approval cards ("Needs your OK") are tick-to-keep checklists: lines OnBeat wrote ("Added by OnBeat") arrive unticked, and Save / Do it stay disabled until a tick. `K.tickLine(page, "line text")` ticks one line (also works for document-import notes); `K.approve(page, { lines: "all" | ["text", ...] | "none" })` ticks lines (default all) and presses the go-ahead ("Do it", "Save on this phone"), or "Keep N notes" on a document import, returning the button label. OnBeat's wording of lines varies run to run, so use "all" or read the card first. "Don't" is `page.getByRole("button", { name: /^Don't/ })`.
7. Switch scanning: `K.setupProfile(..., abilities: { input: "A switch" })`, `K.setScanMode(page, "step"|"auto")` (call before setup to start in that mode), `K.scanPosition(page)`, `K.scanSelect(page, "Menu")` (waits for the highlight in auto, steps with the bar's Next in step mode, selects; returns presses), `K.keyStep(page, key)` (step: Space next, Enter select, Escape back; auto: any key selects), `K.pressSwitch(page, n, "Next"|"Select")` (uses the open panel's own bar). Scan order is Replies, Floor lines, Type, Menu, Emergency. Emergency in auto scan needs a second press ("Press again to call for help"); the emergency card starts on "Stop speaking", then "Close". The menu is two levels: select the "Menu" group, then the "Menu" item, then scan to "Settings" etc. (do not use Space on a focused Menu button in step scan: it clicks it).
8. `await k.shot("label")` saves `shots/<name>/NN-label.png` (full page) and returns the path. `k.step("label", async () => {...})` times a step. `await k.finish()` writes `shots/<name>/steps.json` and closes the browser.
9. Errors say which helper failed: `[kit] pickReply(1) failed: ...`. Take a `shot` in your catch block to see the screen. Gotchas: if the app says "Suggestions are paused", the server refused the session (per-address cap); `start()` already sends a random x-forwarded-for, so just rerun. Replies are real model output, so wording and count (often 2-3) vary. Reply numbers are 1-based. Quick reactions ("Mm-hmm") are not replies. A new profile each run: every `start()` is a fresh browser with empty storage. Facts about this build: the Research study join (story 8) is hidden unless NEXT_PUBLIC_STUDY_CONTACT / NEXT_PUBLIC_STUDY_REB are set, which they are not on the shared server, so it cannot be reached; the partner page names the person who shared.
10. Files to upload (Read a letter or form, notes from a document) are in `fixtures/`: `raj-discharge-summary.txt` and `ontario-disability-support-application.pdf` (or `.txt`). Use `page.getByLabel(/Choose a letter or form/).setInputFiles(path)`.

## Example

```js
import { start, setupProfile, theySaid, waitForReplies, pickReply, openSettings } from "./kit.mjs";

const k = await start({ width: "phone", name: "example" });
try {
  await setupProfile(k.page, { name: "Test" });
  await theySaid(k.page, "How are you today?");
  console.log(await waitForReplies(k.page));
  await k.shot("replies");
  await pickReply(k.page, 1);
  await k.shot("after-pick");
  await openSettings(k.page);
  await k.shot("settings");
} catch (e) {
  await k.shot("failure");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await k.finish();
}
```
See `example.mjs` for the same with `step()` timing.
