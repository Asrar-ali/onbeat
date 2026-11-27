import { expect, test, type Page } from "@playwright/test";
import { openMore, prepare, startWithMaya, theySaid } from "./helpers";

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test.describe("situation packs", () => {
  test("picking Pharmacy sends the pack with the next request, and offers its phrases", async ({ page }) => {
    await prepare(page);
    await startWithMaya(page);

    await page.getByLabel("Situation").selectOption("pharmacy");
    const asked = page.waitForRequest((r) => r.url().endsWith("/api/suggest") && r.postDataJSON()?.pack === "pharmacy");
    await theySaid(page, "Which medication is it for?");
    await asked;

    const phrases = page.getByRole("group", { name: "Phrases for Pharmacy" });
    await phrases.getByRole("button", { name: "Is it ready?" }).click();
    await expect.poll(() => spoken(page)).toContain("Is it ready?");

    // Clearing it goes back to no pack.
    await page.getByLabel("Situation").selectOption("");
    await expect(phrases).toHaveCount(0);
    const plain = page.waitForRequest((r) => r.url().endsWith("/api/suggest") && r.postDataJSON()?.pack === undefined);
    await theySaid(page, "Anything else today?");
    await plain;
  });
});

test.describe("emergency card", () => {
  // The one place besides offline.spec.ts that runs with the service worker (playwright.config.ts blocks it for the rest).
  // Each run comes from an address of its own, as separate visitors would (new sessions are capped per address).
  const address = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
  test.use({ serviceWorkers: "allow", locale: "en-GB", extraHTTPHeaders: { "x-forwarded-for": address } });

  /** No model downloads, and the browser's own speech engine replaced by one that records what it is asked to say. */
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

  const storedUrls = (page: Page) =>
    page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        if (!name.startsWith("onbeat-")) continue;
        for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
      }
      return urls;
    });

  test("speaks the stored message in the device voice and offers the call links, with the network off", async ({ page, context }) => {
    await stubDevice(page);
    await page.goto("/");
    await page.getByLabel("What's your name?").fill("Priya");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("About you", { exact: true }).fill("I type to talk. I can hear fine.");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Skip" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(page.getByLabel("Type a reply")).toBeVisible();

    // The message and a contact are written while online, in Settings.
    await page.getByRole("button", { name: "Settings" }).click();
    await openMore(page);
    await page.getByRole("textbox", { name: "Emergency message" }).fill("I had a stroke. Please call Omar.");
    await page.getByRole("button", { name: "Add a contact" }).click();
    await page.getByRole("textbox", { name: "Contact 1 name" }).fill("Omar");
    await page.getByRole("textbox", { name: "Contact 1 phone" }).fill("555 0100");
    await page.getByRole("button", { name: "Save emergency card" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    await page.getByRole("button", { name: "Close settings" }).click();

    // The worker has the page and its files.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(async () => (await storedUrls(page)).includes("/"), { message: "the page is stored" }).toBe(true);
    await expect.poll(async () => (await storedUrls(page)).filter((u) => u.startsWith("/_next/static/")).length).toBeGreaterThan(3);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByLabel("Type a reply")).toBeVisible();

    // One press: the device voice says the message, and the card shows it with the call links.
    await page.getByRole("button", { name: "Emergency" }).click();
    await expect.poll(() => spoken(page)).toContain("I had a stroke. Please call Omar.");
    const card = page.getByRole("dialog", { name: "Emergency" });
    await expect(card.getByText("I had a stroke. Please call Omar.")).toBeVisible();
    // The locale is en-GB, so the number is 999, and each contact has a link of its own.
    await expect(card.getByRole("link", { name: "Call 999" })).toHaveAttribute("href", "tel:999");
    await expect(card.getByRole("link", { name: "Call Omar" })).toHaveAttribute("href", "tel:5550100");
  });
});
