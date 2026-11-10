import { expect, test } from "@playwright/test";
import { prepare } from "./helpers";

test("the health page is public and shows no secrets", async ({ request }) => {
  // No cookie, no Origin: what an uptime monitor sends.
  const res = await request.get("/api/health");
  expect([200, 503]).toContain(res.status());
  const text = await res.text();
  const body = JSON.parse(text);
  expect(Object.keys(body).sort()).toEqual(["ok", "providers", "version"]);
  for (const p of body.providers) expect(Object.keys(p).sort()).toEqual(["configured", "cooling", "id"]);
  expect(text).not.toMatch(/https?:|key|secret|token/i);
});

test("an error report needs the session, and the app's own errors arrive scrubbed", async ({ page, request }) => {
  const anonymous = await request.post("/api/report", { data: { name: "Error", message: "x" } });
  expect([401, 403]).toContain(anonymous.status());

  await prepare(page);
  await page.goto("/");
  // The reporter listens once the page has hydrated; an error thrown before that is not seen.
  await expect(page.getByLabel("What's your name?")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/report") && r.method() === "POST");
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent("error", { error: new TypeError('Cannot read "I miss my daughter" of 1235850') }));
  });
  const body = JSON.parse((await sent).postData() ?? "{}");
  expect(body).toMatchObject({ name: "TypeError", message: "Cannot read [text] of [n]", route: "/" });
  expect(JSON.stringify(body)).not.toContain("daughter");

  // The server took it.
  const status = await page.evaluate(async () => {
    const res = await fetch("/api/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Error", message: "m", stack: [], route: "/", appVersion: "t" }) });
    return res.status;
  });
  expect(status).toBe(204);
});
