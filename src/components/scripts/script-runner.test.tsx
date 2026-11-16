import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adaptation, capacityMode } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { ScanContext, type ScanApi, type ScanEntry } from "@/harness/input/scan-context";
import { hashText, readLedger, setKeepMyWords } from "@/harness/ledger/ledger";
import type { Script } from "@/harness/scripts/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { ScriptRunner } from "./script-runner";

const script: Script = {
  id: "s1",
  title: "Physio",
  steps: ["I use this device to talk.", "My arm is weaker at night.", "Can you write that down for me?"],
  updatedAt: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Props = React.ComponentProps<typeof ScriptRunner>;

function setup(over: Partial<Props> = {}, wrap: (ui: React.ReactElement) => React.ReactElement = (ui) => ui) {
  const kv = memoryKeyValue();
  const onSay = vi.fn((_text: string, said?: () => void) => {
    said?.();
    return true;
  });
  const onClose = vi.fn();
  const onStop = vi.fn();
  const onStepping = vi.fn();
  const announce = vi.fn();
  const mode = capacityMode({ profile: DEFAULT_ABILITY });
  const value = { profile: DEFAULT_ABILITY, mode, adaptation: adaptation(mode, DEFAULT_ABILITY) };
  const ui = (props: Partial<Props>) =>
    wrap(
      <CapacityProvider value={value}>
        <ScriptRunner
          script={script}
          profileId="p1"
          kv={kv}
          onSay={onSay}
          onClose={onClose}
          onStop={onStop}
          onStepping={onStepping}
          announce={announce}
          speaking={false}
          partnerLineId={null}
          {...over}
          {...props}
        />
      </CapacityProvider>,
    );
  const view = render(ui({}));
  return { kv, onSay, onClose, onStop, onStepping, announce, user: userEvent.setup(), rerender: (props: Partial<Props>) => view.rerender(ui(props)) };
}

const button = (name: string) => screen.getByRole("button", { name });

describe("ScriptRunner", () => {
  it("shows one step big, with Say it, Skip and Back, and how far along it is", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Physio" })).toBeInTheDocument();
    expect(screen.getByText("I use this device to talk.")).toBeInTheDocument();
    expect(screen.queryByText("My arm is weaker at night.")).toBeNull();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(button("Say it")).toBeEnabled();
    expect(button("Skip")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("says the step with one tap and moves on to the next", async () => {
    const { user, onSay, announce } = setup();
    await user.click(button("Say it"));
    expect(onSay).toHaveBeenCalledWith("I use this device to talk.", expect.any(Function));
    expect(screen.getByText("My arm is weaker at night.")).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(announce).toHaveBeenCalledWith(expect.stringContaining("2 of 3"));
    expect(button("Back")).toBeEnabled();
  });

  it("logs each step said in the ledger as a script line, with a hash of the words", async () => {
    const { user, kv } = setup();
    await user.click(button("Say it"));
    await user.click(button("Say it"));
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(2));
    const entries = await readLedger("p1", kv);
    expect(entries[0]).toMatchObject({ kind: "spoken", how: "script", aiDrafted: false, textHash: await hashText("I use this device to talk.") });
    expect(entries[1]).toMatchObject({ how: "script", textHash: await hashText("My arm is weaker at night.") });
    // Words are kept only when the person has turned that on.
    expect(entries[0].text).toBeUndefined();
  });

  it("logs a step only once it was said: a step the device could not play is not in the ledger", async () => {
    const { user, kv, onSay } = setup();
    onSay.mockImplementation(() => true);
    await user.click(button("Say it"));
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("keeps the words in the ledger when the person has asked for that", async () => {
    const kv = memoryKeyValue();
    await setKeepMyWords("p1", true, kv);
    const { user } = setup({ kv });
    await user.click(button("Say it"));
    await waitFor(async () => expect((await readLedger("p1", kv))[0]?.text).toBe("I use this device to talk."));
  });

  it("says in the ledger when the helper wrote the script", async () => {
    const { user, kv } = setup({ script: { ...script, aiDrafted: true } });
    await user.click(button("Say it"));
    await waitFor(async () => expect((await readLedger("p1", kv))[0]).toMatchObject({ how: "script", aiDrafted: true }));
  });

  it("keeps no record while off the record, but still says the step and moves on", async () => {
    const { user, onSay, kv } = setup({ record: false });
    await user.click(button("Say it"));
    expect(onSay).toHaveBeenCalledWith("I use this device to talk.", expect.any(Function));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("does not move on or log anything when the step could not be said", async () => {
    const { user, onSay, kv, announce } = setup();
    onSay.mockReturnValue(false);
    await user.click(button("Say it"));
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(announce).toHaveBeenCalledWith("Couldn't say that. Try again.");
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("skips a step without saying it, and goes back to one", async () => {
    const { user, onSay, kv } = setup();
    await user.click(button("Skip"));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(onSay).not.toHaveBeenCalled();
    await user.click(button("Back"));
    expect(screen.getByText("I use this device to talk.")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("finishes after the last step, and can start again", async () => {
    const { user, onClose } = setup();
    await user.click(button("Skip"));
    await user.click(button("Skip"));
    await user.click(button("Say it"));
    expect(screen.getByText("That's all of it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Say it" })).toBeNull();
    await user.click(button("Start again"));
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await user.click(button("Skip"));
    await user.click(button("Skip"));
    await user.click(button("Skip"));
    await user.click(button("Done"));
    expect(onClose).toHaveBeenCalled();
  });

  it("never shows or says a step the script no longer has", async () => {
    const { user, onSay, rerender } = setup();
    await user.click(button("Skip"));
    await user.click(button("Skip"));
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    rerender({ script: { ...script, steps: [script.steps[0]], updatedAt: 2 } });
    expect(screen.getByText("1 of 1")).toBeInTheDocument();
    expect(screen.getByText("I use this device to talk.")).toBeInTheDocument();
    await user.click(button("Say it"));
    expect(onSay).toHaveBeenCalledWith("I use this device to talk.", expect.any(Function));
  });

  it("stops the script on request", async () => {
    const { user, onClose } = setup();
    await user.click(button("Stop script"));
    expect(onClose).toHaveBeenCalled();
  });

  it("pauses when the other person speaks, and Back to my script resumes at the same step", async () => {
    const { user, rerender, onStepping, onSay } = setup({ partnerLineId: "t0" });
    await user.click(button("Say it"));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(onStepping).toHaveBeenLastCalledWith(true);

    // A new line from them: the step goes away and the conversation's replies are the way on.
    rerender({ partnerLineId: "t1" });
    expect(screen.queryByText("My arm is weaker at night.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Say it" })).toBeNull();
    expect(screen.getByText(/paused at step 2 of 3/i)).toBeInTheDocument();
    expect(onStepping).toHaveBeenLastCalledWith(false);

    await user.click(button("Back to my script"));
    expect(screen.getByText("My arm is weaker at night.")).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(onStepping).toHaveBeenLastCalledWith(true);
    await user.click(button("Say it"));
    expect(onSay).toHaveBeenLastCalledWith("My arm is weaker at night.", expect.any(Function));
  });

  it("is not paused by a line that was already there when the script began", () => {
    setup({ partnerLineId: "t0" });
    expect(screen.getByRole("button", { name: "Say it" })).toBeInTheDocument();
  });

  it("is paused by a first line when nobody had spoken yet", async () => {
    function Host() {
      const [id, setId] = useState<string | null>(null);
      return (
        <>
          <button onClick={() => setId("t1")}>they speak</button>
          <ScriptRunner script={script} profileId="p1" kv={memoryKeyValue()} onSay={() => true} onClose={() => {}} onStop={() => {}} announce={() => {}} speaking={false} partnerLineId={id} />
        </>
      );
    }
    render(<Host />);
    expect(screen.getByRole("button", { name: "Say it" })).toBeInTheDocument();
    await userEvent.setup().click(button("they speak"));
    expect(screen.getByRole("button", { name: "Back to my script" })).toBeInTheDocument();
  });

  it("keeps the step from being said twice by a double tap: Say it waits while speaking, and Stop is there", async () => {
    const { user, onStop } = setup({ speaking: true });
    expect(button("Say it")).toBeDisabled();
    await user.click(button("Stop"));
    expect(onStop).toHaveBeenCalled();
  });

  it("runs with no network at all", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetchSpy);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { user, onSay, kv } = setup();
    await user.click(button("Say it"));
    await user.click(button("Skip"));
    await user.click(button("Back"));
    expect(onSay).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("registers its controls for switch scanning and dwell, and sizes them for the person", async () => {
    const registered: ScanEntry[] = [];
    const api: ScanApi = {
      register: (e) => {
        registered.push(e);
        return () => {};
      },
      has: () => false,
      active: true,
      targetPx: 72,
    };
    const { rerender } = setup({ partnerLineId: "t0" }, (ui) => <ScanContext.Provider value={api}>{ui}</ScanContext.Provider>);
    await waitFor(() => expect(registered.length).toBeGreaterThan(0));
    const names = registered.map((e) => e.el.getAttribute("aria-label") ?? e.el.textContent);
    expect(names).toEqual(["Say it", "Skip", "Stop script"]);
    expect(registered.every((e) => e.group === "cards")).toBe(true);
    // Say it comes first, so one press does the usual thing.
    expect(registered.map((e) => e.order)).toEqual([0, 1, 3]);
    expect(button("Say it").style.minHeight).toBe("96px");

    registered.length = 0;
    rerender({ partnerLineId: "t1" });
    await waitFor(() => expect(registered.length).toBeGreaterThan(0));
    expect(registered.map((e) => e.el.textContent)).toEqual(["Back to my script", "Stop script"]);
  });
});
