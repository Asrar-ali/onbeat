import type { DraftNote } from "@/lib/profiles/notes";
import { NOTE_MAX } from "@/lib/profiles/notes";
import { COMMON_WORDS } from "@/lib/suggest/common-words";
import { claimSupported, extractClaims } from "@/lib/suggest/validate";
import { tokenize } from "@/lib/text";
import type { Note } from "@/lib/types";

/** A finished conversation needs this many lines from the person before it is worth a note. */
export const EPISODE_MIN_USER_LINES = 2;
/** Older episodes stay in the notes and in notes.search, but are no longer sent on their own with a reply. */
export const EPISODE_AUTO_SEND_DAYS = 180;

const DAY = 86_400_000;

export interface EpisodeLine {
  speaker: "user" | "partner";
  text: string;
  /** When it was said. */
  at?: number;
  /** Typed on a phone nobody here controls. Never a source. */
  untrusted?: boolean;
}

/** The words that lead the note: who the person told, or just that they said it. */
const lead = (partnerName?: string) => (partnerName ? `Told ${partnerName}: ` : "Said: ");

/** True for an episode old enough that it is no longer sent on its own. Other notes never go stale. */
export function isStaleEpisode(note: Note, now: number): boolean {
  return note.kind === "episode" && now - note.updatedAt > EPISODE_AUTO_SEND_DAYS * DAY;
}

/** Heading for a kept or waiting episode, e.g. "From your conversation on Oct 29". */
export function episodeLabel(at: number, locale?: string | string[]): string {
  return `From your conversation on ${new Date(at).toLocaleDateString(locale, { month: "short", day: "numeric" })}`;
}

/**
 * Every detail in an episode (names, numbers, days, health words) must be backed by what the
 * person said. The lead ("Told Dr. Patel:" / "Said:") is a label from the Talking with list, not
 * a claim. Stands in for meaningGuard, which this base does not have: it is the same claim check
 * the reply guard uses.
 */
export function episodeSupported(text: string, userLines: string[], partnerName?: string): boolean {
  const label = lead(partnerName);
  const body = text.startsWith(label) ? text.slice(label.length) : text;
  const said = userLines.join("\n");
  return extractClaims(body).every((claim) => claimSupported(claim, said));
}

/** A line that says something: at least two words, one of them not an everyday word ("Yes.", "Thank you." say nothing). */
const saysSomething = (text: string) => {
  const words = tokenize(text);
  return words.length >= 2 && words.some((w) => !COMMON_WORDS.has(w));
};

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/**
 * One note of what the person said in a finished conversation, in their own words: their lines,
 * as they said them, led by who they told. Only the person's own lines are used; the other
 * person's words and anything typed on a partner's phone are never a source. Null when the
 * person said fewer than two lines, said nothing worth keeping, or the check fails.
 */
export function buildEpisode(input: { lines: EpisodeLine[]; partnerName?: string; at: number }): DraftNote | null {
  const own = input.lines.filter((l) => l.speaker === "user" && !l.untrusted).map((l) => l.text.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (own.length < EPISODE_MIN_USER_LINES) return null;

  const seen = new Set<string>();
  const worth = own.filter((t) => {
    const key = tokenize(t).join(" ");
    if (!saysSomething(t) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (worth.length === 0) return null;

  const partnerName = input.partnerName?.trim() || undefined;
  const head = lead(partnerName);
  // Whole lines, in the order said, until the note is full. A first line that is too long is cut at a word.
  let body = "";
  for (const t of worth.map(sentence)) {
    const next = body ? `${body} ${t}` : t;
    if (head.length + next.length <= NOTE_MAX) {
      body = next;
      continue;
    }
    if (!body) body = t.slice(0, NOTE_MAX - head.length).replace(/\s+\S*$/, "").replace(/[\s,;:]+$/, "").concat("…");
    break;
  }
  const text = `${head}${body}`;
  if (!episodeSupported(text, own, partnerName)) return null;
  return { kind: "episode", ...(partnerName ? { name: partnerName } : {}), text, at: input.at };
}
