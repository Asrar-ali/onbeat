import type { Reaction } from "@/lib/language-packs/types";
import { PAUSED_FOR_A_MOMENT } from "@/lib/limit-wording";
import type { Reply, Turn } from "@/lib/types";

export type SuggestStatus = "idle" | "thinking" | "ready" | "paused";

export interface ConversationState {
  turns: Turn[];
  /** What the partner has said so far in the turn they are still speaking; "" when nobody is talking. */
  partnerPartial: string;
  /** True while those words carry on the last line after a short pause, so they will be added to it. */
  partialJoins: boolean;
  placeId?: string;
  partnerId?: string;
  typed: string;
  replies: Reply[];
  heldReplies: Reply[] | null;
  /** The reactions that came with heldReplies, shown with them. */
  heldReactions: Reaction[] | null;
  /** When the request behind `replies` was made (ms since epoch); null for the user's own phrase matches. */
  repliesAskedAt: number | null;
  /**
   * The replies on screen were made for a line before the one the partner is on now (a new line arrived
   * and its replies haven't). They stay in place so nothing moves, but can't be chosen, and the status
   * says "thinking" until replies for the current line arrive.
   */
  stale: boolean;
  /** The replies went stale only because the partner began a new turn (their words so far, no finished line yet); they are current again if that turn ends with nothing. */
  stalePartial: boolean;
  heldAskedAt: number | null;
  /** The held replies were made for the line the partner is on now, so releasing them ends staleness. */
  heldCurrent: boolean;
  reactions: Reaction[];
  status: SuggestStatus;
  speaking: string | null;
  lastSpoken: string | null;
  notice: string | null;
  /** Notes under your lines, by turn id: which voice said it when it wasn't yours. */
  lineNotes: Record<string, string>;
  /** Your lines whose sound has not started yet: others do not see them, and a reload does not keep them, until it has. */
  pendingSpeech: string[];
  /** Your lines the device could not play, by turn id. They stay on screen as "Not played" with Try again. */
  notPlayed: Record<string, true>;
}

export type ConversationAction =
  | { type: "setContext"; placeId?: string; partnerId?: string }
  /**
   * `heard`: the line came from the microphone, with when this piece of speech started (if known) and ended.
   * `join`: the setting to keep the partner's pauses in one line is on.
   * `via`: the line was typed on the other person's phone (partner view): its label, and it is marked untrusted.
   */
  | { type: "partnerSaid"; id: string; text: string; at: number; heard?: { startedAt?: number; endedAt: number }; join?: boolean; via?: string }
  | { type: "partnerPartial"; text: string; startedAt?: number; join?: boolean }
  /** Cloud captions heard a finished piece differently: the piece shown as `from` should read `to`. */
  | { type: "partnerRevised"; from: string; to: string }
  | { type: "typed"; text: string }
  | { type: "thinking"; speculative?: boolean }
  /**
   * `fresh` (default true): these replies answer the line the partner is on now. A set that doesn't
   * (made for an earlier or shorter line) never replaces stale replies, so they can't come back to life.
   */
  | { type: "suggestions"; replies: Reply[]; reactions: Reaction[]; done: boolean; hold: boolean; askedAt?: number; fresh?: boolean }
  /** `current`: the caller knows the held replies are for the words the line says now. Without it, held replies release over stale ones only if they were made for the current line when they arrived. */
  | { type: "releaseHeld"; current?: boolean }
  /** The replies on screen and held, checked again against what the partner has said since (C7): only their wording changes. */
  | { type: "guarded"; replies: Reply[]; heldReplies: Reply[] | null }
  /** The replies on screen already answer the line the partner is on (they were made for these very words). */
  | { type: "repliesCurrent" }
  | { type: "unavailable" }
  | { type: "speakStart"; id: string; text: string; at: number }
  | { type: "speakEnd"; text: string }
  /** The sound of this line started (or it finished): it is now a line that was said. */
  | { type: "speakConfirmed"; text: string }
  /** The device could not play this line. */
  | { type: "speakFailed"; text: string }
  /** Takes a line off the screen (Try again replaces it with a new one). */
  | { type: "dropTurn"; id: string }
  | { type: "notice"; text: string | null }
  | { type: "lineNote"; text: string; note: string }
  | { type: "reset" }
  /** Puts back a conversation kept across a reload (see restore.ts); ignored once lines have arrived. */
  | { type: "restore"; turns: Turn[]; placeId?: string; partnerId?: string }
  | { type: "cancelled" };

/** The newest line of yours whose sound was played: not one still waiting to be said, and not one the device could not play. */
export function lastPlayedLine(state: Pick<ConversationState, "turns" | "pendingSpeech" | "notPlayed">): string | null {
  const turn = state.turns.findLast((t) => t.speaker === "user" && !state.pendingSpeech.includes(t.id) && !state.notPlayed[t.id]);
  return turn?.text ?? null;
}

export const PAUSED_NOTICE = PAUSED_FOR_A_MOMENT;
const MAX_TURNS = 50;
/** Speech that starts this soon after the partner's last heard line ended carries that line on. */
export const JOIN_WINDOW_MS = 3000;

export const initialConversation: ConversationState = {
  turns: [],
  partnerPartial: "",
  partialJoins: false,
  typed: "",
  replies: [],
  heldReplies: null,
  heldReactions: null,
  repliesAskedAt: null,
  stale: false,
  stalePartial: false,
  heldAskedAt: null,
  heldCurrent: false,
  reactions: [],
  status: "idle",
  speaking: null,
  lastSpoken: null,
  notice: null,
  lineNotes: {},
  pendingSpeech: [],
  notPlayed: {},
};

/**
 * The conversation for the reply prompt, oldest first (C3): every turn but the partner line
 * being answered, so the lines before it and your own lines said since. `answeringId` is that
 * line's id when it is in the thread: a finished line, or one they are carrying on. A line they
 * are still speaking isn't in the thread yet, so then the whole thread is history.
 */
export function replyHistory(turns: Turn[], answeringId: string | undefined): Turn[] {
  return answeringId === undefined ? turns : turns.filter((t) => t.id !== answeringId);
}

function addTurn(turns: Turn[], turn: Turn): Turn[] {
  return [...turns, turn].slice(-MAX_TURNS);
}

/**
 * The line that speech starting at `startedAt` carries on: the last line, when the partner said it
 * and it was heard, not typed, and ended at most JOIN_WINDOW_MS before. Otherwise undefined.
 */
function lineToJoin(turns: Turn[], startedAt: number | undefined): Turn | undefined {
  const last = turns.at(-1);
  if (!last || last.speaker !== "partner" || last.endedAt === undefined || startedAt === undefined) return undefined;
  return startedAt - last.endedAt <= JOIN_WINDOW_MS ? last : undefined;
}

/** A new partner line arrived: whatever replies are on screen were made for another line. Nothing on screen moves. */
function goStale(state: ConversationState, partial = false): Pick<ConversationState, "stale" | "stalePartial" | "status" | "heldCurrent"> {
  const stale = state.replies.length > 0;
  return { stale, stalePartial: stale && partial, status: stale ? "thinking" : state.status, heldCurrent: false };
}

export function conversationReducer(state: ConversationState, action: ConversationAction): ConversationState {
  switch (action.type) {
    case "setContext":
      return { ...state, placeId: action.placeId, partnerId: action.partnerId };
    case "partnerSaid": {
      const text = action.text.trim();
      if (!text) return state;
      const { heard } = action;
      // They paused for a moment and carried on: the line grows in place and keeps its id.
      const joined = action.join && heard ? lineToJoin(state.turns, heard.startedAt) : undefined;
      if (joined && heard) {
        const grown = { ...joined, text: `${joined.text} ${text}`, endedAt: heard.endedAt };
        return { ...state, ...goStale(state), partnerPartial: "", partialJoins: false, turns: [...state.turns.slice(0, -1), grown] };
      }
      const turn: Turn = {
        id: action.id,
        speaker: "partner",
        text,
        at: action.at,
        ...(heard ? { endedAt: heard.endedAt } : {}),
        ...(action.via ? { via: action.via, untrusted: true as const } : {}),
      };
      return { ...state, ...goStale(state), partnerPartial: "", partialJoins: false, turns: addTurn(state.turns, turn) };
    }
    case "partnerRevised": {
      // The piece is in the newest partner line holding it: its own line, or one it grew.
      const from = action.from.trim();
      const to = action.to.trim();
      const i = state.turns.findLastIndex((t) => t.speaker === "partner" && t.text.includes(from));
      if (!from || !to || i < 0) return state;
      const line = state.turns[i];
      const at = line.text.lastIndexOf(from);
      const text = line.text.slice(0, at) + to + line.text.slice(at + from.length);
      // The words the replies were made for have changed: they are stale until replies for the new wording arrive.
      return { ...state, ...goStale(state), turns: state.turns.map((t, j) => (j === i ? { ...t, text } : t)) };
    }
    case "partnerPartial": {
      const text = action.text.trim();
      const partialJoins = !!text && !!action.join && lineToJoin(state.turns, action.startedAt) !== undefined;
      // The partner has started on something new: replies to their last line no longer fit, from their first words.
      if (text && !state.stale && state.replies.length) return { ...state, ...goStale(state, true), partnerPartial: text, partialJoins };
      // Their turn ended with no line (a blink, or noise): the replies still answer the last line.
      if (!text && state.stale && state.stalePartial) return { ...state, stale: false, stalePartial: false, status: "ready", partnerPartial: "", partialJoins };
      return { ...state, partnerPartial: text, partialJoins };
    }
    case "typed":
      return { ...state, typed: action.text };
    case "thinking":
      // While suggestions are paused, a speculative attempt changes nothing on
      // screen, so the notice isn't cleared and read out again every 5 s.
      if (action.speculative && state.status === "paused") return state;
      return {
        ...state,
        status: state.stale ? "thinking" : state.replies.length ? (state.status === "paused" ? "ready" : state.status) : "thinking",
        notice: state.notice === PAUSED_NOTICE ? null : state.notice,
      };
    case "suggestions": {
      const fresh = action.fresh ?? true;
      // Replies made for another line never show: not while ones for the current line are awaited, and not once
      // others (such as answers from the notes) have taken their place.
      if (!fresh) return state;
      const clearsStale = state.stale;
      // A set still arriving that is smaller than the one on screen waits: the list doesn't shrink and grow again.
      if (clearsStale && !action.done && action.replies.length > 0 && action.replies.length < state.replies.length) return state;
      // A fresh set that ends with nothing leaves nothing to show: the old replies were for another line.
      if (clearsStale && action.replies.length === 0) {
        if (!action.done) return state;
        return { ...state, replies: [], repliesAskedAt: null, stale: false, stalePartial: false, status: "idle", reactions: action.reactions };
      }
      const status = action.replies.length ? "ready" : action.done ? "idle" : state.status;
      const askedAt = action.askedAt ?? null;
      // Replies from the model mean suggestions work again.
      const notice = state.notice === PAUSED_NOTICE && action.replies.some((r) => r.source === "model") ? null : state.notice;
      // While the partner talks, a set still arriving doesn't replace a fuller one or empty
      // the reactions row, so the screen doesn't jump with each reply as it streams in.
      const arriving = !action.done && state.partnerPartial !== "";
      const reactions = arriving && action.reactions.length === 0 ? state.reactions : action.reactions;
      if (!clearsStale && arriving && action.replies.length < state.replies.length) return { ...state, reactions, status, notice };
      // While the pointer is over the list, even stale replies wait: a tap must not land on a card that changed under it.
      // They can't be chosen meanwhile, and the new set shows as soon as the pointer leaves or rests.
      if (action.hold && state.replies.length) {
        return { ...state, heldReplies: action.replies, heldReactions: reactions, heldAskedAt: askedAt, heldCurrent: fresh, status: clearsStale ? "thinking" : status, notice };
      }
      return { ...state, replies: action.replies, repliesAskedAt: askedAt, stale: false, stalePartial: false, heldCurrent: false, heldReplies: null, heldReactions: null, heldAskedAt: null, reactions, status, notice };
    }
    case "releaseHeld":
      if (state.stale && !action.current && !state.heldCurrent) return state;
      return state.heldReplies
        ? {
            ...state,
            replies: state.heldReplies,
            reactions: state.heldReactions ?? state.reactions,
            repliesAskedAt: state.heldAskedAt,
            stale: false,
            stalePartial: false,
            status: state.stale && state.status === "thinking" ? "ready" : state.status,
            heldCurrent: false,
            heldReplies: null,
            heldReactions: null,
            heldAskedAt: null,
          }
        : state;
    case "guarded":
      return { ...state, replies: action.replies, heldReplies: action.heldReplies, stale: action.replies.length ? state.stale : false };
    case "repliesCurrent":
      return state.stale ? { ...state, stale: false, stalePartial: false, status: "ready" } : state;
    case "unavailable":
      // Replies made for an earlier line are not offered as if they answered this one.
      return { ...state, ...(state.stale ? { replies: [], repliesAskedAt: null, stale: false, stalePartial: false } : {}), status: "paused", notice: PAUSED_NOTICE };
    case "speakStart":
      return {
        ...state,
        speaking: action.text,
        lastSpoken: action.text,
        typed: state.typed.trim() === action.text.trim() ? "" : state.typed,
        turns: addTurn(state.turns, { id: action.id, speaker: "user", text: action.text, at: action.at }),
        pendingSpeech: [...state.pendingSpeech, action.id],
      };
    case "speakConfirmed": {
      const turn = state.turns.findLast((t) => t.speaker === "user" && t.text === action.text.trim() && state.pendingSpeech.includes(t.id));
      return turn ? { ...state, pendingSpeech: state.pendingSpeech.filter((id) => id !== turn.id) } : state;
    }
    case "speakFailed": {
      const turn = state.turns.findLast((t) => t.speaker === "user" && t.text === action.text.trim() && !state.notPlayed[t.id]);
      return turn ? { ...state, pendingSpeech: state.pendingSpeech.filter((id) => id !== turn.id), notPlayed: { ...state.notPlayed, [turn.id]: true } } : state;
    }
    case "dropTurn": {
      const { [action.id]: _gone, ...notPlayed } = state.notPlayed;
      return { ...state, turns: state.turns.filter((t) => t.id !== action.id), pendingSpeech: state.pendingSpeech.filter((id) => id !== action.id), notPlayed };
    }
    case "speakEnd":
      return state.speaking === action.text ? { ...state, speaking: null } : state;
    case "notice":
      return { ...state, notice: action.text };
    case "lineNote": {
      const text = action.text.trim();
      const turn = state.turns.findLast((t) => t.speaker === "user" && t.text === text);
      return turn ? { ...state, lineNotes: { ...state.lineNotes, [turn.id]: action.note } } : state;
    }
    case "cancelled":
      // A request was cancelled (e.g. the typed text was cleared) before it
      // finished. Only a "thinking" status is stuck waiting on it; leave any
      // other status (ready, paused, idle) alone.
      return state.status === "thinking" && !state.stale ? { ...state, status: state.replies.length ? "ready" : "idle" } : state;
    case "restore":
      return state.turns.length ? state : { ...state, turns: action.turns.slice(-MAX_TURNS), placeId: action.placeId, partnerId: action.partnerId };
    case "reset":
      return { ...initialConversation, placeId: state.placeId, partnerId: state.partnerId };
  }
}
