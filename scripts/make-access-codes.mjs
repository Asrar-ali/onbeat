#!/usr/bin/env node
// Makes per-person access codes for a pilot.
//   node scripts/make-access-codes.mjs 40 [prefix]
// Prints a CSV (label,code) to hand out, then the single ACCESS_CODES= value to paste into Vercel.
// Labels are p01..pNN (or <prefix>01..). Codes look like  river-maple-4821  : two short common words and
// four digits, lowercase, easy to type and to say aloud. Entropy: log2(words^2 * 10000), about 29 bits with
// this list; guessing is also capped at 10 tries per address per 10 minutes.
import { randomInt } from "node:crypto";
import { pathToFileURL } from "node:url";

// Short, common, concrete words. No homophones (sea/see), look-alike spellings, or words that could offend.
export const WORDS = [
  "apple", "arrow", "aspen", "bacon", "badge", "baker", "banjo", "basil", "beach", "berry",
  "birch", "bison", "blaze", "boat", "bread", "brook", "brush", "cabin", "cable", "camel",
  "candy", "canoe", "cedar", "chair", "chalk", "cheese", "cherry", "cider", "clock", "cloud",
  "clover", "coast", "cocoa", "comet", "coral", "cotton", "crane", "creek", "daisy", "dance",
  "delta", "denim", "dolphin", "dream", "drum", "eagle", "ember", "fable", "falcon", "farm",
  "fern", "field", "finch", "flame", "flint", "flute", "forest", "fossil", "frost", "garden",
  "ginger", "glade", "globe", "grape", "grass", "green", "grove", "guitar", "harbor", "hazel",
  "heron", "hill", "honey", "horse", "house", "iris", "island", "jelly", "jungle", "kayak",
  "kettle", "kite", "lake", "lamp", "lemon", "light", "lilac", "lily", "linen", "lotus",
  "lunar", "maple", "marble", "meadow", "melon", "mint", "mist", "moon", "moss", "mango",
  "nest", "noble", "north", "oasis", "ocean", "olive", "onion", "orange", "orchid", "otter",
  "paper", "peach", "pearl", "pebble", "pepper", "piano", "pilot", "pine", "planet", "plum",
  "pond", "poppy", "puzzle", "quail", "quilt", "rabbit", "radio", "rain", "ranch", "raven",
  "ribbon", "river", "robin", "rocket", "rose", "saddle", "sage", "sailor", "salad", "sand",
  "seed", "shell", "silver", "sketch", "snow", "spark", "spice", "spoon", "spring", "star",
  "stone", "storm", "sugar", "summer", "swan", "table", "tango", "tiger", "toast", "tulip",
  "tunnel", "turtle", "valley", "velvet", "violet", "walnut", "water", "wheat", "willow", "winter",
  "wolf", "wood", "yellow", "zebra", "amber", "anchor", "atlas", "bamboo", "barley", "beacon",
  "bridge", "bubble", "butter", "canyon", "carpet", "castle", "circle", "copper", "cricket", "desert",
  "garnet", "glider", "hammer", "ivory", "jacket", "lantern", "magnet", "mirror", "napkin", "orbit",
  "pillow", "pocket", "prism", "pumpkin", "rainbow", "saffron", "sunset", "thunder", "timber", "window",
];

const LABEL = /^[a-z0-9_-]{1,24}$/;

/** One code: word-word-NNNN, from crypto randomness, words always different. */
export function makeCode(rand = randomInt) {
  const a = rand(WORDS.length);
  let b = rand(WORDS.length - 1);
  if (b >= a) b += 1;
  return `${WORDS[a]}-${WORDS[b]}-${String(rand(10000)).padStart(4, "0")}`;
}

/** `count` unique { label, code } pairs, labels prefix + zero-padded number (p01..p40). */
export function makeCodes(count, prefix = "p", rand = randomInt) {
  if (!Number.isInteger(count) || count < 1 || count > 5000) throw new Error("count must be a whole number from 1 to 5000");
  const width = Math.max(2, String(count).length);
  const seen = new Set();
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const label = `${prefix}${String(i).padStart(width, "0")}`;
    if (!LABEL.test(label)) throw new Error(`label "${label}" must be 1 to 24 of a-z 0-9 _ -`);
    let code = makeCode(rand);
    while (seen.has(code)) code = makeCode(rand);
    seen.add(code);
    rows.push({ label, code });
  }
  return rows;
}

export const csv = (rows) => ["label,code", ...rows.map((r) => `${r.label},${r.code}`)].join("\n");
export const envValue = (rows) => `ACCESS_CODES=${rows.map((r) => `${r.label}:${r.code}`).join(",")}`;

function main() {
  const [countArg, prefix = "p"] = process.argv.slice(2);
  let rows;
  try {
    rows = makeCodes(Number(countArg), prefix);
  } catch (err) {
    console.error(`${err.message}\nUsage: node scripts/make-access-codes.mjs <count> [prefix]`);
    process.exit(1);
  }
  const bits = Math.log2(WORDS.length * (WORDS.length - 1) * 10000).toFixed(1);
  console.log(`# CSV (keep private; hand one row to each person). About ${bits} bits per code.\n${csv(rows)}\n\n# Paste into Vercel (Production environment variables), then redeploy:\n${envValue(rows)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
