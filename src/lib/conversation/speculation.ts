import { tokenize } from "@/lib/text";

/** Matches how long replies stay on screen while the partner talks, so no answer is asked for and then never shown. */
export const SPECULATE_EVERY_MS = 5000;
export const SPECULATE_AFTER_WORDS = 3;

/**
 * Requests made while the partner is still talking, per turn at most. A long speech used to cost one every 5 s;
 * with 30 people on one free model quota that adds up, and the pause request and the final one still follow.
 */
export const SPECULATE_MAX_PER_TURN = 2;

/** At a pause, the 5 s spacing is waived, but not a request made less than this long ago. */
export const PAUSE_SPACING_MS = 1500;

/** A request made while they talked still answers their finished line when at most this many words came after it (C9). */
export const MERGE_MISSING_WORDS = 3;

/** Same words, ignoring case, accents and punctuation. */
const same = (a: string, b: string) => tokenize(a).join(" ") === tokenize(b).join(" ");

/** `partial` is how `text` starts, with at most MERGE_MISSING_WORDS words missing from its end. */
export function coversStart(partial: string, text: string): boolean {
  const p = tokenize(partial);
  const t = tokenize(text);
  return p.length <= t.length && t.length - p.length <= MERGE_MISSING_WORDS && p.every((w, i) => w === t[i]);
}

/** Decides when to ask for replies while the partner is still talking (spec 4 and 5). */
export class Speculation {
  private lastAt = -Infinity;
  private wordsAtLast = 0;
  private pending: string | null = null;
  private answered: string | null = null;
  private midTurn = 0;

  /**
   * The partner started a new turn. Word counts restart; the 5 s spacing carries over.
   * `carried`: the line they are carrying on after a pause, whose words don't count as new.
   */
  newTurn(carried = ""): void {
    this.wordsAtLast = tokenize(carried).length;
    this.pending = null;
    this.answered = null;
    this.midTurn = 0;
  }

  /** True when this partial transcript should be sent now. */
  shouldSend(partial: string, now: number): boolean {
    const words = tokenize(partial).length;
    return this.midTurn < SPECULATE_MAX_PER_TURN && words - this.wordsAtLast >= SPECULATE_AFTER_WORDS && now - this.lastAt >= SPECULATE_EVERY_MS;
  }

  /**
   * True when the partner paused (their turn may be over) and no request on its way or answered already covers
   * what they have said so far. Asking now, instead of once the turn is confirmed and its last piece is read,
   * lets the model work through the rest of the silence; if their line then reads the same, that request stands.
   */
  shouldSendOnPause(partial: string, now: number): boolean {
    if (tokenize(partial).length < 2 || now - this.lastAt < PAUSE_SPACING_MS) return false;
    if (this.pending !== null && coversStart(this.pending, partial)) return false;
    // Like needsFinal: replies for fewer words are not for this line.
    if (this.answered !== null && same(partial, this.answered)) return false;
    return true;
  }

  sent(partial: string, now: number): void {
    this.midTurn++;
    this.lastAt = now;
    this.wordsAtLast = tokenize(partial).length;
    this.pending = partial;
  }

  /** A speculative request ended; `ok` means its replies reached the screen. */
  finished(partial: string, ok: boolean): void {
    if (this.pending !== null && same(partial, this.pending)) this.pending = null;
    if (ok) this.answered = partial;
  }

  /**
   * True when the finished turn needs its own request. It doesn't when replies to the same words
   * are on screen, or when the request on its way asked about all but its last few words: that
   * one is kept instead of sending another. Otherwise the final request replaces it.
   */
  needsFinal(text: string): boolean {
    if (this.pending !== null && coversStart(this.pending, text)) return false;
    if (this.answered !== null && same(text, this.answered)) return false;
    return true;
  }

  /** Replies to exactly these words already reached the screen. */
  answeredFor(text: string): boolean {
    return this.answered !== null && same(text, this.answered);
  }

  /** The turn is over; forget its words so the same line said again later is asked again. */
  turnDone(): void {
    this.midTurn = 0;
    this.wordsAtLast = 0;
    this.pending = null;
    this.answered = null;
  }
}
