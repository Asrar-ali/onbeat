import { expect, test } from "@playwright/test";
import { fromMore, prepare, startWithMaya } from "./helpers";

/**
 * Read a letter and fill a form, end to end, with the scripted agent model (AGENT_MOCK only works
 * outside a production build, the shared mock development server from playwright.config.ts on E2E_PORT + 100 serves it).
 * The demo profile Maya has a note that says "I'm Maya", and no note about a birth date.
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 100;
const base = `http://localhost:${port}`;

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);
test.use({ baseURL: base });

const FORM = "Clinic intake form\nPlease return this form by May 3.\nFull name: ____\nDate of birth: ____\nHealth card number: ____\n";

test.beforeEach(async ({ page }) => {
  await prepare(page);
  await startWithMaya(page);
  await fromMore(page, "Read a letter or form");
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

test("tells the person a file over 4 MB is too big, in plain words", async ({ page }) => {
  await page.getByLabel(/Choose a letter or form/).setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await expect(page.getByRole("alert").filter({ hasText: "too big" })).toHaveText("That file is too big. Try a photo or a smaller file, up to 4 MB.");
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
    multipart: { file: { name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) } },
    headers: { origin: base },
  });
  expect(big.status()).toBe(413);
});
