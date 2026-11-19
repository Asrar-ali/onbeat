import { act, renderHook } from "@testing-library/react";
import { useReducer, type Dispatch } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "@/lib/memory/store";
import { SuggestSkippedError, SuggestUnavailableError, type SuggestClient, type SuggestInput, type SuggestUpdate } from "@/lib/suggest/client";
import { conversationReducer, initialConversation, PAUSED_NOTICE, type ConversationAction, type ConversationState } from "./reducer";
import { useSuggestions } from "./use-suggestions";

function fakeClient(fixed: SuggestUpdate | Error, next?: () => SuggestUpdate | Error) {
  const calls: SuggestInput[] = [];
  const client = {
    calls,
    cancel: vi.fn(),
    request: vi.fn(async (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) => {
      calls.push(input);
      const result = next ? next() : fixed;
      if (result instanceof Error) throw result;
      onUpdate(result);
      return result;
    }),
  };
  return client as unknown as SuggestClient & { calls: SuggestInput[] };
}

const done: SuggestUpdate = { replies: [{ text: "Large, please.", noteIds: [], source: "model" }], reactions: [], done: true };

async function setup(client: SuggestClient, pack?: string) {
  const memory = await MemoryStore.create();
  await memory.replaceAll([], [{ id: "p", text: "My usual, please.", context: { timeOfDay: "morning" }, timesUsed: 3, lastUsed: 1 }]);
  return renderHook(() => {
    const [state, dispatch] = useReducer(conversationReducer, initialConversation);
    const { replyService } = useSuggestions({ client, memory, state, dispatch, isHolding: () => false, debounceMs: 300, pack });
    return { state, dispatch, replyService };
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useSuggestions", () => {
  it("asks in the situation the person picked", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client, "pharmacy");
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    expect(client.calls[0]).toMatchObject({ situation: "pharmacy" });
  });

  it("asks again when the situation changes and there is something to answer", async () => {
    const client = fakeClient(done);
    const memory = await MemoryStore.create();
    const { result, rerender } = renderHook(
      ({ pack }: { pack?: string }) => {
        const [state, dispatch] = useReducer(conversationReducer, initialConversation);
        useSuggestions({ client, memory, state, dispatch, isHolding: () => false, pack });
        return { dispatch, state };
      },
      { initialProps: {} as { pack?: string } },
    );
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    const before = client.calls.length;
    rerender({ pack: "cafe" });
    await act(async () => {});
    expect(client.calls.length).toBe(before + 1);
    expect(client.calls.at(-1)).toMatchObject({ situation: "cafe", partnerSaid: "What size?" });
  });
  it("asks for replies and reactions right after the partner speaks", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    expect(client.calls[0]).toMatchObject({ mode: "replies+reactions", partnerSaid: "What size?" });
    expect(result.current.state.replies[0].text).toBe("Large, please.");
  });

  it("sends what was said before the line being answered", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    const texts = (i: number) => client.calls[i].history?.map((t) => `${t.speaker}: ${t.text}`);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Morning!", at: 1 }));
    await act(async () => result.current.dispatch({ type: "speakStart", id: "2", text: "Morning, Sam.", at: 2 }));
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "3", text: "What size?", at: 3 }));
    expect(texts(1)).toEqual(["partner: Morning!", "user: Morning, Sam."]);
    // While they speak a new line, the whole thread came before it.
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Or a small one" }));
    expect(client.calls.at(-1)).toMatchObject({ priority: "speculative", partnerSaid: "Or a small one" });
    expect(texts(client.calls.length - 1)).toEqual(["partner: Morning!", "user: Morning, Sam.", "partner: What size?"]);
  });

  it("also sends your own lines said after their line", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    await act(async () => result.current.dispatch({ type: "speakStart", id: "2", text: "Large.", at: 2 }));
    await act(async () => result.current.dispatch({ type: "typed", text: "and a muffin" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(client.calls.at(-1)).toMatchObject({ priority: "typed", partnerSaid: "What size?" });
    expect(client.calls.at(-1)?.history?.map((t) => `${t.speaker}: ${t.text}`)).toEqual(["user: Large."]);
  });

  describe("when their line becomes a health question after replies were asked for", () => {
    const fine: SuggestUpdate = { replies: [{ text: "No, I'm fine.", noteIds: [], source: "model" }], reactions: [], done: true };
    const shownTexts = (state: ConversationState) => state.replies.map((r) => r.text);

    it("rewrites the replies of a request kept from 'Are you in' when the line ends 'Are you in pain?'", async () => {
      let answer: (() => void) | undefined;
      const client = {
        calls: [] as SuggestInput[],
        cancel: vi.fn(),
        request: vi.fn(
          (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
            new Promise<SuggestUpdate | null>((resolve) => {
              client.calls.push(input);
              answer = () => {
                onUpdate(fine);
                resolve(fine);
              };
            }),
        ),
      };
      const { result } = await setup(client as unknown as SuggestClient);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Are you in" }));
      await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Are you in pain?", at: 1 }));
      // Kept: only one word was missing.
      expect(client.calls.map((c) => c.partnerSaid)).toEqual(["Are you in"]);
      await act(async () => answer?.());
      expect(shownTexts(result.current.state)).toEqual(["One moment, let me type that."]);
    });

    it("doesn't judge replies to their next, ordinary line by the health question before it", async () => {
      const tea: SuggestUpdate = { replies: [{ text: "A tea, please.", noteIds: [], source: "model" }], reactions: [], done: true };
      const client = fakeClient(tea, () => tea);
      const { result } = await setup(client);
      vi.setSystemTime(1_000);
      await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Are you in any pain?", at: 1 }));
      expect(shownTexts(result.current.state)).toEqual(["One moment, let me type that."]);
      // More than REPLY_STEADY_MS later, so the new replies aren't held back.
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Okay, what would you like to drink" }));
      expect(client.calls.at(-1)).toMatchObject({ priority: "speculative" });
      expect(shownTexts(result.current.state)).toEqual(["A tea, please."]);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Okay, what would you like to drink today" }));
      expect(shownTexts(result.current.state)).toEqual(["A tea, please."]);
    });

    it("keeps a reply its cited note backs when the line grows, using the note texts carried with it, and holds one an ALS note does not back", async () => {
      const backed: SuggestUpdate = {
        replies: [{ text: "Some, yes.", noteIds: ["legs"], noteTexts: { legs: "I get pain in my legs at night" }, source: "model" }],
        reactions: [],
        done: true,
      };
      const als: SuggestUpdate = {
        replies: [{ text: "No, I'm fine.", noteIds: ["als"], noteTexts: { als: "I have ALS" }, source: "model" }],
        reactions: [],
        done: true,
      };
      for (const [update, expected] of [[backed, "Some, yes."], [als, "One moment, let me type that."]] as const) {
        const { result } = await setup(fakeClient(update, () => update));
        vi.setSystemTime(10_000);
        await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Are you in" }));
        expect(shownTexts(result.current.state)).toEqual([update.replies[0].text]);
        await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Are you in any pain" }));
        expect(shownTexts(result.current.state)).toEqual([expected]);
      }
    });

    it("rewrites replies already on screen as the line grows into one", async () => {
      const client = fakeClient(fine, () => fine);
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Are you in" }));
      expect(shownTexts(result.current.state)).toEqual(["No, I'm fine."]);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Are you in any pain" }));
      expect(shownTexts(result.current.state)).toEqual(["One moment, let me type that."]);
    });
  });

  it("records when the replies on screen were asked for", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    vi.setSystemTime(42_000);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    expect(result.current.state.repliesAskedAt).toBe(42_000);
  });

  it("shows phrase matches immediately and asks the model after the debounce", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "typed", text: "my us" }));
    expect(result.current.state.replies.map((r) => r.source)).toEqual(["phrase"]);
    expect(client.calls).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(client.calls[0]).toMatchObject({ mode: "replies", typed: "my us" });
  });

  it("does not ask the model for a single character", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "typed", text: "m" }));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(client.calls).toHaveLength(0);
  });

  it("pauses when the service is unavailable", async () => {
    const client = fakeClient(new SuggestUnavailableError("HTTP 503"));
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Hi", at: 1 }));
    expect(result.current.state.status).toBe("paused");
  });

  it("recovers by pausing instead of leaving an unhandled rejection on an unexpected error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = fakeClient(new Error("boom"));
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Hi", at: 1 }));
    expect(result.current.state.status).toBe("paused");
    spy.mockRestore();
  });

  it("cancels an in-flight typed request when the typed text is cleared", async () => {
    const calls: SuggestInput[] = [];
    let respond: (() => void) | null = null;
    let cancelled = false;
    const client = {
      calls,
      cancel: vi.fn(() => {
        cancelled = true;
      }),
      request: vi.fn(
        (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
          new Promise<SuggestUpdate | null>((resolve) => {
            calls.push(input);
            cancelled = false;
            respond = () => {
              if (cancelled) {
                resolve(null);
                return;
              }
              const result: SuggestUpdate = { replies: [{ text: "late", noteIds: [], source: "model" }], reactions: [], done: true };
              onUpdate(result);
              resolve(result);
            };
          }),
      ),
    } as unknown as SuggestClient & { calls: SuggestInput[] };

    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "typed", text: "my us" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(client.calls).toHaveLength(1);

    await act(async () => result.current.dispatch({ type: "typed", text: "" }));
    expect(client.cancel).toHaveBeenCalled();

    await act(async () => {
      respond?.();
    });
    expect(result.current.state.replies.some((r) => r.text === "late")).toBe(false);
  });

  it("still shows replies to their line when you speak what you typed while those replies were on their way", async () => {
    // Each request waits until answered; a cancel drops every one still waiting, as the real client does.
    const waiting: { input: SuggestInput; answer: () => void }[] = [];
    const client = {
      calls: [] as SuggestInput[],
      cancel: vi.fn(() => {
        for (const w of waiting.splice(0)) w.answer = () => {};
      }),
      request: vi.fn(
        (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
          new Promise<SuggestUpdate | null>((resolve) => {
            client.calls.push(input);
            const entry = {
              input,
              answer: () => {
                const u: SuggestUpdate = { replies: [{ text: `For ${input.partnerSaid} / ${input.typed}`, noteIds: [], source: "model" }], reactions: [], done: true };
                onUpdate(u);
                resolve(u);
              },
            };
            waiting.push(entry);
          }),
      ),
    };

    const { result } = await setup(client as unknown as SuggestClient);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    expect(client.calls).toHaveLength(1);

    // You type and speak before the replies to their line arrive.
    await act(async () => result.current.dispatch({ type: "typed", text: "Large" }));
    await act(async () => result.current.dispatch({ type: "speakStart", id: "2", text: "Large", at: 2 }));

    // Asked again for their line, with nothing typed, and that answer is shown.
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1]).toMatchObject({ mode: "replies+reactions", partnerSaid: "What size?", typed: "" });
    await act(async () => {
      for (const w of waiting.splice(0)) w.answer();
    });
    expect(result.current.state.replies.map((r) => r.text)).toEqual(["For What size? / "]);
  });

  it("returns to idle instead of staying stuck thinking when the typed text is cleared mid-request", async () => {
    const calls: SuggestInput[] = [];
    let resolveRequest: (() => void) | null = null;
    const client = {
      calls,
      cancel: vi.fn(),
      request: vi.fn(
        (input: SuggestInput) =>
          new Promise<SuggestUpdate | null>((resolve) => {
            calls.push(input);
            resolveRequest = () => resolve(null);
          }),
      ),
    } as unknown as SuggestClient & { calls: SuggestInput[] };

    const { result } = await setup(client);
    // "zz" has no matching phrase, so status goes to "thinking" while the
    // model request is outstanding, instead of resolving instantly from a
    // local phrase match.
    await act(async () => result.current.dispatch({ type: "typed", text: "zz" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.state.status).toBe("thinking");

    await act(async () => result.current.dispatch({ type: "typed", text: "" }));
    expect(client.cancel).toHaveBeenCalled();
    expect(result.current.state.status).toBe("idle");

    await act(async () => {
      resolveRequest?.();
    });
  });

  it("does not cancel a just-started partner-turn request when the client becomes available", async () => {
    const memory = await MemoryStore.create();
    const partnerReply: SuggestUpdate = { replies: [{ text: "Sure, here.", noteIds: [], source: "model" }], reactions: [], done: true };
    const client = fakeClient(partnerReply);

    const { result, rerender } = renderHook(
      ({ client: c }: { client: SuggestClient | null }) => {
        const [state, dispatch] = useReducer(conversationReducer, initialConversation);
        useSuggestions({ client: c, memory, state, dispatch, isHolding: () => false, debounceMs: 300 });
        return { state, dispatch };
      },
      { initialProps: { client: null as SuggestClient | null } },
    );

    // The partner speaks while there is no client yet (e.g. still loading).
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size?", at: 1 }));
    expect(client.calls).toHaveLength(0);

    // The client becomes available with typed text still empty. This also
    // changes `run`'s identity, which used to make the typing effect cancel
    // the partner-turn request the partner effect starts in the same commit.
    await act(async () => rerender({ client }));

    expect(client.calls.length).toBeGreaterThanOrEqual(1);
    expect(client.cancel).not.toHaveBeenCalled();
    expect(result.current.state.replies[0]?.text).toBe("Sure, here.");
  });

  it("retries a typed request after the budget wait, without pausing suggestions", async () => {
    const calls: SuggestInput[] = [];
    let first = true;
    const client = {
      cancel: vi.fn(),
      clearCache: vi.fn(),
      request: vi.fn(async (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) => {
        calls.push(input);
        if (first) {
          first = false;
          throw new SuggestSkippedError(1000);
        }
        onUpdate(done);
        return done;
      }),
    } as unknown as SuggestClient;
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "typed", text: "zz" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ priority: "typed" });
    expect(result.current.state.status).not.toBe("paused");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ mode: "replies", typed: "zz", priority: "typed" });
    expect(result.current.state.replies[0].text).toBe("Large, please.");
  });

  it("asks while the partner is still talking, at most every 5 s after 3 new words", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What" }));
    expect(client.calls).toHaveLength(0);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
    expect(client.calls[0]).toMatchObject({ mode: "replies+reactions", partnerSaid: "What size would", priority: "speculative" });
    vi.setSystemTime(12_600);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today" }));
    expect(client.calls).toHaveLength(1);
    vi.setSystemTime(15_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today then" }));
    expect(client.calls).toHaveLength(2);
  });

  describe("while the partner is still talking", () => {
    /** Answers each request with a reply naming its number. */
    function countingClient() {
      let n = 0;
      return fakeClient({ replies: [], reactions: [], done: true }, () => {
        n++;
        return { replies: [{ text: `Reply ${n}.`, noteIds: [], source: "model" }], reactions: [], done: true };
      });
    }
    const shown = (state: ConversationState) => state.replies.map((r) => r.text);

    /** Replies from the user's typing, shown at `at` while the partner is still talking. */
    async function typeAt(result: { current: { dispatch: Dispatch<ConversationAction> } }, at: number) {
      vi.setSystemTime(at);
      await act(async () => result.current.dispatch({ type: "typed", text: "yes pl" }));
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
    }

    it("keeps replies on screen for at least 5 s, even when the next request is due", async () => {
      const client = countingClient();
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
      await typeAt(result, 13_000);
      expect(shown(result.current.state)).toEqual(["Reply 2."]);
      vi.setSystemTime(15_100);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today" }));
      expect(client.calls).toHaveLength(3);
      expect(shown(result.current.state)).toEqual(["Reply 2."]);
    });

    it("shows the newest replies when the turn ends without a final request", async () => {
      const client = countingClient();
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
      await typeAt(result, 13_000);
      vi.setSystemTime(15_100);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today" }));
      await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size would you like today?", at: 1 }));
      expect(client.calls).toHaveLength(3);
      expect(shown(result.current.state)).toEqual(["Reply 3."]);
    });
  });

  it("skips the final request when the speculative one already answered the same words", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like" }));
    expect(client.calls).toHaveLength(1);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size would you like?", at: 1 }));
    expect(client.calls).toHaveLength(1);
    expect(result.current.state.partnerPartial).toBe("");
  });

  describe("when the turn ends while a request made as they talked is on its way", () => {
    /** Answers each request only when told to, with a reply naming the words it was asked about. */
    function waitingClient() {
      const waiting: (() => void)[] = [];
      const calls: SuggestInput[] = [];
      const client = {
        calls,
        answerAll: () => waiting.splice(0).forEach((answer) => answer()),
        cancel: vi.fn(),
        request: vi.fn(
          (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
            new Promise<SuggestUpdate | null>((resolve) => {
              calls.push(input);
              waiting.push(() => {
                const u: SuggestUpdate = { replies: [{ text: `For ${input.partnerSaid}`, noteIds: [], source: "model" }], reactions: [], done: true };
                onUpdate(u);
                resolve(u);
              });
            }),
        ),
      };
      return client as typeof client & SuggestClient;
    }

    it("keeps it when the finished line adds at most 3 words", async () => {
      const client = waitingClient();
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you" }));
      await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size would you like today, then?", at: 1 }));
      expect(client.calls.map((c) => c.priority)).toEqual(["speculative"]);
      await act(async () => client.answerAll());
      expect(result.current.state.replies.map((r) => r.text)).toEqual(["For What size would you"]);
    });

    it("asks with the whole line when it adds 4 words or more", async () => {
      const client = waitingClient();
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you" }));
      await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size would you like for it today?", at: 1 }));
      expect(client.calls.map((c) => [c.priority, c.partnerSaid])).toEqual([
        ["speculative", "What size would you"],
        ["final", "What size would you like for it today?"],
      ]);
    });
  });

  it("sends a final request when the turn ended with new words", async () => {
    const client = fakeClient(done);
    const { result } = await setup(client);
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What size would you like?", at: 1 }));
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1]).toMatchObject({ partnerSaid: "What size would you like?", priority: "final" });
  });

  describe("when the partner carries a line on after a pause", () => {
    const heard = (id: string, text: string, startedAt: number, endedAt: number) =>
      ({ type: "partnerSaid", id, text, at: endedAt, heard: { startedAt, endedAt }, join: true }) as const;

    it("asks with the whole line while they talk, and again with the whole line when the piece ends", async () => {
      const client = fakeClient(done);
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch(heard("1", "So the physio", 8_000, 9_000)));
      expect(client.calls).toHaveLength(1);
      // Only one new word: too soon to ask.
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "moved", startedAt: 10_500, join: true }));
      expect(client.calls).toHaveLength(1);
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "moved to Thursdays", startedAt: 10_500, join: true }));
      expect(client.calls[1]).toMatchObject({ partnerSaid: "So the physio moved to Thursdays", priority: "speculative" });
      await act(async () => result.current.dispatch(heard("2", "moved to Thursdays, is that OK?", 10_500, 13_000)));
      expect(result.current.state.turns).toHaveLength(1);
      expect(client.calls).toHaveLength(3);
      expect(client.calls[2]).toMatchObject({ partnerSaid: "So the physio moved to Thursdays, is that OK?", priority: "final" });
    });

    it("asks again when a piece with no live caption grows the line", async () => {
      const client = fakeClient(done);
      const { result } = await setup(client);
      await act(async () => result.current.dispatch(heard("1", "So the physio", 8_000, 9_000)));
      await act(async () => result.current.dispatch(heard("2", "moved.", 10_000, 10_400)));
      expect(client.calls.map((c) => [c.partnerSaid, c.priority])).toEqual([
        ["So the physio", "final"],
        ["So the physio moved.", "final"],
      ]);
    });

    it("skips the final request when the speculative one already asked with the whole grown line", async () => {
      const client = fakeClient(done);
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch(heard("1", "So the physio", 8_000, 9_000)));
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "moved to Thursdays", startedAt: 10_500, join: true }));
      await act(async () => result.current.dispatch(heard("2", "moved to Thursdays.", 10_500, 12_000)));
      expect(client.calls.map((c) => c.partnerSaid)).toEqual(["So the physio", "So the physio moved to Thursdays"]);
    });

    it("asks with only the new words when they don't carry the line on", async () => {
      const client = fakeClient(done);
      const { result } = await setup(client);
      vi.setSystemTime(10_000);
      await act(async () => result.current.dispatch(heard("1", "So the physio", 8_000, 9_000)));
      await act(async () => result.current.dispatch({ type: "partnerPartial", text: "Anything else today", startedAt: 12_500, join: true }));
      expect(client.calls[1]).toMatchObject({ partnerSaid: "Anything else today", priority: "speculative" });
    });
  });

  it("keeps the typed retry when a speculative request is skipped in the meantime", async () => {
    const calls: SuggestInput[] = [];
    let typedSkips = 1;
    const client = {
      cancel: vi.fn(),
      clearCache: vi.fn(),
      request: vi.fn(async (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) => {
        calls.push(input);
        if (input.priority === "speculative") throw new SuggestSkippedError(5000);
        if (input.priority === "typed" && typedSkips-- > 0) throw new SuggestSkippedError(1000);
        onUpdate(done);
        return done;
      }),
    } as unknown as SuggestClient;
    const { result } = await setup(client);
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "typed", text: "zz" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(calls.map((c) => c.priority)).toEqual(["typed"]);

    // The partner keeps talking; the budget skips the speculative request too.
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
    expect(calls.map((c) => c.priority)).toEqual(["typed", "speculative"]);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(calls.map((c) => c.priority)).toEqual(["typed", "speculative", "typed"]);
    expect(calls[2]).toMatchObject({ mode: "replies", typed: "zz" });
  });

  it("does not clear and re-announce the paused notice for each speculative attempt", async () => {
    const client = fakeClient(new SuggestUnavailableError("HTTP 503", 503));
    const memory = await MemoryStore.create();
    const notices: (string | null)[] = [];
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer((s: ConversationState, a: ConversationAction) => {
        const next = conversationReducer(s, a);
        notices.push(next.notice);
        return next;
      }, initialConversation);
      const { replyService } = useSuggestions({ client, memory, state, dispatch, isHolding: () => false, debounceMs: 300 });
      return { state, dispatch, replyService };
    });
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "Hi", at: 1 }));
    expect(result.current.state.notice).toBe(PAUSED_NOTICE);
    notices.length = 0;

    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
    // The attempt left the paused notice alone. It failed too, so replies are offline, whose notice replaces it once.
    expect(notices.slice(0, -1).every((n) => n === PAUSED_NOTICE)).toBe(true);
    expect(notices.at(-1)).toBeNull();
    expect(result.current.replyService).toBe("offline");
    // While offline, nothing is asked as they talk, so nothing changes on screen.
    notices.length = 0;
    vi.setSystemTime(15_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today" }));
    expect(client.calls.filter((c) => c.priority === "speculative")).toHaveLength(1);
    expect(notices.every((n) => n === null)).toBe(true);
    expect(result.current.state.status).toBe("paused");
  });

  describe("when replies keep failing", () => {
    const failing = () => new SuggestUnavailableError("HTTP 503", 503);
    const said = (id: string, text: string) => ({ type: "partnerSaid", id, text, at: Number(id) }) as const;
    const wait = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };

    it("goes offline after 2 failures and backs off 5/10/20/40/60 s", async () => {
      const client = fakeClient(failing());
      const { result } = await setup(client);
      await act(async () => result.current.dispatch(said("1", "Hi")));
      expect(result.current.replyService).toBe("ok");
      await act(async () => result.current.dispatch(said("2", "Are you there?")));
      expect(result.current.replyService).toBe("offline");
      expect(client.calls).toHaveLength(2);
      // A new line waits for the next retry instead of asking at once.
      await act(async () => result.current.dispatch(said("3", "Hello?")));
      expect(client.calls).toHaveLength(2);

      for (const ms of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
        const before = client.calls.length;
        await wait(ms - 1);
        expect(client.calls, `${ms} ms`).toHaveLength(before);
        await wait(1);
        expect(client.calls, `${ms} ms`).toHaveLength(before + 1);
        // Each retry asks for the newest line.
        expect(client.calls.at(-1)).toMatchObject({ partnerSaid: "Hello?", priority: "final" });
      }
      // Nothing spins: suggestions stay paused while offline.
      expect(result.current.state.status).toBe("paused");
      expect(result.current.replyService).toBe("offline");
    });

    it("goes offline at once when navigator.onLine is false", async () => {
      let online = false;
      const onLine = vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
      try {
        const client = fakeClient(done);
        const { result } = await setup(client);
        await act(async () => result.current.dispatch(said("1", "What size?")));
        expect(result.current.replyService).toBe("offline");
        expect(client.calls).toHaveLength(0);
        // Phrase matches keep working.
        await act(async () => result.current.dispatch({ type: "typed", text: "my us" }));
        expect(result.current.state.replies.map((r) => r.text)).toEqual(["My usual, please."]);
        await wait(300);
        expect(client.calls).toHaveLength(0);
        // Back online: asked again at once, with the latest words.
        online = true;
        await act(async () => {
          window.dispatchEvent(new Event("online"));
        });
        expect(client.calls).toHaveLength(1);
        expect(client.calls[0]).toMatchObject({ partnerSaid: "What size?", typed: "my us" });
        expect(result.current.replyService).toBe("ok");
      } finally {
        onLine.mockRestore();
      }
    });

    it("one success resets to ok", async () => {
      let fail = true;
      const client = fakeClient(done, () => (fail ? failing() : done));
      const { result } = await setup(client);
      await act(async () => result.current.dispatch(said("1", "Hi")));
      await act(async () => result.current.dispatch(said("2", "Hello?")));
      expect(result.current.replyService).toBe("offline");
      fail = false;
      await wait(5_000);
      expect(result.current.replyService).toBe("ok");
      expect(result.current.state.replies.map((r) => r.text)).toEqual(["Large, please."]);
      expect(result.current.state.status).toBe("ready");

      // Counting starts again: one failure is not enough, and the first retry is 5 s again.
      fail = true;
      await act(async () => result.current.dispatch(said("3", "Anything else?")));
      expect(result.current.replyService).toBe("ok");
      await act(async () => result.current.dispatch(said("4", "Anything else at all?")));
      expect(result.current.replyService).toBe("offline");
      const before = client.calls.length;
      await wait(4_999);
      expect(client.calls).toHaveLength(before);
      await wait(1);
      expect(client.calls).toHaveLength(before + 1);
    });

    it("doesn't count a refused request (such as a 400) as the service being down", async () => {
      const client = fakeClient(new SuggestUnavailableError("HTTP 400", 400));
      const { result } = await setup(client);
      await act(async () => result.current.dispatch(said("1", "Hi")));
      await act(async () => result.current.dispatch(said("2", "Hello?")));
      expect(result.current.replyService).toBe("ok");
      expect(result.current.state.status).toBe("paused");
    });
  });

  it("drops a skipped speculative request without retrying", async () => {
    const client = fakeClient(new SuggestSkippedError(1000));
    const { result } = await setup(client);
    vi.setSystemTime(10_000);
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would" }));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(client.calls).toHaveLength(1);
    expect(result.current.state.status).not.toBe("paused");
  });
});

describe("stale replies while new ones are made (UX-05)", () => {
  /** A client whose answers are released by hand, in order. */
  function slowClient() {
    const waiting: { input: SuggestInput; answer: (u: SuggestUpdate) => void }[] = [];
    const client = {
      cancel: vi.fn(),
      request: vi.fn(
        (input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
          new Promise<SuggestUpdate>((resolve) => {
            waiting.push({
              input,
              answer: (u) => {
                onUpdate(u);
                resolve(u);
              },
            });
          }),
      ),
    };
    return { client: client as unknown as SuggestClient, waiting };
  }
  const update = (text: string): SuggestUpdate => ({ replies: [{ text, noteIds: [], source: "model" }], reactions: [], done: true });

  it("dims the old replies the moment a new line arrives and undims them when the new ones land", async () => {
    const { client, waiting } = slowClient();
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "How are you today?", at: 1 }));
    await act(async () => waiting[0].answer(update("Fine, thanks.")));
    expect(result.current.state).toMatchObject({ stale: false, status: "ready" });
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "2", text: "Do you take any tablets?", at: 2 }));
    expect(result.current.state).toMatchObject({ stale: true, status: "thinking" });
    expect(result.current.state.replies[0].text).toBe("Fine, thanks.");
    await act(async () => waiting[1].answer(update("No tablets.")));
    expect(result.current.state).toMatchObject({ stale: false, status: "ready" });
    expect(result.current.state.replies[0].text).toBe("No tablets.");
  });

  it("an answer to an earlier line landing late does not bring the old replies back to life", async () => {
    const { client, waiting } = slowClient();
    const { result } = await setup(client);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "How are you today?", at: 1 }));
    await act(async () => waiting[0].answer(update("Fine, thanks.")));
    await act(async () => result.current.dispatch({ type: "typed", text: "wa" }));
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(waiting).toHaveLength(2);
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "2", text: "Do you take any tablets?", at: 2 }));
    expect(waiting).toHaveLength(3);
    await act(async () => waiting[1].answer(update("Old late answer.")));
    expect(result.current.state.stale).toBe(true);
    expect(result.current.state.replies[0].text).not.toBe("Old late answer.");
  });
});

describe("questions answered from the notes (UX-06)", () => {
  it("answers a date of birth question at once with the model stubbed to hang", async () => {
    const hanging = { cancel: vi.fn(), request: vi.fn(() => new Promise<SuggestUpdate>(() => {})) } as unknown as SuggestClient;
    const memory = await MemoryStore.create();
    await memory.replaceAll([{ id: "me", kind: "about-me", text: "My birthday is March 2nd, 1960.", entities: [], updatedAt: 1 }], []);
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(conversationReducer, initialConversation);
      useSuggestions({ client: hanging, memory, state, dispatch, isHolding: () => false });
      return { state, dispatch };
    });
    const t0 = performance.now();
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "What is your date of birth?", at: 1 }));
    expect(performance.now() - t0).toBeLessThan(200);
    expect(result.current.state.replies.map((r) => r.text)).toEqual(["My date of birth is March 2nd, 1960.", "Let me type that."]);
    expect(result.current.state).toMatchObject({ stale: false, status: "ready" });
    expect(hanging.request).not.toHaveBeenCalled();
  });
});

describe("a late set for an earlier question (fix round 1)", () => {
  it("is cancelled and ignored once a question answered from the notes is on screen", async () => {
    const waiting: ((u: SuggestUpdate) => void)[] = [];
    const cancel = vi.fn();
    const client = {
      cancel,
      request: vi.fn(
        (_input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) =>
          new Promise<SuggestUpdate>((resolve) => {
            waiting.push((u) => {
              onUpdate(u);
              resolve(u);
            });
          }),
      ),
    } as unknown as SuggestClient;
    const memory = await MemoryStore.create();
    await memory.replaceAll([{ id: "me", kind: "about-me", text: "My birthday is March 2nd, 1960.", entities: [], updatedAt: 1 }], []);
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(conversationReducer, initialConversation);
      useSuggestions({ client, memory, state, dispatch, isHolding: () => false });
      return { state, dispatch };
    });
    // Question one is still being answered by the model...
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "1", text: "How was the drive over?", at: 1 }));
    expect(waiting).toHaveLength(1);
    // ...when the next question arrives and is answered at once from the notes.
    await act(async () => result.current.dispatch({ type: "partnerSaid", id: "2", text: "What is your date of birth?", at: 2 }));
    expect(cancel).toHaveBeenCalled();
    expect(result.current.state.replies[0]).toMatchObject({ text: "My date of birth is March 2nd, 1960.", source: "notes" });
    // The first answer lands late: it must not replace the local one.
    await act(async () => waiting[0]({ replies: [{ text: "It was fine.", noteIds: [], source: "model" }], reactions: [], done: true }));
    expect(result.current.state.replies[0].text).toBe("My date of birth is March 2nd, 1960.");
  });
});

describe("when the model's limit is reached", () => {
  const said = (id: string, text: string) => ({ type: "partnerSaid", id, text, at: Number(id) }) as const;
  const wait = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };
  async function setupWithPause(client: SuggestClient) {
    const memory = await MemoryStore.create();
    return renderHook(() => {
      const [state, dispatch] = useReducer(conversationReducer, initialConversation);
      const { replyService, pause } = useSuggestions({ client, memory, state, dispatch, isHolding: () => false, debounceMs: 300 });
      return { state, dispatch, replyService, pause };
    });
  }

  it("pauses at the first failure for a day's limit, says why, and does not ask again for minutes", async () => {
    const client = fakeClient(new SuggestUnavailableError("HTTP 503", 503, { reason: "daily", retryAfterMs: 600_000 }));
    const { result } = await setupWithPause(client);
    await act(async () => result.current.dispatch(said("1", "Hi")));
    expect(result.current.replyService).toBe("offline");
    expect(result.current.pause).toEqual({ reason: "daily", retryAfterMs: 600_000 });
    expect(client.calls).toHaveLength(1);
    // Speaking as they talk asks nothing.
    await act(async () => result.current.dispatch({ type: "partnerPartial", text: "What size would you like today" }));
    expect(client.calls).toHaveLength(1);
    await wait(9 * 60_000);
    expect(client.calls).toHaveLength(1);
    await wait(60_000);
    expect(client.calls).toHaveLength(2);
  });

  it("waits what a per-minute limit asks, and clears the reason when replies come back", async () => {
    let fail = true;
    const client = fakeClient(done, () => (fail ? new SuggestUnavailableError("HTTP 503", 503, { reason: "minute", retryAfterMs: 20_000 }) : done));
    const { result } = await setupWithPause(client);
    await act(async () => result.current.dispatch(said("1", "Hi")));
    expect(result.current.pause?.reason).toBe("minute");
    await wait(19_000);
    expect(client.calls).toHaveLength(1);
    fail = false;
    await wait(1_000);
    expect(client.calls).toHaveLength(2);
    expect(result.current.replyService).toBe("ok");
    expect(result.current.pause).toBeNull();
  });
});
