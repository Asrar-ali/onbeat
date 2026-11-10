import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeEvent } from "@/harness/agent/events";
import type { AgentEvent, AgentTurnRequest, ProposedAction } from "@/harness/agent/types";
import { LIMIT_MESSAGES } from "@/lib/limit-messages";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { MemoryStore } from "@/lib/memory/store";
import { useAgentSession, type AgentSessionDeps } from "./agent-client";

function ndjson(events: AgentEvent[]): Response {
  return new Response(events.map(encodeEvent).join(""), { status: 200, headers: { "content-type": "application/x-ndjson" } });
}

const bodies: AgentTurnRequest[] = [];
let replies: (() => Promise<Response>)[] = [];
const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
  bodies.push(JSON.parse(String(init?.body)));
  const next = replies.shift();
  if (!next) throw new Error("no reply scripted");
  return next();
});

async function deps(): Promise<AgentSessionDeps> {
  const memory = await MemoryStore.create();
  await memory.upsertNote({ id: "n1", kind: "routine", text: "Physio with Priya on Tuesdays.", entities: ["Priya"], updatedAt: 1 });
  return {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    memory: async () => memory,
    ability: async () => ({ summary: "Capacity: full. No limits declared.", mode: "full", lowEnergy: false }),
    kv: memoryKeyValue(),
    online: () => true,
  };
}

beforeEach(() => {
  bodies.length = 0;
  replies = [];
  fetchImpl.mockClear();
});
afterEach(() => vi.restoreAllMocks());

const action: ProposedAction = { id: "c9", tool: "handoff.share", args: { kind: "share", title: "Q", text: "Can I walk further?" }, tier: "external", summary: 'Share "Q" from your device.', preview: "Title: Q\n\nCan I walk further?" };

describe("useAgentSession", () => {
  it("runs notes.search against the profile's memory and sends the result back", async () => {
    replies = [
      async () => ndjson([{ t: "client_tool", id: "c1", tool: "notes.search", args: { query: "physio" } }, { t: "stop", reason: "client_tool" }]),
      async () => ndjson([{ t: "tool_result", id: "c1", ok: true, result: [] }, { t: "text", delta: "Your physio is Priya." }, { t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Who is my physio?"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).toBe("idle"));

    expect(bodies[0].messages).toEqual([{ role: "user", content: "Who is my physio?" }]);
    expect(bodies[0].notes).toEqual([{ id: "n1", kind: "routine", text: "Physio with Priya on Tuesdays." }]);
    expect(bodies[0].policy).toEqual({ read: "auto", draft: "auto", local: "ask" });
    expect(bodies[1].sessionId).toBe(bodies[0].sessionId);
    expect(bodies[1].clientResults).toEqual([{ id: "c1", ok: true, result: [{ id: "n1", kind: "routine", text: "Physio with Priya on Tuesdays." }] }]);
    expect(bodies[1].messages.at(-1)).toEqual({ role: "tool", toolCallId: "c1", content: JSON.stringify({ tool: "notes.search", args: { query: "physio" } }) });
    expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "done" });
  });

  it("marks untrusted text so the server wraps it", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const hook = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(hook.result.current.status).toBe("idle"));
    act(() => hook.result.current.send("Dear patient, call us.", { untrusted: true }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(bodies[0].messages).toEqual([{ role: "user", content: "Dear patient, call us.", untrusted: true, source: "document" }]);
  });

  it("sends the person's request before the document, in one turn", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const hook = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(hook.result.current.status).toBe("idle"));
    act(() => hook.result.current.send("Dear patient, call us.", { untrusted: true, instruction: "Read this letter to me." }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(bodies[0].messages).toEqual([
      { role: "user", content: "Read this letter to me." },
      { role: "user", content: "Dear patient, call us.", untrusted: true, source: "document" },
    ]);
  });

  it("waits for approval, then sends the grant with the action it was for", async () => {
    replies = [
      async () => ndjson([{ t: "text", delta: "Ready." }, { t: "needs_approval", action, token: "tok" }, { t: "stop", reason: "needs_approval" }]),
      async () => ndjson([{ t: "tool_result", id: "c9", ok: true, result: { kind: "share", title: "Q", text: "Can I walk further?" } }, { t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Share my question"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    act(() => result.current.approve(action, "tok"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].approvals).toEqual([{ actionId: "c9", token: "tok" }]);
    expect(bodies[1].messages.slice(-2)).toEqual([
      { role: "assistant", content: "Ready." },
      { role: "tool", toolCallId: "c9", content: JSON.stringify({ tool: "handoff.share", args: action.args }) },
    ]);
    await waitFor(() => expect(result.current.status).toBe("idle"));
  });

  it("sends a turn with no grant when the person says no", async () => {
    replies = [
      async () => ndjson([{ t: "needs_approval", action, token: "tok" }, { t: "stop", reason: "needs_approval" }]),
      async () => ndjson([{ t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Share it"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    act(() => result.current.deny("c9"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].approvals).toEqual([]);
  });

  it("stop() aborts the request and clears pending approvals", async () => {
    let signal: AbortSignal | undefined;
    replies = [
      async () => ndjson([{ t: "needs_approval", action, token: "tok" }, { t: "stop", reason: "needs_approval" }]),
      () =>
        new Promise<Response>((_, reject) => {
          signal = fetchImpl.mock.calls.at(-1)?.[1]?.signal ?? undefined;
          signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
      async () => ndjson([{ t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Share it"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));

    act(() => result.current.stop());
    expect(result.current.status).toBe("idle");
    // A late "yes" to the dropped card does nothing.
    act(() => result.current.approve(action, "tok"));
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    act(() => result.current.send("Something else"));
    await waitFor(() => expect(result.current.status).toBe("running"));
    act(() => result.current.stop());
    expect(signal?.aborted).toBe(true);
    expect(result.current.status).toBe("idle");
    expect(bodies[1].approvals).toEqual([]);

    act(() => result.current.send("Again"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    expect(bodies[2].approvals).toEqual([]);
  });

  it("says offline when the device is offline or the request can't be made", async () => {
    const d = await deps();
    let online = false;
    const { result } = renderHook(() => useAgentSession("p1", { ...d, online: () => online }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Hello"));
    expect(result.current.status).toBe("offline");
    expect(fetchImpl).not.toHaveBeenCalled();

    online = true;
    replies = [async () => Promise.reject(new TypeError("Failed to fetch"))];
    act(() => result.current.send("Hello"));
    await waitFor(() => expect(result.current.status).toBe("offline"));
  });

  it("keeps the person's yes when the network drops, and sends it with the next try", async () => {
    replies = [
      async () => ndjson([{ t: "needs_approval", action, token: "tok" }, { t: "stop", reason: "needs_approval" }]),
      async () => Promise.reject(new TypeError("Failed to fetch")),
      async () => ndjson([{ t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Share it"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    act(() => result.current.approve(action, "tok"));
    await waitFor(() => expect(result.current.status).toBe("offline"));
    act(() => result.current.send("Try again"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    expect(bodies[2].approvals).toEqual([{ actionId: "c9", token: "tok" }]);
  });

  it("stops going back on its own after 8 steps in total, and starts counting again on a new message", async () => {
    // A server whose model always asks for notes.search, and reports the steps it was told plus one.
    let n = 0;
    const loop = async () => {
      const steps = (bodies.at(-1)?.continuation?.steps ?? 0) + 1;
      return ndjson([{ t: "client_tool", id: `c${++n}`, tool: "notes.search", args: { query: "physio" } }, { t: "stop", reason: "client_tool", steps }]);
    };
    replies = Array.from({ length: 30 }, () => loop);
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Who is my physio?"));
    await waitFor(() => expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "max_steps" }));
    expect(fetchImpl).toHaveBeenCalledTimes(8);
    expect(bodies.map((b) => b.continuation?.steps ?? 0)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(result.current.status).toBe("idle");

    act(() => result.current.send("Again"));
    await waitFor(() => expect(fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(9));
    expect(bodies[8].continuation).toBeUndefined();
    act(() => result.current.stop());
  });

  it("counts a step for every round trip even if the server reports fewer", async () => {
    let n = 0;
    replies = Array.from({ length: 30 }, () => async () => ndjson([{ t: "client_tool", id: `c${++n}`, tool: "notes.search", args: { query: "x" } }, { t: "stop", reason: "client_tool", steps: 0 }]));
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Loop"));
    await waitFor(() => expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "max_steps" }));
    expect(fetchImpl).toHaveBeenCalledTimes(8);
  });

  it("cuts a message over 16,000 characters, and says so for a document", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }]), async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("a".repeat(20_000), { untrusted: true }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(bodies[0].messages[0].content).toBe(`${"a".repeat(16_000)}\n[…cut: the rest was too long]`);
    act(() => result.current.send("b".repeat(20_000)));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].messages.at(-1)!.content).toBe("b".repeat(16_000));
  });

  it("clear() forgets the kept conversation and any pending approval", async () => {
    replies = [
      async () => ndjson([{ t: "needs_approval", action, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      async () => ndjson([{ t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Share it"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    await waitFor(async () => expect(await d.kv.get("agent-session:p1")).toBeDefined());

    act(() => result.current.clear());
    expect(result.current.events).toEqual([]);
    expect(result.current.status).toBe("idle");
    await waitFor(async () => expect(await d.kv.get("agent-session:p1")).toBeUndefined());
    act(() => result.current.approve(action, "tok"));
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    act(() => result.current.send("New start"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].messages).toEqual([{ role: "user", content: "New start" }]);
    expect(bodies[1].sessionId).not.toBe(bodies[0].sessionId);
  });

  it("keeps the conversation for the profile across a remount", async () => {
    replies = [async () => ndjson([{ t: "text", delta: "Hi." }, { t: "stop", reason: "done" }])];
    const d = await deps();
    const first = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(first.result.current.status).toBe("idle"));
    act(() => first.result.current.send("Hello"));
    await waitFor(() => expect(first.result.current.events.at(-1)).toEqual({ t: "stop", reason: "done" }));
    first.unmount();
    const again = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(again.result.current.events.length).toBe(3));
    expect(again.result.current.events[0]).toEqual({ t: "user", text: "Hello" });
  });

  it("records what the person sent as events, and sends context first as untrusted data in the same turn", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("What should I say?", { context: [{ text: "Them: Pay me now.", source: "partner" }] }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(bodies[0].messages).toEqual([
      { role: "user", content: "Them: Pay me now.", untrusted: true, source: "partner" },
      { role: "user", content: "What should I say?" },
    ]);
    expect(result.current.events[0]).toEqual({ t: "user", text: "What should I say?", withContext: true });
  });

  it("writes nothing to the device, and loads nothing, while shouldPersist says no; what was said then is never kept", async () => {
    replies = [
      async () => ndjson([{ t: "text", delta: "One." }, { t: "stop", reason: "done" }]),
      async () => ndjson([{ t: "text", delta: "Two." }, { t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const kept = { v: 1, sessionId: "s", messages: [], events: [{ t: "user", text: "Earlier" }] };
    await d.kv.set("agent-session:p1", kept);
    const set = vi.spyOn(d.kv, "set");
    let keeping = false;
    const { result } = renderHook(() => useAgentSession("p1", { ...d, shouldPersist: () => keeping }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(result.current.events).toEqual([]);
    act(() => result.current.send("Off the record"));
    await waitFor(() => expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "done" }));
    // Back on the record: this conversation still stays off the device, even for what is said next.
    keeping = true;
    act(() => result.current.send("Now on the record"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(set).not.toHaveBeenCalled();
    expect(await d.kv.get("agent-session:p1")).toEqual(kept);

    // A fresh conversation is kept again.
    replies = [async () => ndjson([{ t: "stop", reason: "done" }])];
    act(() => result.current.clear());
    act(() => result.current.send("New"));
    await waitFor(() => expect(set).toHaveBeenCalled());
  });

  it("keeps a conversation off the device when the reply arrives off the record, though it was sent on the record", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    replies = [
      async () => {
        await gate;
        return ndjson([{ t: "text", delta: "Hi." }, { t: "stop", reason: "done" }]);
      },
    ];
    const d = await deps();
    const set = vi.spyOn(d.kv, "set");
    let keeping = true;
    const { result } = renderHook(() => useAgentSession("p1", { ...d, shouldPersist: () => keeping }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Hello"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    keeping = false;
    release();
    await waitFor(() => expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "done" }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    // On the record again: what was sent and answered off the record is still not written.
    keeping = true;
    replies = [async () => ndjson([{ t: "text", delta: "Again." }, { t: "stop", reason: "done" }])];
    act(() => result.current.send("Once more"));
    await waitFor(() => expect(result.current.events.at(-2)).toEqual({ t: "text", delta: "Again." }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    await new Promise((r) => setTimeout(r, 30));
    expect(set).not.toHaveBeenCalled();
  });

  it("tells the caller which tool the browser ran, and what came of it", async () => {
    replies = [
      async () => ndjson([{ t: "client_tool", id: "c1", tool: "phrase.save", args: { text: "Thank you." } }, { t: "stop", reason: "client_tool", steps: 1 }]),
      async () => ndjson([{ t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const onClientTool = vi.fn();
    const { result } = renderHook(() => useAgentSession("p1", { ...d, onClientTool }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Save it"));
    await waitFor(() => expect(onClientTool).toHaveBeenCalledWith("phrase.save", { id: "c1", ok: true, result: { saved: true } }));
  });

  it("sends an untrusted line with its source", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }]), async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Take your pills at noon.", { untrusted: true, source: "partner" }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("A page of text", { untrusted: true }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[0].messages).toEqual([{ role: "user", content: "Take your pills at noon.", untrusted: true, source: "partner" }]);
    expect(bodies[1].messages.at(-1)).toEqual({ role: "user", content: "A page of text", untrusted: true, source: "document" });
    expect(result.current.events[0]).toEqual({ t: "user", text: "Take your pills at noon.", untrusted: true });
  });

  it("hands the person's own messages to onEnd when the session ends, never a document's", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }]), async () => ndjson([{ t: "stop", reason: "done" }]), async () => ndjson([{ t: "stop", reason: "done" }])];
    const onEnd = vi.fn();
    const d = { ...(await deps()), onEnd };
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("My shoulder aches at night."));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Dear patient, take 500 mg.", { untrusted: true }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("It started two weeks ago."));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(onEnd).not.toHaveBeenCalled();
    act(() => result.current.clear());
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith([
      { speaker: "user", text: "My shoulder aches at night." },
      { speaker: "user", text: "It started two weeks ago." },
    ]);
  });

  it("says nothing to onEnd in private mode", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }])];
    const onEnd = vi.fn();
    const d = { ...(await deps()), onEnd, privateMode: true };
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("My shoulder aches at night."));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.clear());
    expect(onEnd).not.toHaveBeenCalled();
  });
});

describe("useAgentSession: a request that takes too long, and the lines the person kept (UX-08, UX-09)", () => {
  it("gives up after the time limit with a plain message, and asks nothing more of the server", async () => {
    let aborted = false;
    replies = [
      () =>
        new Promise<Response>((_, reject) => {
          const signal = (fetchImpl.mock.calls.at(-1)?.[1] as RequestInit | undefined)?.signal;
          signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", { ...d, timeoutMs: 50 }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("physio tomorrow arm worse night"));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(aborted).toBe(true);
    expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "error", message: "This is taking too long. Try again, or type fewer words." });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("takes back a message nothing came back for, so sending it again doesn't repeat it (review minor)", async () => {
    replies = [() => new Promise<Response>(() => {}), async () => ndjson([{ t: "text", delta: "Okay." }, { t: "stop", reason: "done" }])];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", { ...d, timeoutMs: 50 }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("physio tomorrow"));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.events.some((e) => e.t === "user")).toBe(false);
    act(() => result.current.send("physio tomorrow"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].messages.filter((m) => m.role === "user")).toEqual([{ role: "user", content: "physio tomorrow" }]);
  });

  it("sends the person's saved words as their own, but not in private mode (round 3)", async () => {
    replies = [async () => ndjson([{ t: "stop", reason: "done" }]), async () => ndjson([{ t: "stop", reason: "done" }])];
    const d = await deps();
    const ownWords = async () => ["I need help. Call Maria."];
    const open = renderHook(() => useAgentSession("p1", { ...d, ownWords }));
    await waitFor(() => expect(open.result.current.status).toBe("idle"));
    act(() => open.result.current.send("help"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(bodies[0].ownWords).toEqual(["I need help. Call Maria."]);
    const quiet = renderHook(() => useAgentSession("p2", { ...d, ownWords, privateMode: true }));
    await waitFor(() => expect(quiet.result.current.status).toBe("idle"));
    act(() => quiet.result.current.send("help"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodies[1].ownWords).toBeUndefined();
  });

  it("sends the kept lines with the yes, and records what the browser was really given to save", async () => {
    const script: ProposedAction = { id: "c1", tool: "script.prepare", tier: "local", args: { title: "Physio", lines: ["My arm is worse at night.", "My arm pain is worse at night."] }, summary: "s", preview: "p" };
    replies = [
      async () => ndjson([{ t: "needs_approval", action: script, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      async () => ndjson([{ t: "client_tool", id: "c1", tool: "script.prepare", args: { title: "Physio", lines: ["My arm is worse at night."] } }, { t: "stop", reason: "client_tool", steps: 1 }]),
      async () => ndjson([{ t: "text", delta: "Done." }, { t: "stop", reason: "done" }]),
    ];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("physio tomorrow arm worse night"));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    act(() => result.current.approve(script, "tok", [{ i: 0 }]));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    expect(bodies[1].approvals).toEqual([{ actionId: "c1", token: "tok", kept: [{ i: 0 }] }]);
    const record = bodies[2].messages.find((m) => m.role === "tool" && m.toolCallId === "c1");
    expect(JSON.parse(record!.content).args).toEqual({ title: "Physio", lines: ["My arm is worse at night."] });
  });
});

describe("useAgentSession: refusals say what the shared texts say (limit-messages)", () => {
  const refuse = (status: number, error: string) => async () => new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });
  it.each([
    [429, "daily_cap", LIMIT_MESSAGES.daily_cap],
    [429, "rate_limited", LIMIT_MESSAGES.rate_limited],
    [503, "paused", LIMIT_MESSAGES.paused],
  ])("%i %s", async (status, error, message) => {
    replies = [refuse(status, error)];
    const d = await deps();
    const { result } = renderHook(() => useAgentSession("p1", d));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("physio tomorrow"));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.events.at(-1)).toEqual({ t: "stop", reason: "error", message });
  });
});
