import { expect, type Locator, type Page } from "@playwright/test";

const MODEL_LINES = [
  '{"reply": "Large, please.", "notes": []}',
  '{"reply": "Hi Sam, my usual please.", "notes": ["m-sam"]}',
  '{"reply": "What sizes do you have?", "notes": []}',
  '{"reactions": ["mm-hmm", "thanks"]}',
].join("\n");

/**
 * An address of its own for each test. The server allows 30 new sessions per address per hour and counts every
 * request with no x-forwarded-for as one address ("local"), so a full run from one address would run out.
 * A spec that sets its own address after this keeps it.
 */
export function uniqueAddress(): string {
  const part = () => 1 + Math.floor(Math.random() * 254);
  return `10.${part()}.${part()}.${part()}`;
}

export async function prepare(page: Page, theme?: string) {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": uniqueAddress() });
  // No model downloads in tests: the embedder falls back to text search and
  // the voice falls back to the (stubbed) browser speech engine.
  await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => route.abort());
  // No voice server in tests unless a test asks for one: with Kokoro's download blocked too,
  // the app falls back to the (stubbed) browser speech engine as before.
  await page.route("**/api/speak**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }));
  await page.route("**/api/suggest", (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", headers: { "x-onbeat-provider": "groq" }, body: MODEL_LINES }),
  );
  // No suggested notes unless a test asks for them.
  await page.route("**/api/learn", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ proposals: [] }) }));
  await page.route("**/api/notes-from-document", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        notes: [
          { kind: "preference", text: "I love chess." },
          { kind: "about-me", text: "I play online most evenings." },
        ],
        truncated: false,
      }),
    }),
  );
  await page.addInitScript((themeName) => {
    if (themeName) localStorage.setItem("onbeat:theme", themeName);
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    const rates: number[] = [];
    (window as unknown as { __rates: number[] }).__rates = rates;
    const synth = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [],
      cancel() {},
      pause() {},
      resume() {},
      addEventListener() {},
      removeEventListener() {},
      speak(u: SpeechSynthesisUtterance) {
        spoken.push(u.text);
        rates.push(u.rate);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 30);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  }, theme);
}

export async function startWithMaya(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a demo first" }).click();
  await page.getByRole("button", { name: /^Maya/ }).click();
  // At every width: below 640 px the place and person sit in the "Where and who" sheet.
  await expect(page.getByRole("heading", { name: "Replies" })).toBeAttached();
}

/** Opens the top bar’s More menu and presses one of its entries (Read a letter or form, Share on their phone). */
export async function fromMore(page: Page, name: string) {
  await page.getByRole("button", { name: /^More(,|$)/ }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

/** Types a line for the other person with "+ They said". */
export async function theySaid(page: Page, text: string) {
  await page.getByRole("button", { name: "They said", exact: true }).click();
  await page.getByLabel("What they said").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // From 1024 px the tray is beside the thread, so the pointer rests where the replies appear, and new replies
  // wait for it (they never change under a pointer). A person's hand moves away; so does the test's.
  await page.mouse.move(0, 0);
}

/** Fails unless a tap at the middle of `target` would reach it: nothing (such as the thread) is painted over it. */
export async function expectTappable(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  const hit = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return top !== null && (top === el || el.contains(top));
  });
  expect(hit, "something is painted over it").toBe(true);
}

/** Fails if the thread's list reaches into the reply tray. */
export async function expectThreadAboveTray(page: Page) {
  const list = await page.getByRole("list", { name: "Conversation lines" }).boundingBox();
  const tray = await page.locator(".tray").boundingBox();
  // From 1024 px the tray is the right-hand column, so it is enough that they sit side by side.
  const beside = list && tray && list.x + list.width <= tray.x + 1;
  expect(list && tray && (beside || list.y + list.height <= tray.y + 1), `thread ${JSON.stringify(list)} overlaps tray ${JSON.stringify(tray)}`).toBe(true);
}

/**
 * Waits until one-off animations and transitions, such as a new reply fading in, have finished,
 * so axe checks the colours people see rather than a frame halfway through a fade.
 */
export async function settle(page: Page) {
  const still = () =>
    page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity),
    );
  // Twice, a moment apart: a change that lands just after the first check (replies turning fresh again fade back
  // over 150 ms) would otherwise be measured mid-fade.
  await still();
  await page.waitForTimeout(250);
  await still();
}

/** Replaces the real hearing engine (see src/lib/hearing/browser.ts); tests drive it with `window.__hear`. */
export async function installFakeHearing(page: Page, startsAs: "listening" | "denied" = "listening") {
  await page.addInitScript((initial) => {
    type Listener = (value: unknown) => void;
    const listeners = new Map<string, Set<Listener>>();
    const emit = (event: string, value: unknown) => listeners.get(event)?.forEach((cb) => cb(value));
    const fake = {
      status: "off",
      on(event: string, cb: Listener) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(cb);
        return () => listeners.get(event)!.delete(cb);
      },
      async start() {
        fake.status = initial;
        emit("status", initial);
      },
      stop() {
        fake.status = "off";
        emit("status", "off");
      },
      pause() {},
      resume() {},
      mute() {},
      unmute() {},
    };
    const w = window as unknown as { __onbeatHearing: unknown; __hear: typeof emit };
    w.__onbeatHearing = fake;
    w.__hear = emit;
  }, startsAs);
}

/**
 * Presses Listen for the first time. The privacy sheet comes up; this answers it with the choices
 * given (both off unless said otherwise), which also starts listening.
 */
export async function listen(page: Page, choices: { cloudCaptions?: boolean; notes?: boolean } = {}) {
  await page.getByRole("button", { name: "Listen" }).click();
  const sheet = page.getByRole("dialog", { name: "Before you listen" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("checkbox", { name: "Clearer captions" }).setChecked(choices.cloudCaptions ?? false);
  await sheet.getByRole("checkbox", { name: "Suggest notes from my conversations" }).setChecked(choices.notes ?? false);
  await sheet.getByRole("button", { name: "Save and listen" }).click();
  await expect(sheet).toBeHidden();
}

/** A voice that never finishes, so Stop stays on the screen once something is spoken. Call after prepare(). */
export async function neverEndingVoice(page: Page) {
  await page.addInitScript(() => {
    const synth = window.speechSynthesis as unknown as { speak: (u: SpeechSynthesisUtterance) => void };
    synth.speak = (u) => void (window as unknown as { __spoken: string[] }).__spoken.push(u.text);
  });
}

/**
 * The demo bar keeps its height when Stop appears (a person aiming at a reply must not see it move),
 * its row of controls is one row, and Stop and Emergency can be tapped. Start with Maya open and a never-ending voice.
 */
export async function expectBarSteadyWhenStopAppears(page: Page) {
  await theySaid(page, "What size would you like?");
  await page.getByLabel("Type a reply").blur();
  await expect(page.getByRole("button", { name: "Large, please." })).toBeVisible();
  const header = page.locator("header").first();
  const rowOf = async () => (await header.locator("> div").first().boundingBox())!.height;
  const before = { bar: (await header.boundingBox())!.height, row: await rowOf() };
  expect(before.row, "the controls are more than one row").toBeLessThan(90);
  const reply = page.getByRole("button", { name: "Large, please." });
  await reply.click();
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeVisible();
  const after = { bar: (await header.boundingBox())!.height, row: await rowOf() };
  expect(after, "Stop changed the height of the bar").toEqual(before);
  await expectTappable(stop);
  await expectTappable(page.getByRole("button", { name: "Emergency" }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** In the open Settings panel, unfolds every folded part (Settings is a list of headings; most controls are inside them). */
export async function openMore(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Settings" });
  // The panel loads when first opened: wait for its headings before looking for folded parts.
  await dialog.locator("button[data-settings-section]").first().waitFor();
  const closed = dialog.locator('button[data-settings-section][aria-expanded="false"]');
  while ((await closed.count()) > 0) await closed.first().evaluate((el) => (el as HTMLElement).click());
}
