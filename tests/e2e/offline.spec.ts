import { expect, test, type Page } from "@playwright/test";

// New sessions are capped at 30 per address per hour, and a test server sees every test as "local".
// Each run of this file therefore comes from an address of its own, as separate visitors would.
const address = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
// The one spec that runs with the service worker (playwright.config.ts blocks it for the rest).
test.use({ serviceWorkers: "allow", extraHTTPHeaders: { "x-forwarded-for": address } });

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

/**
 * No model downloads, and the browser's own speech engine replaced by one that records what it is
 * asked to say. The API routes are NOT mocked: offline they fail for real, as they would for a user.
 */
async function stubDevice(page: Page) {
  await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => route.abort());
  await page.addInitScript(() => {
    const lines: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = lines;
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
        lines.push(u.text);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 30);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  });
}

async function setUpProfile(page: Page, name: string) {
  await page.getByLabel("What's your name?").fill(name);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
}

/** What the worker has stored: the address of every file in OnBeat's caches. */
const storedUrls = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith("onbeat-")) continue;
      for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });

test("reloads offline after one online visit and speaks a typed line with the device voice", async ({ page, context }) => {
  await stubDevice(page);
  await page.goto("/");
  await setUpProfile(page, "Priya");
  await expect(page.getByLabel("Type a reply")).toBeVisible();

  // The worker has taken over and stored the page and the files it needs.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(async () => (await storedUrls(page)).includes("/"), { message: "the page is stored" }).toBe(true);
  await expect.poll(async () => (await storedUrls(page)).filter((u) => u.startsWith("/_next/static/")).length, { message: "its files are stored" }).toBeGreaterThan(3);
  // Asking for suggestions went to the network; none of that was kept.
  expect((await storedUrls(page)).filter((u) => u.startsWith("/api/"))).toEqual([]);

  await context.setOffline(true);
  await page.reload();

  // The app is back, with the profile from this device.
  await expect(page.getByRole("button", { name: "Priya", exact: true })).toBeVisible();
  const composer = page.getByLabel("Type a reply");
  await expect(composer).toBeVisible();
  // The cached page kept the headers that make the speech models fast.
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);

  // A typed line is spoken with the device voice.
  await composer.fill("See you on Thursday");
  await page.keyboard.press("Enter");
  await expect.poll(() => spoken(page)).toContain("See you on Thursday");
  expect((await storedUrls(page)).filter((u) => u.startsWith("/api/"))).toEqual([]);
});

test("Ask OnBeat opens offline: its lazily loaded files are stored a while after the first visit", async ({ page, context }) => {
  await stubDevice(page);
  await page.goto("/");
  await setUpProfile(page, "Priya");
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);

  // Not at install: some seconds after the page is up, a file of the Ask screen is stored (it holds its field's label).
  const askStored = () =>
    page.evaluate(async () => {
      for (const name of await caches.keys()) {
        if (!name.startsWith("onbeat-static")) continue;
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          if (!request.url.endsWith(".js")) continue;
          if ((await (await cache.match(request))!.text()).includes("What do you need?")) return true;
        }
      }
      return false;
    });
  await expect.poll(askStored, { timeout: 40_000, message: "the Ask screen's files are stored" }).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByLabel("Type a reply")).toBeVisible();
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  await expect(page.getByRole("heading", { name: "Ask OnBeat" })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByText("Opening Ask OnBeat")).toHaveCount(0);
});

test("the page gets a session cookie that opens the API to the app and to nobody else", async ({ page, request, baseURL }) => {
  await stubDevice(page);
  await page.goto("/");
  const cookie = (await page.context().cookies()).find((c) => c.name === "onbeat_s");
  expect(cookie, "a session cookie").toBeDefined();
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
  expect(cookie!.expires - Date.now() / 1000).toBeGreaterThan(6.9 * 86_400);
  // JavaScript on the page can't read it.
  expect(await page.evaluate(() => document.cookie)).not.toContain("onbeat_s");

  // From the page: past the guard, so the route answers (no keys here, so 503, or 400 for an empty body).
  const fromPage = await page.evaluate(async () => (await fetch("/api/suggest", { method: "POST", body: "{}" })).status);
  expect([400, 503]).toContain(fromPage);

  // From anywhere else: no cookie, a foreign site, or a script that says nothing about where it comes from.
  const noCookie = await request.post("/api/suggest", { headers: { origin: baseURL! }, data: "{}" });
  expect(noCookie.status()).toBe(401);
  expect(await noCookie.json()).toEqual({ error: "session" });
  expect((await request.post("/api/suggest", { headers: { origin: "https://evil.example" }, data: "{}" })).status()).toBe(403);
  expect((await request.post("/api/suggest", { data: "{}" })).status()).toBe(403);
});

test("installs as an app: a manifest, and a worker the browser always re-checks", async ({ page, request }) => {
  await stubDevice(page);
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.webmanifest/);
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "OnBeat", display: "standalone" });
  expect(manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ sizes: "any", type: "image/svg+xml" })]));

  const worker = await request.get("/sw.js");
  expect(worker.status()).toBe(200);
  expect(worker.headers()["cache-control"]).toBe("no-cache");
  expect(worker.headers()["content-type"]).toContain("javascript");
  expect(worker.headers()["cross-origin-embedder-policy"]).toBe("credentialless");
});

test("a cleared cookie is replaced when the worker serves the reload, and the API works again", async ({ page, context }) => {
  await stubDevice(page);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // A reload now goes through the worker's fetch(event.request).
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const first = (await context.cookies()).find((c) => c.name === "onbeat_s")!;
  await context.clearCookies();
  expect((await context.cookies()).find((c) => c.name === "onbeat_s")).toBeUndefined();

  await page.reload();
  const second = (await context.cookies()).find((c) => c.name === "onbeat_s");
  expect(second, "a fresh session cookie").toBeDefined();
  expect(second!.value).not.toBe(first.value);
  expect(second!.expires - Date.now() / 1000).toBeGreaterThan(6.9 * 86_400);
  // And the API answers the page again (no keys here: 400 or 503, not 401).
  const status = await page.evaluate(async () => (await fetch("/api/suggest", { method: "POST", body: "{}" })).status);
  expect([400, 503]).toContain(status);
});

test("another way of writing an API path doesn't get round the guard", async ({ request, baseURL }) => {
  // No cookie: the guard must answer for each, not the route (which would say 400 or 503).
  for (const path of ["/api/%73uggest", "/%61pi/suggest", "/%61pi/%73uggest", "//api/suggest", "/api//suggest", "/api/suggest/", "/api/suggest/%2e%2e/speak", "/api/unknown-route"]) {
    const res = await request.post(baseURL + path, { headers: { origin: baseURL! }, data: "{}", maxRedirects: 0 });
    expect([401, 404, 307, 308], path).toContain(res.status());
  }
});
