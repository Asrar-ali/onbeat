// Copies the ONNX runtime's loader and wasm out of node_modules into public/ort, so the in-browser
// models start from OnBeat's own origin (no CDN: works offline, and CSP needs no extra host).
// Runs before dev and build (see package.json); public/ort is git-ignored.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@huggingface", "transformers", "dist");
const to = join(root, "public", "ort");
// The "jsep" build is the one transformers.js loads (WebAssembly with the WebGPU hooks); wasm device uses it too.
const FILES = ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"];

mkdirSync(to, { recursive: true });
for (const f of FILES) {
  const src = join(from, f);
  if (!existsSync(src)) throw new Error(`copy-ort: ${src} not found; did transformers.js change its file names?`);
  const dest = join(to, f);
  if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) copyFileSync(src, dest);
}
