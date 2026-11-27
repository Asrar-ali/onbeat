import { expect, test } from "@playwright/test";
import { uniqueAddress } from "./helpers";

// Runs against the third web server in playwright.config.ts: a production build with ACCESS_CODES set.
const PORT = Number(process.env.E2E_PORT ?? 3100) + 200;
test.use({ baseURL: `http://localhost:${PORT}` });

test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": uniqueAddress() });
});

test("with ACCESS_CODES set, the page asks for a code and a wrong code shows the error", async ({ page }) => {
  await page.goto("/");
  const card = page.getByRole("dialog", { name: "Enter your access code" });
  await expect(card).toBeVisible();
  await page.getByRole("textbox", { name: "Access code" }).fill("not-a-real-code-1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(card.getByRole("alert")).toContainText("That code did not work");
  await expect(card).toBeVisible();
});

test("a personal code (any case, with spaces) opens the app and stays open after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("  Blue-River-4821 ");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("dialog", { name: "Enter your access code" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Enter your access code" })).toHaveCount(0);
  await expect(page.locator("#main")).toBeVisible();
  // The session carries the person's label: the API accepts it.
  const status = await page.evaluate(async () => (await fetch("/api/voices")).status);
  expect(status).not.toBe(401);
});

test("the second person's code works too", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("green-hill-0377");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("dialog", { name: "Enter your access code" })).toHaveCount(0);
});

test("Emergency works on the code screen", async ({ page }) => {
  await page.goto("/");
  const card = page.getByRole("dialog", { name: "Enter your access code" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { name: "Emergency" })).toBeVisible();
  await expect(card.getByRole("link", { name: /call/i })).toBeVisible();
});

test("the privacy page says a personal code is counted, and never what you say", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByText("If you were given your own access code, OnBeat counts how often your code is used, for limits. It never records what you say.")).toBeVisible();
});
