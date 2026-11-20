import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { MemoryStore } from "@/lib/memory/store";
import type { RequestPriority } from "@/lib/suggest/budget";
import { isOutage, ReplyBackoff, type ReplyService } from "@/lib/suggest/backoff";
import { SuggestSkippedError, SuggestUnavailableError, type SuggestClient, type SuggestInput } from "@/lib/suggest/client";
import { guardReplies } from "@/lib/suggest/guard";
import { answerFromNotes } from "@/lib/suggest/local-answers";
import type { Reply } from "@/lib/types";
import { trace } from "@/lib/perf/trace";
import { PAUSED_FOR_A_MOMENT, type PauseInfo } from "@/lib/limit-wording";
import { replyHistory, type ConversationAction, type ConversationState } from "./reducer";
import { coversStart, SPECULATE_EVERY_MS, Speculation } from "./speculation";

/**
 * While the partner talks, replies stay on screen at least this long before newer ones replace them.
 * Requests made while they talk are spaced the same, so this only holds back answers that land soon
 * after other replies, such as ones from the user's typing.
 */
export const REPLY_STEADY_MS = SPECULATE_EVERY_MS;

/** Longest wait before asking again after the server said replies are limited: 5 minutes for a per-minute limit, 10 for the day's allowance (a try while it lasts costs the provider nothing). */
const MINUTE_RETRY_MAX_MS = 5 * 60_000;
const DAILY_RETRY_MAX_MS = 10 * 60_000;

/** Shown while replies are offline (C9). */
export const OFFLINE_NOTICE = PAUSED_FOR_A_MOMENT;

/** `retry`: the request asks again while replies are offline, so it changes nothing on screen until it works. */
type Run = (mode: SuggestInput["mode"], typed: string, partnerSaid: string, priority: RequestPriority, retry?: boolean) => Promise<boolean>;

const browserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** The line the partner is on now: the words they are saying (with the line they carry on), or else their last line. */
export function currentLine(s: ConversationState): string {
  const last = s.turns.findLast((t) => t.speaker === "partner")?.text ?? "";
  if (!s.partnerPartial) return last;
  return s.partialJoins ? `${last} ${s.partnerPartial}` : s.partnerPartial;
}

/** Which line a request answers: a line in the thread by id, or else the next line of theirs after `afterId`. */
interface Asked {
  answeringId?: string;
  afterId?: string;
}

/** That line as it reads now: it may have grown, or been finished, since the request was made. */
function askedLineNow(s: ConversationState, asked: Asked): string {
  if (asked.answeringId !== undefined) {
    const line = s.turns.find((t) => t.id === asked.answeringId)?.text ?? "";
    const carriedOn = s.partialJoins && s.partnerPartial && s.turns.at(-1)?.id === asked.answeringId;
    return carriedOn ? `${line} ${s.partnerPartial}` : line;
  }
  const from = asked.afterId === undefined ? 0 : s.turns.findIndex((t) => t.id === asked.afterId) + 1;
  return s.turns.slice(from).find((t) => t.speaker === "partner")?.text ?? s.partnerPartial;
}

/** The line a request answered is still the partner's newest one (no later line has come since). */
function askedIsNewest(s: ConversationState, asked: Asked): boolean {
  const last = s.turns.findLast((t) => t.speaker === "partner");
  if (asked.answeringId !== undefined) return last?.id === asked.answeringId;
  const from = asked.afterId === undefined ? 0 : s.turns.findIndex((t) => t.id === asked.afterId) + 1;
  const first = s.turns.slice(from).find((t) => t.speaker === "partner");
  return first === undefined || first.id === last?.id;
}

/**
 * Replies checked against these lines (C7). Replies asked for before a line grew into a health,
 * identity or consent question ("Are you in" becoming "Are you in pain?") are judged by the question.
 */
function guardAgainst(replies: Reply[], lines: string[], typed: string): Reply[] {
  return lines.filter(Boolean).reduce((shown, partnerSaid) => guardReplies(shown, { partnerSaid, typed }), replies);
}

const sameTexts = (a: Reply[], b: Reply[]) => a.length === b.length && a.every((r, i) => r.text === b[i].text);

interface Args {
  client: SuggestClient | null;
  memory: MemoryStore | null;
  state: ConversationState;
  dispatch: Dispatch<ConversationAction>;
  isHolding: () => boolean;
  debounceMs?: number;
  /** The situation pack the person picked, by id. Replies are asked for in that setting. */
  pack?: string;
  /** The partner paused and the words so far were just read: their turn may be over, so ask now. */
  paused?: boolean;
}

export function useSuggestions({ client, memory, state, dispatch, isHolding, debounceMs = 300, pack, paused = false }: Args): { replyService: ReplyService; pause: PauseInfo | null } {
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  // Read at each request, so a change of situation applies to the next one without remaking `run`.
  const packRef = useRef(pack);
  useEffect(() => {
    packRef.current = pack;
  });

  // R2: keep a latest-value ref for isHolding so its identity never appears in
  // an effect/callback dependency array (the brief's own tests pass an
  // inline `() => false`, which would otherwise re-run effects every render).
  const holdingRef = useRef(isHolding);
  useEffect(() => {
    holdingRef.current = isHolding;
  });

  // R15: the trimmed typed text as of the last time the typing effect ran,
  // so a rerun caused only by `client`/`run` changing identity (e.g. the
  // client going from null to an instance) is not mistaken for the user
  // clearing the field.
  const prevTypedRef = useRef("");

  // A request skipped for budget reasons is asked again later (see run).
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(retryTimer.current), []);
  const runRef = useRef<Run>(async () => false);
  const [speculation] = useState(() => new Speculation());

  // Replies offline (C9): requests wait for the next try, which asks with the latest words.
  const [backoff] = useState(() => new ReplyBackoff());
  const [replyService, setReplyService] = useState<ReplyService>("ok");
  /** Why replies are offline when the server said it is a rate limit or the day's allowance; null otherwise. */
  const [pause, setPause] = useState<PauseInfo | null>(null);
  /** Set while the next try is waiting. */
  const offlineTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(offlineTimer.current), []);
  /** Asks again with what is on screen now: their last line and what you have typed. */
  const retryNow = useCallback(() => {
    clearTimeout(offlineTimer.current);
    offlineTimer.current = undefined;
    const s = stateRef.current;
    const said = s.turns.findLast((t) => t.speaker === "partner")?.text ?? "";
    // With nothing to ask, the next request is the next try.
    if (said || s.typed.trim().length >= 2) void runRef.current(said ? "replies+reactions" : "replies", s.typed, said, said ? "final" : "typed", true);
  }, []);
  useEffect(() => {
    // Back online: try now instead of at the end of the wait.
    const onOnline = () => {
      if (offlineTimer.current !== undefined) retryNow();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [retryNow]);

  const lastPartner = state.turns.findLast((t) => t.speaker === "partner");
  // A line keeps its id when it grows (the partner carried on after a pause), so its text is part of the key.
  const partnerTurnKey = lastPartner ? `${lastPartner.id}\n${lastPartner.text}` : "";

  const run = useCallback<Run>(
    async (mode, typed, partnerSaid, priority, retry = false) => {
      // Date of birth, allergy and medication questions are answered from the notes on this device, with no
      // model: nothing can be made up and it works offline and at once (UX-06).
      const local = memory && mode !== "replies" ? answerFromNotes(partnerSaid, memory.notes()) : null;
      if (local) {
        // Whatever the model is still working on was for an earlier question: stop it, and (in the reducer) ignore it if it lands.
        client?.cancel();
        const now = stateRef.current;
        const lastLine = now.turns.findLast((t) => t.speaker === "partner");
        const asked: Asked = priority === "speculative" && !now.partialJoins ? { afterId: now.turns.at(-1)?.id } : { answeringId: lastLine?.id };
        dispatch({
          type: "suggestions",
          replies: guardAgainst(local, [partnerSaid], typed),
          reactions: [],
          done: true,
          // Like model replies, these wait while a finger is on the list.
          hold: holdingRef.current(),
          askedAt: Date.now(),
          fresh: askedIsNewest(now, asked) && coversStart(partnerSaid, askedLineNow(now, asked)),
        });
        return true;
      }
      if (!client) return false;
      if (backoff.state === "offline" && !retry) {
        // Offline: nothing is asked as they talk, and a try that is waiting will ask with these words.
        // With none waiting, this request is the next try.
        if (offlineTimer.current !== undefined || priority === "speculative") return false;
        retry = true;
      }
      /** The service didn't answer: count it, and once replies are offline, try again after the wait. */
      const failed = (why?: PauseInfo) => {
        const wasOffline = backoff.state === "offline";
        // A rate limit or used-up allowance is no flicker: replies are paused at once, and asked again when it is likely over.
        const limited = why !== undefined && why.reason !== "busy";
        const backoffWait = backoff.failed(browserOffline() || limited);
        let wait = backoffWait;
        if (wait !== null && why?.retryAfterMs) {
          wait = Math.max(wait, Math.min(why.retryAfterMs, why.reason === "daily" ? DAILY_RETRY_MAX_MS : MINUTE_RETRY_MAX_MS));
        } else if (wait !== null && why?.reason === "daily") wait = Math.max(wait, DAILY_RETRY_MAX_MS);
        setPause(limited ? why : null);
        if (wait === null) {
          dispatch({ type: "unavailable" });
          return;
        }
        if (!wasOffline) {
          setReplyService("offline");
          dispatch({ type: "unavailable" });
          // The offline notice says it instead of the paused one.
          dispatch({ type: "notice", text: null });
        }
        clearTimeout(offlineTimer.current);
        offlineTimer.current = setTimeout(retryNow, wait);
      };
      if (browserOffline()) {
        failed();
        return false;
      }
      // A speculative request is the first to be skipped for budget, so it must
      // not throw away a pending typed or final retry. If it is sent, it
      // already carries the typed text; if the retry fires later, it wins.
      if (priority !== "speculative") clearTimeout(retryTimer.current);
      const s = stateRef.current;
      // The line being answered is their last one, unless this asks about a new line they are still speaking.
      const answering = priority === "speculative" && !s.partialJoins ? undefined : s.turns.findLast((t) => t.speaker === "partner");
      const history = replyHistory(s.turns, answering?.id);
      const asked: Asked = answering ? { answeringId: answering.id } : { afterId: s.turns.at(-1)?.id };
      if (!retry) dispatch({ type: "thinking", speculative: priority === "speculative" });
      // Lets the reply timer tell answers prepared for this turn from late ones.
      const askedAt = Date.now();
      // While the partner talks, replies from another request wait until those on screen have had REPLY_STEADY_MS.
      const steady = () => {
        const now = stateRef.current;
        return (
          priority === "speculative" &&
          now.partnerPartial !== "" &&
          now.repliesAskedAt !== null &&
          now.repliesAskedAt !== askedAt &&
          askedAt - now.repliesAskedAt < REPLY_STEADY_MS
        );
      };
      try {
        const final = await client.request(
          { mode, typed, partnerSaid, priority, history, situation: packRef.current, context: { now: new Date(), placeId: s.placeId, partnerId: s.partnerId } },
          (u) =>
            dispatch({
              type: "suggestions",
              // Checked against the line they answer as it reads now, and the line the partner is on.
              replies: guardAgainst(u.replies, [askedLineNow(stateRef.current, asked), currentLine(stateRef.current)], typed),
              reactions: u.reactions,
              done: u.done,
              hold: holdingRef.current() || steady(),
              askedAt,
              // Made for the words the line says now (not for a line that has since grown or been replaced).
              fresh: askedIsNewest(stateRef.current, asked) && coversStart(partnerSaid, askedLineNow(stateRef.current, asked)),
            }),
        );
        if (final === null) return false;
        backoff.succeeded();
        setReplyService("ok");
        setPause(null);
        return true;
      } catch (err) {
        if (err instanceof SuggestSkippedError) {
          // Over budget (spec 5, quota guard). Speculative requests are dropped;
          // typed and final ones are asked again once the budget allows.
          dispatch({ type: "cancelled" });
          if (priority !== "speculative") {
            retryTimer.current = setTimeout(() => {
              const latest = stateRef.current;
              if (priority === "typed" && !latest.typed.trim()) return;
              void runRef.current(mode, priority === "typed" ? latest.typed : typed, partnerSaid, priority);
            }, err.retryInMs);
          }
          return false;
        }
        if (isOutage(err)) {
          failed(err instanceof SuggestUnavailableError ? err.pause : undefined);
          return false;
        }
        // Any other error (e.g. memory.searchNotes rejecting, a parser
        // throw) must not become an unhandled rejection here, since every
        // call site uses `void run(...)`. Treat it the same as the
        // service being unavailable so `status` doesn't stay "thinking".
        if (!(err instanceof SuggestUnavailableError)) console.error("useSuggestions: unexpected error", err);
        // A try while offline showed nothing, so it has nothing to undo.
        if (!retry) dispatch({ type: "unavailable" });
        return false;
      }
    },
    [client, memory, dispatch, backoff, retryNow],
  );
  useEffect(() => {
    runRef.current = run;
  });

  // The partner finished a turn, or a piece that grew their last line: ask with the
  // full line, unless a request made while they were talking already covers the same words.
  useEffect(() => {
    if (!partnerTurnKey) return;
    const s = stateRef.current;
    const said = s.turns.findLast((t) => t.speaker === "partner")?.text ?? "";
    const needed = speculation.needsFinal(said);
    const answered = speculation.answeredFor(said);
    speculation.turnDone();
    trace(needed ? "ask.final" : "ask.covered");
    if (needed) void run("replies+reactions", s.typed, said, "final");
    else {
      // The newest replies for these words were held to keep the screen steady: show them now.
      if (s.heldReplies && !holdingRef.current()) dispatch({ type: "releaseHeld", current: true });
      // Replies to these very words are already on screen: they were never for another line.
      if (answered) dispatch({ type: "repliesCurrent" });
    }
  }, [partnerTurnKey, run, speculation, dispatch]);

  // The line they are on changed: replies on screen or held were asked for before, so check them against it.
  const line = currentLine(state);
  useEffect(() => {
    const s = stateRef.current;
    const replies = guardAgainst(s.replies, [line], s.typed);
    const held = s.heldReplies && guardAgainst(s.heldReplies, [line], s.typed);
    if (sameTexts(replies, s.replies) && (!held || !s.heldReplies || sameTexts(held, s.heldReplies))) return;
    dispatch({ type: "guarded", replies, heldReplies: held });
  }, [line, dispatch]);

  // The partner is still talking: prepare replies from what they've said so far.
  // When they are carrying their last line on after a pause, that is the whole line so far.
  const partial = state.partnerPartial;
  const carried = state.partialJoins ? (lastPartner?.text ?? "") : "";
  const soFar = carried && partial ? `${carried} ${partial}` : partial;
  const hadPartial = useRef(false);
  useEffect(() => {
    if (!soFar) {
      hadPartial.current = false;
      return;
    }
    if (!hadPartial.current) {
      hadPartial.current = true;
      speculation.newTurn(carried);
    }
    const now = Date.now();
    if (!(paused ? speculation.shouldSendOnPause(soFar, now) : speculation.shouldSend(soFar, now))) return;
    trace("ask.speculative");
    speculation.sent(soFar, now);
    void run("replies+reactions", stateRef.current.typed, soFar, "speculative").then((ok) => speculation.finished(soFar, ok));
  }, [soFar, carried, run, speculation, paused]);

  // Typing: instant matches from the user's phrases, model after a pause.
  const typed = state.typed;
  useEffect(() => {
    const t = typed.trim();
    // Only a real non-empty -> empty transition means the user cleared (or
    // spoke) what they typed. The effect also reruns when `client` or `run`
    // change identity alone (e.g. the client becomes available after being
    // null); that must not cancel a request another effect, such as the
    // partner-turn effect, just started on the same client.
    const clearedJustNow = prevTypedRef.current !== "" && !t;
    prevTypedRef.current = t;
    if (!t) {
      if (clearedJustNow) {
        client?.cancel();
        // The cancelled request may have left `status` stuck at "thinking"
        // (Task: stuck "Finding replies..."); resolve it now instead of
        // waiting for a response that will never come.
        dispatch({ type: "cancelled" });
        // The cancel may also have stopped the replies to their last line, and the ones on screen
        // were for your words: ask for their line again. Usually it's cached, so nothing is sent.
        // While they are still talking, the next request made as they talk does this instead.
        const s = stateRef.current;
        const said = s.turns.findLast((x) => x.speaker === "partner")?.text ?? "";
        if (said && !s.partnerPartial) void run("replies+reactions", "", said, "final");
      }
      return;
    }
    if (!memory) return;
    const local = memory.matchPhrases(t, 3).map((p) => ({ text: p.text, noteIds: [], source: "phrase" as const }));
    if (local.length) {
      dispatch({ type: "suggestions", replies: local, reactions: stateRef.current.reactions, done: false, hold: holdingRef.current() });
    }
    if (t.length < 2) return;
    const handle = setTimeout(() => {
      const said = stateRef.current.turns.findLast((x) => x.speaker === "partner")?.text ?? "";
      void run("replies", typed, said, "typed");
    }, debounceMs);
    return () => clearTimeout(handle);
  }, [typed, memory, client, run, dispatch, debounceMs]);

  // The place, partner or situation changed: refresh if there is something to reply to.
  const contextKey = `${state.placeId ?? ""}|${state.partnerId ?? ""}|${pack ?? ""}`;
  const firstContext = useRef(true);
  useEffect(() => {
    if (firstContext.current) {
      firstContext.current = false;
      return;
    }
    const s = stateRef.current;
    const said = s.turns.findLast((t) => t.speaker === "partner")?.text ?? "";
    if (said || s.typed.trim().length >= 2) void run(said ? "replies+reactions" : "replies", s.typed, said, "final");
  }, [contextKey, run]);

  return { replyService, pause };
}
