import { expect, test, type Page } from "@playwright/test";
import { openMore, prepare } from "./helpers";

/** 0.1 s of silence as 24 kHz 16-bit mono WAV. */
function silence(): Buffer {
  const n = 2400;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}

async function mockVoices(page: Page, listed: boolean) {
  const bodies: { text: string; voice: string; fallback?: string }[] = [];
  await page.route("**/api/speak**", async (route) => {
    if (route.request().url().includes("warm=1"))
      return route.fulfill({ status: 204 });
    bodies.push(route.request().postDataJSON());
    return route.fulfill({
      status: 200,
      contentType: "audio/wav",
      body: silence(),
    });
  });
  await page.route("**/api/voices", (route) =>
    listed
      ? route.fulfill({
          json: {
            voices: [
              { id: "abcdefgh1234", name: "My own voice", category: "cloned" },
              { id: "zyxwvuts9876", name: "Rachel", category: "premade" },
            ],
          },
        })
      : route.fulfill({ status: 503, json: { error: "unconfigured" } }),
  );
  return bodies;
}

async function finishSetup(page: Page) {
  await page.getByLabel("What's your name?").fill("Tom");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
}

test("a person picks their cloned ElevenLabs voice in Settings and their lines use it", async ({
  page,
}) => {
  await prepare(page);
  const bodies = await mockVoices(page, true);
  await page.goto("/");
  await finishSetup(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  const group = page.getByRole("radiogroup", { name: "Other voices" });
  await expect(group).toBeVisible();
  await expect(
    group.getByRole("radio", { name: "OnBeat voice" }),
  ).toBeChecked();
  await group.getByRole("radio", { name: /My own voice/ }).check();
  await expect(page.getByText("My own voice (ElevenLabs)")).toBeVisible();
  await expect(
    page.getByText(/sent through OnBeat to ElevenLabs/).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Type a reply").fill("Hello there");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => bodies.map((b) => b.voice))
    .toContain("eleven:abcdefgh1234");
  expect(bodies.find((b) => b.voice.startsWith("eleven:"))?.fallback).toMatch(
    /^[fm]_/,
  );
});

test("without an ElevenLabs key the picker is not there", async ({ page }) => {
  await prepare(page);
  await mockVoices(page, false);
  await page.goto("/");
  await finishSetup(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openMore(page);
  await expect(
    page.getByRole("button", { name: "Change voice" }),
  ).toBeVisible();
  await expect(
    page.getByRole("radiogroup", { name: "Other voices" }),
  ).toHaveCount(0);
});
