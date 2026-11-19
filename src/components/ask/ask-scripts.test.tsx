import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { encodeEvent } from "@/harness/agent/events";
import type { AgentEvent, AgentTurnRequest, ProposedAction } from "@/harness/agent/types";
import { ScanProvider } from "@/harness/input/use-scanning";
import { listScripts } from "@/harness/scripts/store";
import { MemoryStore } from "@/lib/memory/store";
import { memoryKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { forgetSettings } from "@/lib/settings";
import { ScriptEditor } from "../scripts/script-editor";
import { AgentHost, type AgentHostState } from "./agent-host";
import { AskScreen } from "./ask-screen";

/**
 * "Help me write what to tell my physio about my arm", through the Ask OnBeat screen: the helper
 * proposes a script, the card shows every line, Do it saves it, and it is listed under Scripts.
 */

const ndjson = (events: AgentEvent[]) => new Response(events.map(encodeEvent).join(""), { status: 200, headers: { "content-type": "application/x-ndjson" } });

const lines = ["I use this device to talk.", "My right arm is weaker at night.", "Can you write that down for me?"];
const args = { title: "Physio visit", lines };
const proposed: ProposedAction = {
  id: "c1",
  tool: "script.prepare",
  tier: "local",
  args,
  summary: 'Save the script "Physio visit" (3 lines) to your scripts.',
  preview: ["Physio visit", "", ...lines.map((l, i) => `${i + 1}. ${l}`)].join("\n"),
};

const bodies: AgentTurnRequest[] = [];
let replies: (() => Response)[] = [];
const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
  bodies.push(JSON.parse(String(init?.body)));
  const next = replies.shift();
  if (!next) throw new Error("no reply scripted");
  return next();
});

let kv: KeyValue;
const seeScripts = vi.fn();

function Harness() {
  const [state, setState] = useState<AgentHostState | null>(null);
  const [deps] = useState(() => ({
    fetchImpl: fetchImpl as unknown as typeof fetch,
    ability: async () => ({ summary: "Capacity: full.", mode: "full" as const, lowEnergy: false }),
    kv,
    online: () => true,
  }));
  const value = { profile: DEFAULT_ABILITY, mode: "full" as const, adaptation: adaptation("full", DEFAULT_ABILITY) };
  return (
    <CapacityProvider value={value}>
      <ScanProvider>
        <AgentHost profileId="p1" memory={() => MemoryStore.create()} offTheRecord={false} autoOpen announce={() => {}} onState={setState} deps={deps} ledgerKv={kv} />
        {state && <AskScreen session={state.session} onClose={() => {}} announce={() => {}} onSeeScripts={seeScripts} />}
      </ScanProvider>
    </CapacityProvider>
  );
}

beforeEach(() => {
  bodies.length = 0;
  seeScripts.mockClear();
  replies = [];
  fetchImpl.mockClear();
  kv = memoryKeyValue();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  localStorage.clear();
  forgetSettings();
});
afterEach(() => vi.restoreAllMocks());

describe("Ask OnBeat writes a script", () => {
  it("shows every line on the card, saves the script on Do it, and lists it under Scripts", async () => {
    replies = [
      () => ndjson([{ t: "needs_approval", action: proposed, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      () => ndjson([{ t: "client_tool", id: "c1", tool: "script.prepare", args }, { t: "stop", reason: "client_tool", steps: 1 }]),
      () => ndjson([{ t: "tool_result", id: "c1", ok: true, result: { saved: true } }, { t: "text", delta: "It is in your Scripts." }, { t: "stop", reason: "done" }]),
    ];
    render(<Harness />);
    await userEvent.type(await screen.findByLabelText("What do you need?"), "help me write what to tell my physio about my arm{Enter}");

    const card = await screen.findByRole("region", { name: "Needs your OK" });
    const preview = within(card).getByText(/1. I use this device to talk./);
    expect(preview).toHaveTextContent("Physio visit");
    lines.forEach((line, i) => expect(preview).toHaveTextContent(`${i + 1}. ${line}`));
    expect(within(card).getByText(proposed.summary)).toBeVisible();
    // Nothing is saved until the person says yes.
    expect(await listScripts("p1", kv)).toEqual([]);

    await userEvent.click(within(card).getByRole("button", { name: "Do it" }));
    await waitFor(async () => expect(await listScripts("p1", kv)).toHaveLength(1));
    expect((await listScripts("p1", kv))[0]).toMatchObject({ title: "Physio visit", steps: lines, aiDrafted: true });
    expect(await screen.findByText("It is in your Scripts.")).toBeVisible();

    // And it is there under Scripts, ready to run.
    render(<ScriptEditor profileId="p1" kv={kv} onRun={() => {}} onClose={() => {}} announce={() => {}} />);
    expect(await screen.findByRole("button", { name: "Run Physio visit" })).toBeVisible();
    expect(screen.getByText("3 steps")).toBeVisible();
  });

  it("offers See your scripts on the saved script receipt", async () => {
    replies = [
      () => ndjson([{ t: "needs_approval", action: proposed, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      () => ndjson([{ t: "client_tool", id: "c1", tool: "script.prepare", args }, { t: "stop", reason: "client_tool", steps: 1 }]),
      () => ndjson([{ t: "tool_result", id: "c1", ok: true, result: { saved: true } }, { t: "receipt", actionId: "c1", tool: "script.prepare", summary: proposed.summary, at: 1 }, { t: "stop", reason: "done" }]),
    ];
    render(<Harness />);
    await userEvent.type(await screen.findByLabelText("What do you need?"), "help me write what to tell my physio{Enter}");
    await userEvent.click(await within(await screen.findByRole("region", { name: "Needs your OK" })).findByRole("button", { name: "Do it" }));
    const receipt = await screen.findByRole("region", { name: "Done" });
    await userEvent.click(within(receipt).getByRole("button", { name: "See your scripts" }));
    expect(seeScripts).toHaveBeenCalledTimes(1);
  });

  it("saves nothing when the person says Don't", async () => {
    replies = [
      () => ndjson([{ t: "needs_approval", action: proposed, token: "tok" }, { t: "stop", reason: "needs_approval", steps: 1 }]),
      () => ndjson([{ t: "tool_result", id: "c1", ok: false, error: "The person didn't approve this, so nothing was done." }, { t: "stop", reason: "done" }]),
    ];
    render(<Harness />);
    await userEvent.type(await screen.findByLabelText("What do you need?"), "help me write what to tell my physio{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Don't" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(await listScripts("p1", kv)).toEqual([]);
  });
});
