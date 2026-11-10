/** The no-invention gate's tags, kept apart from the checks so the browser can show them without loading those. */

/**
 * Where a line OnBeat proposes comes from. "you": every word that carries meaning is one the person
 * typed in this conversation. "notes": the rest comes from their notes. "added": OnBeat wrote it, or it
 * adds a fact (a symptom, a name, a number, a day, a health word, a "no") that neither backs.
 * "earlier": the person's own earlier turn, offered when their last turn only answered OnBeat; never ticked.
 * Only "you" lines are ticked by default: nothing else is saved, said or handed over unless the person ticks it.
 */
export type LineSource = "you" | "earlier" | "notes" | "added";

export interface ReviewLine {
  text: string;
  source: LineSource;
  /** For an added line: the word or detail the person did not give. */
  detail?: string;
}

export const SOURCE_LABEL: Record<LineSource, string> = {
  you: "You said this",
  earlier: "You said this earlier",
  notes: "From your notes",
  added: "Added by OnBeat",
};

/** Only the person's own lines are ticked to begin with. */
export const tickedByDefault = (line: ReviewLine) => line.source === "you";

/** The words on the card under an added line. */
export function addedReason(line: ReviewLine): string {
  if (line.source !== "added") return "";
  if (line.detail === "dropped no") return "It leaves out your \"no\" or \"not\".";
  if (line.detail === "no or not") return "It says \"no\" or \"not\" where you didn't.";
  if (line.detail === "long") return "This is too long to say as one line. Cut it down, then tick it.";
  if (line.detail === "instruction") return "This is what you asked OnBeat to do. It is not words to send.";
  if (line.detail === "changed") return "It changes what you said (more, less, better, worse, or which way round).";
  return line.detail ? `It says "${line.detail}". You didn't say that.` : "OnBeat wrote this. You didn't say it.";
}

/** Shown on a card whose words came partly from a document or another person (the gate's warned yes). */
export const UNTRUSTED_WARNING = "Check this first: some of these words came from a document or another person, not from you.";
