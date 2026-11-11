/**
 * The built-in English list, loaded only when word suggestions are on (it is not part of the first page).
 *
 * Source: the 4,000 words here are about 330 everyday words written for OnBeat, then the most frequent words of the
 * npm package `popular-english-words` 1.0.2 (word counts from Wikipedia, ISC licence, which allows commercial use),
 * filtered to plain lower-case words. Word counts are facts, nothing else is taken from the package.
 */
export const STARTERS: Readonly<Record<string, string[]>> = {
  "": ["I", "Can", "Please", "Thank", "Yes", "No"],
  i: ["want", "need", "am", "would", "feel", "have", "think", "can"],
  you: ["can", "are", "have", "could", "know"],
  can: ["you", "i", "we", "have"],
  could: ["you", "i", "we"],
  please: ["help", "can", "wait", "stop"],
  thank: ["you"],
  thanks: ["for"],
  how: ["are", "much", "long", "do"],
  what: ["is", "time", "do", "are"],
  where: ["is", "are", "can"],
  do: ["you", "not", "i"],
  it: ["is", "hurts", "was"],
  my: ["name", "head", "back", "arm", "leg"],
  want: ["to", "some", "water"],
  need: ["to", "help", "the"],
  feel: ["sick", "tired", "better", "pain"],
  a: ["little", "bit", "glass", "moment"],
  the: ["bathroom", "doctor", "nurse"],
  to: ["go", "the", "be", "say"],
  go: ["to", "home", "back"],
  in: ["pain", "the", "a"],
  sorry: ["i", "can't", "about"],
  good: ["morning", "night", "afternoon", "evening"],
  see: ["you", "the", "my"],
};

let cached: Promise<readonly string[]> | null = null;

/** The list, most common first. Loaded once. */
export function loadSeed(): Promise<readonly string[]> {
  cached ??= import("./seed-words").then((m) => m.SEED_WORDS);
  return cached;
}
