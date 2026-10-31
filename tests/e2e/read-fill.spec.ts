import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { expect, test } from "@playwright/test";
import { prepare, startWithMaya } from "./helpers";

/**
 * Read a letter and fill a form, end to end, with the scripted agent model (AGENT_MOCK only works
 * outside a production build, so this file starts its own development server on E2E_PORT + 200).
 * The demo profile Maya has a note that says "I'm Maya", and no note about a birth date.
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 200;
const base = `http://localhost:${port}`;
let server: ChildProcess | null = null;

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);
test.use({ baseURL: base });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  server = spawn(`npx next dev -p ${port}`, {
    shell: true,
    stdio: "ignore",
    env: { ...process.env, NODE_ENV: "development", AGENT_MOCK: "1", LOCAL_LLM_VISION_MODEL: "", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "", AI_GATEWAY_API_KEY: "", SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789" },
  });
  const until = Date.now() + 240_000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/document`, { method: "POST" });
      if (res.status > 0) break;
    } catch {}
    if (Date.now() > until) throw new Error("The development server did not start");
    await new Promise((r) => setTimeout(r, 1000));
  }
});

test.afterAll(() => {
  if (!server?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  else server.kill("SIGTERM");
});

const FORM = "Clinic intake form\nPlease return this form by May 3.\nFull name: ____\nDate of birth: ____\nHealth card number: ____\n";

test.beforeEach(async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await page.getByRole("button", { name: "Read a letter or form" }).click();
  await expect(page.getByRole("heading", { name: "Read a letter or form" })).toBeVisible();
});

test("reads a form aloud, then fills it field by field and gives a printable copy", async ({ page }) => {
  await page.getByLabel(/Choose a letter or form/).setInputFiles({ name: "intake.txt", mimeType: "text/plain", buffer: Buffer.from(FORM) });

  // The summary is shown and spoken in the current voice.
  await expect(page.getByRole("heading", { name: "What it says" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("region", { name: "Read a letter or form" }).getByText("Clinic intake form")).toBeVisible();
  await expect(page.getByText("Please return this form by May 3.").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.join(" "))).toContain("Clinic intake form");

  // Reading a letter aloud is not a line the person said: it stays out of the conversation.
  await expect(page.getByLabel("Conversation lines").getByText("Clinic intake form")).toHaveCount(0);

  await page.getByRole("button", { name: "Fill in the form with me" }).click();

  // Field 1: from the note "I'm Maya". Nothing is filled in until it is approved.
  await expect(page.getByRole("heading", { name: "Full name" })).toBeVisible();
  await expect(page.getByText("Maya", { exact: true })).toBeVisible();
  await expect(page.getByText(/From your note/)).toBeVisible();
  await page.getByRole("button", { name: "Use this answer" }).click();

  // Field 2: no note has a birth date, so it is a question.
  await expect(page.getByRole("heading", { name: "Date of birth" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this answer" })).toHaveCount(0);
  await page.getByRole("textbox", { name: /Date of birth/ }).fill("March 2, 1960");
  await page.getByRole("button", { name: "Use my answer" }).click();

  // Field 3: left blank.
  await expect(page.getByRole("heading", { name: "Health card number" })).toBeVisible();
  await page.getByRole("button", { name: "Leave blank" }).click();

  const copy = page.getByRole("region", { name: "Your filled copy" });
  await expect(copy).toContainText("Maya");
  await expect(copy).toContainText("March 2, 1960");
  await expect(copy).toContainText("(left blank)");
  await expect(page.getByText(/Nothing has been sent anywhere/)).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/printing-filled/);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
});

test("tells the person a file over 10 MB is too big, in plain words", async ({ page }) => {
  await page.getByLabel(/Choose a letter or form/).setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(11 * 1024 * 1024) });
  await expect(page.getByRole("alert").filter({ hasText: "over 10 MB" })).toHaveText("That file is over 10 MB. Try a smaller one, or a photo of just one page.");
});

test("says photos need a vision model when none is set up", async ({ page }) => {
  // The server is started with no vision model, so a photo gets the plain-words answer.
  const res = await page.request.post(`${base}/api/document`, {
    multipart: { file: { name: "photo.png", mimeType: "image/png", buffer: Buffer.from([137, 80, 78, 71]) } },
    headers: { origin: base },
  });
  expect(res.status()).toBe(422);
  expect(await res.json()).toEqual({ error: "no_vision", message: "I can read typed documents. Photos need a vision model." });
  const big = await page.request.post(`${base}/api/document`, {
    multipart: { file: { name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(11 * 1024 * 1024) } },
    headers: { origin: base },
  });
  expect(big.status()).toBe(413);
});
