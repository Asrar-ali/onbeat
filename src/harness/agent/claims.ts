/**
 * What OnBeat's own chat text may not claim. A model sometimes writes "I'll share your notes" or
 * "Saved to your calendar" when no such action exists. Only a card the person can answer, or a
 * receipt for something they approved, can share, send or save, so a sentence claiming one without
 * either is replaced by a plain statement. Questions ("Do you want to share it?") are offers, and stay.
 */

export const NOTHING_SENT = "Nothing is shared or sent.";
export const NOTHING_SAVED = "Nothing is saved yet.";

/** Sharing, sending, calling, printing and the calendar: what reaches someone else. */
const SHARE =
  /\b(?:shar(?:e|es|ed|ing)|sen(?:d|ds|t|ding)|email(?:s|ed|ing)?|e-mail\w*|text(?:ed|ing)? (?:to|her|him|them|it)|messag(?:e|ed|ing) (?:her|him|them)|forward\w*|call(?:s|ed|ing)? (?:her|him|them|the)|print(?:s|ed|ing)?|calendar|remind(?:er|ers|ed)?|hand (?:this|it) over|pass(?:ed)? (?:this|it) on|notif(?:y|ied|ies))\b/i;
/** Saving to the person's notes, phrases or scripts. */
const SAVE = /\b(?:sav(?:e|es|ed|ing)|stor(?:e|ed|ing)|(?:added|adding|add) (?:this |it |that )?to your|kept|keep (?:this|it) (?:for|in)|noted (?:that|down)|in your (?:notes|scripts|phrases))\b/i;

/** What the current request has really done or put to the person. */
export interface Allowed {
  /** A card or receipt for something that leaves for the person's apps (handoff, calendar, call). */
  share: boolean;
  /** A card or receipt for saving to their notes, phrases or scripts. */
  save: boolean;
}

const SENTENCES = /[^.!?\n]+(?:[.!?]+|\n|$)/g;

/**
 * The text with each sentence that claims a share or save nothing backs taken out, and one plain
 * statement added at the end for each kind taken out. Text that claims nothing comes back unchanged.
 */
export function scrubClaims(text: string, allowed: Allowed): string {
  let sent = false;
  let saved = false;
  const kept: string[] = [];
  for (const sentence of text.match(SENTENCES) ?? []) {
    const s = sentence.trim();
    if (!s) {
      kept.push(sentence);
      continue;
    }
    const question = /\?\s*$/.test(s);
    if (!question && !allowed.share && SHARE.test(s)) {
      sent = true;
      continue;
    }
    if (!question && !allowed.save && SAVE.test(s)) {
      saved = true;
      continue;
    }
    kept.push(sentence);
  }
  if (!sent && !saved) return text;
  const notes = [...(sent ? [NOTHING_SENT] : []), ...(saved ? [NOTHING_SAVED] : [])].join(" ");
  const rest = kept.join("").replace(/\s+$/, "");
  return rest ? `${rest}\n\n${notes}` : notes;
}
