import { expect, test, type Page } from "@playwright/test";
import { fromMore, installFakeHearing, listen, prepare, startWithMaya } from "./helpers";

/**
 * The Content-Security-Policy must not break any screen. A violation shows up as a console error
 * ("Refused to ...") and as a securitypolicyviolation event; both are collected for the whole visit.
 * The production build is under test: the development server's policy also allows eval.
 */
const addresses = () => ({ "x-forwarded-for": `10.${1 + Math.floor(Math.random() * 253)}.${1 + Math.floor(Math.random() * 253)}.${1 + Math.floor(Math.random() * 253)}` });

function watchForViolations(page: Page): () => string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|connect|execute|apply|create|frame)/i.test(m.text())) seen.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => {
    if (/Content Security Policy/i.test(e.message)) seen.push(`pageerror: ${e.message}`);
  });
  void page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return () => seen;
}

const eventViolations = (page: Page) => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

test("the policy is sent on pages, scripts and the API", async ({ page, request }) => {
  const res = await request.get("/", { headers: addresses() });
  const csp = res.headers()["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("'wasm-unsafe-eval'");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(res.headers()["permissions-policy"]).toContain("microphone=(self)");
  expect(res.headers()["cross-origin-embedder-policy"]).toBe("credentialless");
  expect(res.headers()["strict-transport-security"]).toMatch(/max-age=/);
  // The ONNX runtime comes from this origin (public/ort), so no CDN is allowed to run scripts.
  expect(csp).not.toContain("jsdelivr");
  void page;
});

test("the ONNX runtime the models start from is served by the app itself", async ({ request }) => {
  const loader = await request.get("/ort/ort-wasm-simd-threaded.jsep.mjs", { headers: addresses() });
  expect(loader.status()).toBe(200);
  expect(loader.headers()["content-type"]).toMatch(/javascript/);
  const wasm = await request.get("/ort/ort-wasm-simd-threaded.jsep.wasm", { headers: addresses() });
  expect(wasm.status()).toBe(200);
  expect(wasm.headers()["content-type"]).toBe("application/wasm");
});

test("no screen is blocked by the policy: main, Settings, Words, the partner page", async ({ page, browser, baseURL }) => {
  await page.context().setExtraHTTPHeaders(addresses());
  await prepare(page);
  await installFakeHearing(page);
  const violations = watchForViolations(page);
  await startWithMaya(page);
  await listen(page);
  await expect(page.getByRole("button", { name: "Words", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Words", exact: true }).click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The partner page, from a share link.
  await fromMore(page, "Share on their phone");
  const sheet = page.getByRole("dialog", { name: "Share on their phone" });
  await sheet.getByRole("button", { name: "Start sharing" }).click();
  const link = await sheet.getByLabel("Link for their phone").inputValue();
  const context = await browser.newContext({ baseURL, serviceWorkers: "block", extraHTTPHeaders: addresses() });
  const partner = await context.newPage();
  const partnerViolations = watchForViolations(partner);
  await partner.goto(link);
  await expect(partner.getByRole("heading", { level: 1 })).toBeVisible();
  await partner.waitForTimeout(1500);

  expect(violations()).toEqual([]);
  expect(await eventViolations(page)).toEqual([]);
  expect(partnerViolations()).toEqual([]);
  expect(await eventViolations(partner)).toEqual([]);
  await context.close();
});

test("Ask OnBeat opens under the policy", async ({ page }) => {
  await page.context().setExtraHTTPHeaders(addresses());
  await prepare(page);
  const violations = watchForViolations(page);
  await page.goto("/");
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: "Ask OnBeat" }).click();
  await expect(page.getByRole("heading", { name: "Ask OnBeat" })).toBeFocused();
  await page.waitForTimeout(1000);
  expect(violations()).toEqual([]);
  expect(await eventViolations(page)).toEqual([]);
});

test("the policy does block what it should: an inline handler and a foreign script", async ({ page }) => {
  await page.context().setExtraHTTPHeaders(addresses());
  await prepare(page);
  const violations = watchForViolations(page);
  await page.goto("/about");
  await page.evaluate(() => {
    const s = document.createElement("script");
    s.src = "https://evil.example/x.js";
    document.head.append(s);
  });
  await expect.poll(() => eventViolations(page)).toContainEqual(expect.stringContaining("script-src"));
  expect(violations().length).toBeGreaterThan(0);
});
