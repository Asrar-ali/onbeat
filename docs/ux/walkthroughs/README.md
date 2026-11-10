# OnBeat walkthrough kit

Playwright helpers so an agent can use OnBeat like a person and screenshot each step. The server must be up (`http://localhost:3200`, or set `ONBEAT_URL`).

1. Write a script next to `kit.mjs`: `import * as K from "./kit.mjs"`. Run it with `node myscript.mjs`.
2. `const k = await K.start({ width: "phone", name: "my-run" })` (presets phone 390x844, small-phone 320x640, tablet 820x1180, desktop 1280x800; or `width`, `height`, `colorScheme: "dark"`). Returns `{ page, shot, step, log, finish }`.
3. `await K.setupProfile(k.page, { name, about, abilities: { hands: "Left hand only", input: "A switch" }, people: [{ name: "Sam", text: "my barista" }], places: [...] })` goes through first-run setup to the conversation screen.
4. `K.theySaid(page, text)`, `K.waitForReplies(page)` (returns reply texts; the local model needs 10-30 s the first time), `K.pickReply(page, 1)`, `K.speakTyped(page, text)`; `K.spoken(page)` lists what was spoken (speech is stubbed, nothing plays).
5. `K.openSettings`, `K.openMore(page, "Read a letter or form")`, `K.openAsk`, `K.setContext(page, { place, person, pack })`, `K.energyCheckIn(page, "good"|"okay"|"low"|"skip")`. They work on phone (menu behind the profile-name button) and wide layouts ("More").
6. Switch scanning: `K.setupProfile(..., abilities: { input: "A switch" })`, then `K.keyStep(page, "Space")` (next) / `"Enter"` (select), `K.pressSwitch(page, n, "Next"|"Select")`, `K.scanPosition(page)`. `K.setScanMode(page, "step"|"auto")` sets the mode.
7. `await k.shot("label")` saves `shots/<name>/NN-label.png` (full page) and returns the path. `k.step("label", async () => {...})` times a step. `await k.finish()` writes `shots/<name>/steps.json` and closes the browser.
8. Errors say which helper failed: `[kit] pickReply(1) failed: ...`. Take a `shot` in your catch block to see the screen.
9. Gotchas: if the app says "Suggestions are paused", the server refused the session (per-address cap); `start()` already sends a random x-forwarded-for, so just rerun. replies are real model output, so wording varies. Reply numbers are 1-based. Quick reactions ("Mm-hmm") are not replies. A new profile each run: every `start()` is a fresh browser with empty storage.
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
