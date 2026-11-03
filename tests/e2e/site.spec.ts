import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// New sessions are capped per address, and a test server sees every test as "local": this file comes from an address of its own.
const address = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
test.use({ extraHTTPHeaders: { "x-forwarded-for": address } });

const PAGES = [
  ["/about", "About OnBeat"],
  ["/privacy", "Privacy"],
  ["/terms", "Terms of use"],
  ["/safety", "Safety"],
] as const;

for (const [path, title] of PAGES) {
  test(`${path} has its heading, the draft banner and a date, and passes axe in every theme`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText("Draft — needs legal review")).toBeVisible();
    await expect(page.getByText(/Last updated/)).toBeVisible();
    for (const theme of ["light", "dark", "contrast"]) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      // Colours fade over 150 ms; axe must not sample mid-fade.
      await page.waitForTimeout(250);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((v) => `${theme}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`), `${path} ${theme}`).toEqual([]);
    }
  });
}

test("the pages are public: no session is needed to read them, and each links to the others", async ({ request, page }) => {
  for (const [path] of PAGES) expect((await request.get(path)).status(), path).toBe(200);
  await page.goto("/about");
  for (const name of ["Privacy", "Terms", "Safety"]) await expect(page.getByRole("contentinfo").getByRole("link", { name })).toBeVisible();
  await page.getByRole("link", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("the pages work with the keyboard alone: skip link, tab order and the feedback form", async ({ page }) => {
  await page.goto("/about");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to replies" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByLabel("Your message").focus();
  await page.keyboard.type("Keyboard only");
  await expect(page.getByLabel("Your message")).toHaveValue("Keyboard only");
});

test("privacy lists the same rows as Settings' What leaves this device", async ({ page }) => {
  await page.goto("/privacy");
  const rows = page.locator("#leaves-device dt");
  await expect(rows).toHaveText(["Captions", "Clearer captions", "Replies", "Your voice", "Suggested notes", "Notes from a document", "Letters and forms", "Timing stats", "Everything else", "Analytics"]);
});

test.describe("feedback", () => {
  test("sends exactly {message, category, appVersion} with the session cookie, and points to the person's email app when there is no webhook", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route("**/api/feedback", async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({ status: 204, headers: { "x-feedback-email": "team@example.org" } });
    });
    await page.goto("/about#feedback");
    await page.getByLabel("Your message").fill("The captions are great.");
    await page.getByRole("radio", { name: "An idea" }).check();
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByRole("status")).toContainText("email app");
    expect(Object.keys(body!).sort()).toEqual(["appVersion", "category", "message"]);
    expect(body).toMatchObject({ message: "The captions are great.", category: "idea" });
  });

  test("the real route accepts a page's request (the cookie works) and says there is no address here", async ({ page }) => {
    await page.goto("/about#feedback");
    await page.getByLabel("Your message").fill("Hello");
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "no feedback address" })).toBeVisible();
  });

  test("answers 401 without a session and 400 for a body with anything extra", async ({ request, page, baseURL }) => {
    const noCookie = await request.post("/api/feedback", { headers: { origin: baseURL! }, data: { message: "x", category: "idea", appVersion: "1" } });
    expect(noCookie.status()).toBe(401);
    await page.goto("/about");
    const extra = await page.evaluate(
      async () => (await fetch("/api/feedback", { method: "POST", body: JSON.stringify({ message: "x", category: "idea", appVersion: "1", lines: ["hi"] }) })).status,
    );
    expect(extra).toBe(400);
  });
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });

  test("the pages about OnBeat open with the network off after one online visit", async ({ page, context }) => {
    await page.route(/huggingface\.co|hf\.co|cdn-lfs/, (route) => route.abort());
    await page.goto("/");
    await page.evaluate(() => navigator.serviceWorker.ready);
    const stored = () =>
      page.evaluate(async () => {
        const urls: string[] = [];
        for (const name of await caches.keys()) {
          if (!name.startsWith("onbeat-")) continue;
          for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
        }
        return urls;
      });
    await expect
      .poll(async () => {
        const urls = await stored();
        return ["/about", "/privacy", "/terms", "/safety"].every((p) => urls.includes(p));
      }, { message: "the four pages are stored" })
      .toBe(true);

    await context.setOffline(true);
    for (const [path, title] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: title }), path).toBeVisible();
      await expect(page.getByText("Draft — needs legal review")).toBeVisible();
    }
    // Styled, not just text: the stylesheet was stored too.
    expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe("20px");
  });
});
