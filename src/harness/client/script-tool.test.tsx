import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeEvent } from "@/harness/agent/events";
import type { AgentEvent, AgentTurnRequest, ProposedAction } from "@/harness/agent/types";
import { listScripts } from "@/harness/scripts/store";
import { MemoryStore } from "@/lib/memory/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { runClientTool } from "./client-tools";
import { useAgentSession, type AgentSessionDeps } from "./agent-client";

const ndjson = (events: AgentEvent[]) => new Response(events.map(encodeEvent).join(""), { status: 200, headers: { "content-type": "application/x-ndjson" } });

const args = { title: "Physio", lines: ["I use this device to talk.", "My arm is weaker at night.", "Can you write that down for me?"] };
const proposed: ProposedAction = {
  id: "c1",
  tool: "script.prepare",
  args,
  tier: "local",
  summary: 'Save the script "Physio" (3 lines) to your scripts.',
  preview: "Physio\n\n1. I use this device to talk.\n2. My arm is weaker at night.\n3. Can you write that down for me?",
};

const bodies: AgentTurnRequest[] = [];
let replies: (() => Response)[] = [];
const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
  bodies.push(JSON.parse(String(init?.body)));
  const next = replies.shift();
  if (!next) throw new Error("no reply scripted");
  return next();
});

beforeEach(() => {
  bodies.length = 0;
  replies = [];
  fetchImpl.mockClear();
});

describe("script.prepare in the browser", () => {
  it("asks first, then saves the script to the profile and tells the helper it is saved", async () => {
    const kv = memoryKeyValue();
    const deps: AgentSessionDeps = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      memory: async () => MemoryStore.create(),
      ability: async () => ({ summary: "Capacity: full.", mode: "full", lowEnergy: false }),
      kv,
      online: () => true,
      pack: "physio",
    };
    replies = [
      () => ndjson([{ t: "needs_approval", action: proposed, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      () => ndjson([{ t: "client_tool", id: "c1", tool: "script.prepare", args }, { t: "stop", reason: "client_tool", steps: 1 }]),
      () => ndjson([{ t: "tool_result", id: "c1", ok: true, result: { saved: true } }, { t: "text", delta: "Your script is saved." }, { t: "stop", reason: "done" }]),
    ];
    const { result } = renderHook(() => useAgentSession("p1", deps));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.send("Help me write what to tell my physio about my arm."));
    await waitFor(() => expect(result.current.status).toBe("waiting_approval"));
    // Nothing is saved until the person says yes.
    expect(await listScripts("p1", kv)).toEqual([]);

    act(() => result.current.approve(proposed, "tok"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.status).toBe("idle"));

    const saved = await listScripts("p1", kv);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ title: "Physio", steps: args.lines, pack: "physio", aiDrafted: true });
    expect(bodies[2].clientResults).toEqual([{ id: "c1", ok: true, result: { saved: true, id: saved[0].id } }]);
  });
});

describe("runClientTool script.prepare", () => {
  it("refuses details that don't fit and saves nothing", async () => {
    const kv = memoryKeyValue();
    const out = await runClientTool("c1", "script.prepare", { title: "", lines: [] }, await MemoryStore.create(), { profileId: "p1", kv });
    expect(out).toMatchObject({ id: "c1", ok: false });
    expect(await listScripts("p1", kv)).toEqual([]);
  });

  it("says plainly when the script could not be saved", async () => {
    const kv = memoryKeyValue();
    kv.get = async () => {
      throw new Error("storage is full");
    };
    const out = await runClientTool("c1", "script.prepare", args, await MemoryStore.create(), { profileId: "p1", kv });
    expect(out).toEqual({ id: "c1", ok: false, result: "That didn't work on this device." });
  });
});
