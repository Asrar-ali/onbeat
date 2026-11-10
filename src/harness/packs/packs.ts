import type { RouterTask } from "@/harness/router/types";

/**
 * A situation pack: where the person is and who they are talking to. It changes how replies are made
 * (careful or casual), which words are offered as keywords, and which one-tap phrases show up.
 * Packs are data. Nothing in one is a fact about the person.
 */
export interface Pack {
  /** Travels in requests, so it stays lower case letters and dashes. */
  id: string;
  /** Plain name shown in the picker. */
  label: string;
  /**
   * "careful": a health or admin setting where a wrong name, number or medication matters. Replies come
   * from the stronger model (router task reply.careful). "casual": everyday talk, the quick model.
   */
  replyStyle: "careful" | "casual";
  /** Words and short phrases offered as keyword chips, and named to the model as likely topics. */
  vocabulary: string[];
  /** One-tap phrases for this setting. No names, numbers or facts about the person. */
  phrases: string[];
  /** The agent skill that fits this setting, by name (see src/harness/skills). */
  skill?: string;
}

export const PACKS: readonly Pack[] = [
  {
    id: "doctor",
    label: "Doctor",
    replyStyle: "careful",
    vocabulary: ["appointment", "symptoms", "medication", "test results", "referral", "side effects", "follow-up", "prescription"],
    phrases: ["Please give me a moment.", "Can you write that down?", "Please say that again, slowly.", "Can you explain that more simply?", "I have a question."],
    skill: "doctor-appointment",
  },
  {
    id: "physio",
    label: "Physio",
    replyStyle: "careful",
    vocabulary: ["exercises", "walking", "balance", "stretching", "strength", "progress", "goals", "homework"],
    phrases: ["Please give me a moment.", "Can you show me again?", "Can we go slower?", "I need a rest.", "Can you write the exercises down?"],
    skill: "physio-appointment",
  },
  {
    id: "pharmacy",
    label: "Pharmacy",
    replyStyle: "careful",
    vocabulary: ["prescription", "refill", "pick up", "delivery", "dose", "side effects", "insurance", "pharmacist"],
    phrases: ["I'd like to pick up a prescription.", "Is it ready?", "Can the pharmacist explain how to take it?", "Please give me a moment.", "Can you print that for me?"],
    skill: "pharmacy-refill",
  },
  {
    id: "front-desk",
    label: "Front desk",
    replyStyle: "careful",
    vocabulary: ["appointment", "check in", "waiting room", "forms", "insurance card", "reschedule", "receipt", "directions"],
    phrases: ["I have an appointment.", "Where do I check in?", "Please give me a moment.", "Can I have a form to fill in?", "Can you point me to the room?"],
  },
  {
    id: "cafe",
    label: "Café",
    replyStyle: "casual",
    vocabulary: ["menu", "coffee", "tea", "to go", "pay", "bill", "table", "recommend"],
    phrases: ["Can I see the menu?", "What do you recommend?", "Is there a quiet table?", "Could I have the bill, please?", "Thank you!"],
  },
];

export const PACK_IDS: readonly string[] = PACKS.map((p) => p.id);

/** The pack with this id, or undefined for anything else (an unknown, stale or made-up id). */
export function packById(id: string | undefined | null): Pack | undefined {
  return id ? PACKS.find((p) => p.id === id) : undefined;
}

/** Settings where the model must not add health facts. The agent's second check uses the same set. */
const HEALTH_IDS: ReadonlySet<string> = new Set(["doctor", "physio", "pharmacy"]);

/**
 * Which model task answers in this pack, and whether the question is about health, so the router
 * prefers the best model over the quickest. No pack, or a casual one, stays on the quick model.
 */
export function routeFor(id: string | undefined | null): { task: Extract<RouterTask, "reply.fast" | "reply.careful">; health: boolean } {
  const pack = packById(id);
  return { task: pack?.replyStyle === "careful" ? "reply.careful" : "reply.fast", health: !!pack && HEALTH_IDS.has(pack.id) };
}

/** Lines for the reply prompt that set the style and vocabulary for a pack. Nothing for no pack. */
export function packPromptLines(id: string | undefined | null): string[] {
  const pack = packById(id);
  if (!pack) return [];
  const topics = `Words that may come up: ${pack.vocabulary.join(", ")}.`;
  if (pack.replyStyle === "casual") {
    return [`Setting: ${pack.label}. Keep replies friendly, short and easy to say.`, topics];
  }
  return [
    `Setting: ${pack.label}. Be careful here: a wrong detail matters.`,
    "Use short, plain, polite sentences. Say what the person needs or ask one clear question. Asking the other person to repeat, slow down or write it down is always fine.",
    "Never name a medication, dose, symptom, allergy, test result, date or number that the notes or the typed words do not give. If you are not sure, ask or leave it out.",
    topics,
  ];
}

/** Lines for the agent's prompt, after "Situation": the setting, and the skill that fits it. */
export function packAgentLines(id: string | undefined | null): string[] {
  const pack = packById(id);
  if (!pack) return [];
  return [
    `Setting: ${pack.label}. Words that may come up: ${pack.vocabulary.join(", ")}.`,
    ...(pack.skill ? [`If the person is getting ready for or following up on this, load the "${pack.skill}" skill and follow it.`] : []),
  ];
}
