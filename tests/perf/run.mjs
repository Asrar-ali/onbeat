// Speed harness: builds OnBeat for production, starts it on its own port, drives it with Chromium and
// prints one JSON summary on stdout (everything else goes to stderr):
//   - firstReplyLatencyMs: the other person's line added -> the first reply on screen
//   - tapToAudioMs: tapping a reply -> sound starting (Web Audio clip or the device voice)
//   - bytesBeforeFirstInteraction: what a cold first visit downloads before anyone touches the page
//   - offlineReload: whether the page comes back with the network off
//
// Run with `npm run perf`. It is not part of `npm test` or the Playwright suite.
// Environment: PERF_PORT (default 3199), PERF_RUNS (default 3), PERF_SKIP_BUILD=1 to reuse the last build,
// PERF_API_DELAY_MS (default 0) to put a fixed delay on the mocked reply and voice calls.
//
// The AI and voice services are mocked the way the Playwright specs mock them, so no keys are needed and the
// numbers are the app's own: network and model time are not in them. Adapted from the speed harness in
// research_notes (lib.js, m_onbeat.js); the competitor scripts were left behind.
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { median, silentWav } from "./lib.mjs";

const PORT = Number(process.env.PERF_PORT ?? 3199);
const RUNS = Math.max(1, Number(process.env.PERF_RUNS ?? 3));
const DELAY = Number(process.env.PERF_API_DELAY_MS ?? 0);
const ORIGIN = `http://localhost:${PORT}`;
const log = (...args) => console.error("[perf]", ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MODEL_LINES = [
  '{"reply": "Large, please.", "notes": []}',
  '{"reply": "Hi, my usual please.", "notes": []}',
  '{"reply": "What sizes do you have?", "notes": []}',
  '{"reactions": ["mm-hmm", "thanks"]}',
].join("\n");

function build() {
  if (process.env.PERF_SKIP_BUILD) return log("skipping the build (PERF_SKIP_BUILD)");
  log("building for production");
  const built = spawnSync("npm", ["run", "build"], { stdio: ["ignore", process.stderr, process.stderr], shell: true });
  if (built.status !== 0) throw new Error("npm run build failed");
}

function startServer() {
  log(`starting the production server on port ${PORT}`);
  const child = spawn("npm", ["run", "start", "--", "-p", String(PORT)], { stdio: ["ignore", process.stderr, process.stderr], shell: true });
  const stop = () => {
    if (child.exitCode !== null) return;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  };
  return { child, stop };
}

async function waitForServer(child) {
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error("the server exited early; is the port already in use?");
    try {
      const res = await fetch(ORIGIN);
      if (res.ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error("the server did not answer within 60 s");
}

/** Page-side hooks: when clicks happen, when replies appear, when sound starts. Times are performance.now(). */
const INIT = () => {
  const perf = { clickAt: null, firstReplyAt: null, audio: [], addAt: null };
  window.__perf = perf;
  addEventListener(
    "click",
    (e) => {
      const button = e.target instanceof Element ? e.target.closest("button") : null;
      const label = (button?.getAttribute("aria-label") ?? button?.textContent ?? "").trim();
      perf.clickAt = performance.now();
      if (label === "Add") perf.addAt = performance.now();
    },
    true,
  );
  new MutationObserver(() => {
    if (perf.addAt !== null && perf.firstReplyAt === null && document.querySelector("#replies ol li button")) perf.firstReplyAt = performance.now();
  }).observe(document, { subtree: true, childList: true });
  if (window.AudioBufferSourceNode) {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      perf.audio.push({ kind: "clip", at: performance.now(), length: this.buffer ? this.buffer.length : 0 });
      return start.apply(this, args);
    };
  }
  // The device voice, stubbed so a test machine need not have one: it still says when it was asked to speak.
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [],
      cancel() {},
      pause() {},
      resume() {},
      addEventListener() {},
      removeEventListener() {},
      speak(u) {
        perf.audio.push({ kind: "device voice", at: performance.now() });
        setTimeout(() => u.onend?.(new Event("end")), 30);
      },
    },
  });
};

async function mockServices(context) {
  const wav = silentWav();
  // No model downloads: the search falls back to text and the voice to the server and the device voice.
  const blocked = [];
  await context.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => {
    blocked.push(route.request().url());
    return route.abort();
  });
  await context.route("**/api/suggest", async (route) => {
    if (DELAY) await sleep(DELAY);
    await route.fulfill({ status: 200, contentType: "text/plain", headers: { "x-onbeat-provider": "groq" }, body: MODEL_LINES });
  });
  await context.route("**/api/speak**", async (route) => {
    if (route.request().url().includes("warm=1")) return route.fulfill({ status: 204 });
    if (DELAY) await sleep(DELAY);
    return route.fulfill({ status: 200, contentType: "audio/wav", body: wav });
  });
  await context.route("**/api/learn", (route) => route.fulfill({ status: 200, contentType: "application/json", body: '{"proposals":[]}' }));
  return blocked;
}

/** Counts what the browser downloaded (headers and body), by request, until told to stop. */
function countBytes(context) {
  const seen = { requests: 0, bytes: 0, byType: {} };
  let on = true;
  context.on("requestfinished", async (request) => {
    if (!on) return;
    const url = request.url();
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    try {
      const sizes = await request.sizes();
      const bytes = Math.max(0, sizes.responseBodySize) + Math.max(0, sizes.responseHeadersSize);
      seen.requests++;
      seen.bytes += bytes;
      seen.byType[request.resourceType()] = (seen.byType[request.resourceType()] ?? 0) + bytes;
    } catch {}
  });
  return {
    stop: () => {
      on = false;
      return seen;
    },
  };
}

async function setUpTom(page) {
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  // The two abilities steps, which ask nothing of someone who goes straight past them.
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  // The page is busy for a moment as the profile is made: do not wait on what the click leads to.
  await page.getByRole("button", { name: "Finish" }).click({ noWaitAfter: true });
  await page.getByLabel("Type a reply").waitFor();
}

async function oneRun(browser, { first }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  await context.addInitScript(INIT);
  const blocked = await mockServices(context);
  const bytes = first ? countBytes(context) : null;
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const result = {};

  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  await sleep(1500);
  if (bytes) {
    const seen = bytes.stop();
    result.bytes = { transferred: seen.bytes, requests: seen.requests, byType: seen.byType, blockedModelRequests: blocked.length };
  }

  await setUpTom(page);
  await page.getByRole("button", { name: "They said", exact: true }).click();
  await page.getByLabel("What they said").fill("What size would you like?");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForFunction(() => window.__perf.firstReplyAt !== null, null, { timeout: 15_000 });
  result.firstReply = await page.evaluate(() => Math.round(window.__perf.firstReplyAt - window.__perf.addAt));

  // Let the first reply's clip be made ahead, as it is for someone who reads before choosing.
  await sleep(1500);
  await page.locator("#replies ol li button").first().click();
  const audio = await page
    // Not the silent one-sample buffer that unlocks audio on a first gesture, and not anything before the tap.
    .waitForFunction(() => (window.__perf.audio.find((a) => a.at >= window.__perf.clickAt && (a.kind === "device voice" || a.length > 100)) ?? null), null, { timeout: 8_000 })
    .then((h) => h.jsonValue())
    .catch(() => null);
  const clickAt = await page.evaluate(() => window.__perf.clickAt);
  result.tapToAudio = audio ? Math.round(audio.at - clickAt) : null;
  result.audioKind = audio?.kind ?? null;

  if (first) result.offline = await offlineReload(context, page);
  await context.close();
  return result;
}

/** Visit once, let a service worker settle if there is one, switch the network off and reload. */
async function offlineReload(context, page) {
  const hasWorker = await page
    .evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const ready = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 5000))]);
      return ready;
    })
    .catch(() => false);
  await sleep(2000);
  await context.setOffline(true);
  let pass = false;
  let detail = "";
  try {
    await page.reload({ waitUntil: "load", timeout: 15_000 });
    const shown = await page.evaluate(() => ({ main: !!document.querySelector("main"), text: document.body.innerText.slice(0, 120) }));
    pass = shown.main;
    detail = pass ? "the app loaded with the network off" : `loaded something else: ${shown.text.replace(/\s+/g, " ")}`;
  } catch (error) {
    detail = String(error.message).split("\n")[0];
  }
  await context.setOffline(false);
  return { pass, serviceWorker: hasWorker, detail };
}

async function main() {
  build();
  const server = startServer();
  const shutdown = () => server.stop();
  process.on("exit", shutdown);
  process.on("SIGINT", () => process.exit(130));
  let browser;
  try {
    await waitForServer(server.child);
    browser = await chromium.launch();
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      log(`run ${i + 1} of ${RUNS}`);
      try {
        runs.push(await oneRun(browser, { first: i === 0 }));
      } catch (error) {
        // The first run carries the bytes and offline checks: it must work. Later runs only add samples.
        if (i === 0) throw error;
        log(`run ${i + 1} failed and is left out: ${String(error.message).split("\n")[0]}`);
      }
    }
    const first = runs[0];
    const numbers = (key) => runs.map((r) => r[key]).filter((n) => typeof n === "number");
    const summary = {
      port: PORT,
      runs: runs.length,
      mockedApiDelayMs: DELAY,
      firstReplyLatencyMs: { median: median(numbers("firstReply")), samples: numbers("firstReply") },
      tapToAudioMs: { median: median(numbers("tapToAudio")), samples: numbers("tapToAudio"), heardAs: [...new Set(runs.map((r) => r.audioKind))] },
      bytesBeforeFirstInteraction: first.bytes,
      offlineReload: first.offline,
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser?.close();
    shutdown();
  }
}

main().catch((error) => {
  console.error("[perf] failed:", error.message);
  process.exit(1);
});
