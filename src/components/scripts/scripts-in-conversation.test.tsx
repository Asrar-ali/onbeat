import "fake-indexeddb/auto";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSettings, setOffTheRecord } from "@/lib/settings";

const h = vi.hoisted(() => {
  type Listener = (v: unknown) => void;
  const hearingListeners: Record<string, Set<Listener>> = {
    status: new Set(),
    progress: new Set(),
    level: new Set(),
    speechStart: new Set(),
    partial: new Set(),
    pause: new Set(),
    turnEnd: new Set(),
    turnRevised: new Set(),
  };
  const hearing = {
    status: "off",
    on(event: string, cb: Listener) {
      hearingListeners[event].add(cb);
      return () => hearingListeners[event].delete(cb);
    },
    start: async () => {},
    stop: () => {},
    pause: () => {},
    resume: () => {},
    mute: () => {},
    unmute: () => {},
  };
  const spoken: string[] = [];
  const voice = {
    mode: "basic" as const,
    source: "waking" as const,
    capped: false,
    on: () => () => {},
    load: () => {},
    prepare: () => {},
    prepareReply: () => {},
    prepareReplies: () => {},
    speak: async (text: string) => void spoken.push(text),
    sample: async () => {},
    stop: () => {},
  };
  const hear = (event: string, v: unknown) => {
    for (const cb of hearingListeners[event]) cb(v);
  };
  const opened: { registry: import("@/lib/profiles/registry").ProfileRegistry | null } = { registry: null };
  return { hearing, hear, voice, spoken, opened };
});

vi.mock("@/lib/voice/browser", () => ({
  getBrowserVoice: () => h.voice,
  setCurrentVoice: () => {},
  noteVoiceActivity: () => {},
  setHearingOn: () => {},
}));
vi.mock("@/lib/hearing/browser", () => ({ getBrowserHearing: () => h.hearing }));
vi.mock("@/lib/llm-warm", () => ({ warmLanguageModel: () => {} }));
vi.mock("@/lib/memory/browser", async () => {
  const { MemoryStore } = await import("@/lib/memory/store");
  const { ProfileRegistry } = await import("@/lib/profiles/registry");
  const { memoryKeyValue } = await import("@/lib/profiles/kv");
  return {
    getBrowserRegistry: async () => (h.opened.registry = await ProfileRegistry.open(memoryKeyValue())),
    openProfileMemory: (reg: import("@/lib/profiles/registry").ProfileRegistry, id: string) => MemoryStore.create({ persist: reg.persistFor(id) }),
    openDemoMemory: async () => MemoryStore.create(),
  };
});
vi.mock("@/lib/suggest/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/suggest/client")>();
  class FakeSuggestClient {
    cancel() {}
    clearCache() {}
    async request() {
      return null;
    }
  }
  return { ...actual, SuggestClient: FakeSuggestClient };
});

import { readLedger } from "@/harness/ledger/ledger";
import { listScripts, saveScript } from "@/harness/scripts/store";
import { idbKeyValue } from "@/lib/profiles/kv";
import { ConversationScreen } from "../conversation-screen";

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("onbeat:privacy-asked", "yes");
  forgetSettings();
  sessionStorage.clear();
  h.spoken.length = 0;
});

async function setUpPriya() {
  render(<ConversationScreen />);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("What's your name?"), "Priya{Enter}");
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: /^Skip/ }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Skip" }));
  await user.click(screen.getByRole("button", { name: "Finish" }));
  await screen.findByRole("heading", { name: "Replies" });
  return user;
}

async function theySay(text: string) {
  act(() => h.hear("turnEnd", { text, startedAt: 1, endedAt: 2 }));
}

describe("scripts in the conversation", () => {
  it("writes a script from the menu, runs it one step at a time, and goes back to it after an interruption", async () => {
    const user = await setUpPriya();

    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Scripts" }));
    await user.click(await screen.findByRole("button", { name: "New script" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Physio");
    await user.type(screen.getByRole("textbox", { name: "Step 1" }), "I use this device to talk.");
    await user.click(screen.getByRole("button", { name: "Add step" }));
    await user.type(screen.getByRole("textbox", { name: "Step 2" }), "My arm is weaker at night.");
    await user.click(screen.getByRole("button", { name: "Save script" }));
    await user.click(await screen.findByRole("button", { name: "Run Physio" }));

    // The step is big and the conversation is out of the way.
    expect(await screen.findByText("I use this device to talk.")).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Replies" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Say it" }));
    expect(h.spoken).toEqual(["I use this device to talk."]);
    expect(screen.getByText("2 of 2")).toBeInTheDocument();

    // They speak: the replies come back, and the script waits at step 2.
    await theySay("Where does it hurt?");
    expect(await screen.findByRole("heading", { name: "Replies" })).toBeVisible();
    expect(screen.getByText(/paused at step 2 of 2/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Say it" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Back to my script" }));
    expect(screen.getByText("My arm is weaker at night.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Say it" }));
    expect(h.spoken).toEqual(["I use this device to talk.", "My arm is weaker at night."]);
    expect(await screen.findByText("That's all of it.")).toBeInTheDocument();

    const profileId = h.opened.registry!.active()!.id;
    await waitFor(async () => expect((await readLedger(profileId, idbKeyValue())).filter((e) => e.how === "script")).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "Replies" })).toBeVisible();
  }, 30_000);

  it("starts from the first step when a script is edited and run again", async () => {
    const user = await setUpPriya();
    const profileId = h.opened.registry!.active()!.id;
    await saveScript(profileId, { title: "Physio", steps: ["one", "two", "three"] }, idbKeyValue());
    const open = async () => {
      await user.click(screen.getByRole("button", { name: "Priya" }));
      await user.click(screen.getByRole("button", { name: "Scripts" }));
    };
    await open();
    await user.click(await screen.findByRole("button", { name: "Run Physio" }));
    await user.click(await screen.findByRole("button", { name: /^Skip/ }));
    await user.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(screen.getByText("3 of 3")).toBeInTheDocument();

    // Back to the editor (the script is still open), cut it down to one step, run it again.
    await theySay("Hello?");
    await user.click(screen.getByRole("button", { name: "Back to my script" }));
    await open();
    await user.click(await screen.findByRole("button", { name: "Edit Physio" }));
    await user.click(screen.getByRole("button", { name: "Remove step 3" }));
    await user.click(screen.getByRole("button", { name: "Remove step 2" }));
    await user.click(screen.getByRole("button", { name: "Save script" }));
    await user.click(await screen.findByRole("button", { name: "Run Physio" }));
    expect(await screen.findByText("1 of 1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Say it" }));
    expect(h.spoken).toEqual(["one"]);
  }, 30_000);

  it("keeps no ledger entry for a step said while off the record", async () => {
    const user = await setUpPriya();
    const profileId = h.opened.registry!.active()!.id;
    await saveScript(profileId, { title: "Quiet", steps: ["one", "two"] }, idbKeyValue());
    act(() => setOffTheRecord(true));
    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Scripts" }));
    await user.click(await screen.findByRole("button", { name: "Run Quiet" }));
    await user.click(await screen.findByRole("button", { name: "Say it" }));
    expect(h.spoken).toEqual(["one"]);
    await new Promise((r) => setTimeout(r, 50));
    expect((await readLedger(profileId, idbKeyValue())).filter((e) => e.how === "script")).toEqual([]);
  }, 30_000);

  it("does not offer Scripts in a demo, where nothing is kept", async () => {
    render(<ConversationScreen />);
    await userEvent.click(await screen.findByRole("button", { name: "Try a demo first" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Maya/ }));
    await screen.findByRole("heading", { name: "Replies" });
    await userEvent.click(screen.getByRole("button", { name: "Demo: Maya" }));
    expect(screen.queryByRole("button", { name: "Scripts" })).toBeNull();
  });

  it("shows a script saved earlier, with no network", async () => {
    const user = await setUpPriya();
    const profileId = h.opened.registry!.active()!.id;
    await saveScript(profileId, { title: "Pharmacy", steps: ["I need a refill."] }, idbKeyValue());
    expect(await listScripts(profileId, idbKeyValue())).toHaveLength(1);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Scripts" }));
    await user.click(await screen.findByRole("button", { name: "Run Pharmacy" }));
    await user.click(await screen.findByRole("button", { name: "Say it" }));
    expect(h.spoken).toEqual(["I need a refill."]);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }, 30_000);
});

