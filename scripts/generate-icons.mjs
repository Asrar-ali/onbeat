// Regenerates the PNG icons in public/ from the SVGs. Run: node scripts/generate-icons.mjs (needs Playwright's Chromium).
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
const jobs = [
  ["public/icon.svg", "public/icon-192.png", 192, true],
  ["public/icon.svg", "public/icon-512.png", 512, true],
  ["public/icon-maskable.svg", "public/icon-maskable-512.png", 512, false],
  ["public/icon-maskable.svg", "public/apple-touch-icon.png", 180, false],
];
const b = await chromium.launch();
for (const [src, out, size, transparent] of jobs) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  const svg = readFileSync(src, "utf8");
  await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  writeFileSync(out, await p.screenshot({ omitBackground: transparent }));
  await p.close();
}
await b.close();
