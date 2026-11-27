import { timeOfDay } from "@/lib/context";
import { tokenize } from "@/lib/text";
import type { Phrase } from "@/lib/types";

export interface StarterPack {
  id: string;
  label: string;
  phrases: readonly string[];
  /** On when setup opens. */
  preselected: boolean;
}

/** Short first-person phrases that setup can put in "Your phrases". Each is spoken as written. */
export const STARTER_PACKS: readonly StarterPack[] = [
  {
    id: "everyday",
    label: "Everyday",
    preselected: true,
    phrases: ["Yes, please.", "No, thank you.", "Give me a moment, I'm typing.", "Can you say that again, slowly?", "I understand.", "Thank you."],
  },
  {
    id: "doctor",
    label: "Doctor",
    preselected: true,
    phrases: [
      "It hurts here.",
      "It's been like this for a few days.",
      "Can you write that down for me?",
      "What are the side effects?",
      "Can my family come in with me?",
    ],
  },
  {
    id: "pharmacy",
    label: "Pharmacy",
    preselected: true,
    phrases: ["I'm here to pick up a prescription.", "Is this safe with my other medicines?", "How often should I take this?"],
  },
  {
    id: "physio",
    label: "Physio",
    preselected: false,
    phrases: ["That feels okay.", "That's too much for me today.", "Can we take a short break?", "It feels stiff."],
  },
  {
    id: "shop",
    label: "Shop or café",
    preselected: false,
    phrases: ["Just this, thanks.", "Can I pay by card?", "Do you have this in another size?"],
  },
  {
    id: "family",
    label: "Family and friends",
    preselected: false,
    phrases: ["I love you.", "How was your day?", "I'm tired. Can we talk later?"],
  },
];

export const PHRASE_MAX = 140;

export const DEFAULT_PACK_IDS: readonly string[] = STARTER_PACKS.filter((p) => p.preselected).map((p) => p.id);

/** The person's own phrases, then the chosen packs' (in pack order), without repeats: the same words in any case or punctuation count once. */
export function chosenPhrases(packIds: readonly string[], custom: readonly string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const texts = [...custom, ...STARTER_PACKS.filter((p) => packIds.includes(p.id)).flatMap((p) => p.phrases)];
  for (const raw of texts) {
    const text = raw.trim().replace(/\s+/g, " ");
    const key = tokenize(text).join(" ");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/** Phrases as the profile stores them: made on purpose ("quick"), for anyone, never used yet. */
export function phraseRecords(texts: readonly string[], now: number): Phrase[] {
  return texts.map((text) => ({
    id: `p_${crypto.randomUUID()}`,
    text,
    context: { timeOfDay: timeOfDay(new Date(now)) },
    timesUsed: 0,
    lastUsed: now,
    quick: true as const,
  }));
}
