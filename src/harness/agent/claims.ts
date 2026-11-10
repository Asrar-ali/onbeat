/**
 * What OnBeat's own chat text may not claim. A model sometimes writes "I'll share your notes" or
 * "Saved to your calendar" when no such action exists. Only a card the person can answer, or a
 * receipt for something they approved, can share, send or save, so a sentence claiming one without
 * either is replaced by a plain statement. A claim that it already happened ("I sent it") needs a
 * receipt; a card the person hasn't answered only backs "will" ("Your app opens once you say yes").
 * An offer ("Do you want me to share it?") stays.
 */

export const NOTHING_SENT = "Nothing is shared or sent.";
export const NOTHING_SAVED = "Nothing is saved yet.";

/** Sharing, sending, telling, calling, printing and the calendar: what reaches someone else. */
const SHARE =
  /\b(?:shar(?:e|es|ed|ing)|sen(?:d|ds|t|ding)|email(?:s|ed|ing)?|e-mail\w*|text(?:ed|ing)? (?:to|her|him|them|it)|messag(?:e|ed|ing) (?:her|him|them)|forward\w*|call(?:s|ed|ing)? (?:her|him|them|the)|print(?:s|ed|ing)?|calendar|remind(?:er|ers|ed)?|hand (?:this|it) over|pass(?:ed)? (?:this|it) on|notif(?:y|ied|ies)|told|tell (?:her|him|them|your)|let (?:\w+ ){1,2}know|(?:will|can|could) see (?:it|this|that|your)|written (?:it )?down|wrote (?:it|this|that)(?: down)?|write (?:it|this|that) down for)\b/i;
/** Saving to the person's notes, phrases or scripts. */
const SAVE = /\b(?:sav(?:e|es|ed|ing)|stor(?:e|ed|ing)|(?:added|adding|add) (?:this |it |that )?to your|kept|keep (?:this|it) (?:for|in)|noted (?:that|down)|in your (?:notes|scripts|phrases))\b/i;
/** Saying it already happened. */
const DONE = /\b(?:shared|sent|emailed|e-mailed|texted|messaged|forwarded|called|printed|reminded|notified|told|saved|stored|added|kept|noted|written|wrote|done|already|have (?:shared|sent|saved)|has been|is now)\b/i;
/** An offer the person can say yes or no to. */
const OFFER = /^(?:do you want|would you like|shall i|should i|want me to|can i|may i|is it ok|is that ok|ok to)\b/i;

/** What the current request has really put to the person (`asked`: a card) or done (`done`: a receipt, or a browser save). */
export interface Allowed {
  share: "no" | "asked" | "done";
  save: "no" | "asked" | "done";
}

const SENTENCES = /[^.!?\n]+(?:[.!?]+|\n|$)/g;

/** A claim this sentence makes that nothing backs, if any. */
function unbacked(s: string, allowed: Allowed): "share" | "save" | null {
  if (/\?\s*$/.test(s) && OFFER.test(s.trim())) return null;
  const past = DONE.test(s);
  const backs = (state: Allowed["share"]) => state === "done" || (state === "asked" && !past);
  if (SHARE.test(s) && !backs(allowed.share)) return "share";
  if (SAVE.test(s) && !backs(allowed.save)) return "save";
  return null;
}

/**
 * The text with each sentence that claims a share or save nothing backs taken out, and one plain
 * statement added at the end for each kind taken out. Text that claims nothing comes back unchanged.
 */
export function scrubClaims(text: string, allowed: Allowed): string {
  let sent = false;
  let saved = false;
  const kept: string[] = [];
  for (const sentence of text.match(SENTENCES) ?? []) {
    const claim = sentence.trim() ? unbacked(sentence, allowed) : null;
    if (claim === "share") sent = true;
    else if (claim === "save") saved = true;
    else kept.push(sentence);
  }
  if (!sent && !saved) return text;
  const notes = [...(sent ? [NOTHING_SENT] : []), ...(saved ? [NOTHING_SAVED] : [])].join(" ");
  const rest = kept.join("").replace(/\s+$/, "");
  return rest ? `${rest}\n\n${notes}` : notes;
}
