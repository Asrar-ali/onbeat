// Screenshots of the fixed first-run screens: node setup-shots.mjs (ONBEAT_URL=http://localhost:3330).
import { start } from "../../walkthroughs/kit.mjs";

const combos = [
  ["phone", "light"],
  ["phone", "dark"],
  ["small-phone", "light"],
  ["small-phone", "dark"],
];
const out = [];
for (const [size, scheme] of combos) {
  const k = await start({ size, colorScheme: scheme, name: `fixed-setup-${size}-${scheme}` });
  const { page } = k;
  const tag = `${size}-${scheme}`;
  try {
    await page.getByLabel("What's your name?").waitFor();
    await k.shot("01-welcome");
    // Measure link and button sizes on step 1.
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll("section a, section button")].map((e) => {
        const r = e.getBoundingClientRect();
        return `${(e.textContent || "").trim().slice(0, 28)}: ${Math.round(r.width)}x${Math.round(r.height)}`;
      }),
    );
    out.push(`${tag} step1: ${sizes.join(" | ")}`);
    await page.getByLabel("What's your name?").fill("Dr Patel Test Name That Is Very Long Indeed Yes");
    await k.shot("02-name-limit");
    await page.getByLabel("What's your name?").fill("Maya");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await k.shot("03-about");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await k.shot("04-abilities1");
    await page.getByRole("radio", { name: "A switch" }).check();
    await k.shot("05-abilities1-switch");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await k.shot("06-abilities2");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Add a person" }).click();
    await page.locator("#person-name").fill("Dr Patel");
    await k.shot("07-people-typed");
    await page.getByRole("button", { name: "Finish" }).click();
    await k.shot("08-unadded");
    const radios = await page.evaluate(() => 0);
    out.push(`${tag} ok ${radios}`);
  } catch (e) {
    out.push(`${tag} FAILED ${e.message}`);
  }
  await k.finish();
}

// Pages, 404, gate and sheet (phone only, both schemes).
for (const scheme of ["light", "dark"]) {
  const k = await start({ size: "phone", colorScheme: scheme, name: `fixed-pages-${scheme}` });
  const { page } = k;
  for (const path of ["/about", "/privacy", "/terms", "/safety", "/nope-404"]) {
    await page.goto(path, { waitUntil: "load" });
    await k.shot(path.replace(/\//g, "-") || "root");
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll("main a, footer a")]
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { t: (e.textContent || "").trim().slice(0, 24), w: Math.round(r.width), h: Math.round(r.height), inline: getComputedStyle(e).display };
        })
        .filter((x) => x.h < 44),
    );
    out.push(`${scheme} ${path} under44: ${JSON.stringify(sizes)} overflow=${await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)}`);
  }
  await k.finish();
}
console.log(out.join("\n"));
