import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetCaptionService } from "@/lib/hearing/caption-service";
import { setAnnouncerGapForTests } from "@/components/announcer";
import { encodeEvent } from "@/harness/agent/events";
import type { AgentEvent } from "@/harness/agent/types";
import * as forgetSession from "@/harness/client/forget-session";
import { LearningSession } from "@/lib/learning/session";
import { HearingEngine } from "@/lib/hearing/engine";
import * as browserMemory from "@/lib/memory/browser";
import { MemoryStore } from "@/lib/memory/store";
import { forgetSettings, setBuzz, setOffTheRecord } from "@/lib/settings";
import type { SuggestInput, SuggestUpdate } from "@/lib/suggest/client";
import type { Reply } from "@/lib/types";
import { DEFAULT_VOICE } from "@/lib/voice/choices";

const h = vi.hoisted(() => {
  type Listener = (v: unknown) => void;
  const listeners: Record<string, Set<Listener>> = {
    start: new Set(),
    audioStart: new Set(),
    end: new Set(),
    sampleStart: new Set(),
    sampleEnd: new Set(),
    mode: new Set(),
    progress: new Set(),
    waiting: new Set(),
    fallback: new Set(),
    source: new Set(),
    backup: new Set(),
  };
  const voice = {
    mode: "basic" as const,
    source: "waking" as const,
    capped: false,
    on(event: string, cb: Listener) {
      listeners[event].add(cb);
      return () => listeners[event].delete(cb);
    },
    load: () => {},
    prepare: () => {},
    prepareReply: (() => {}) as (text: string) => void,
    prepareReplies: (() => {}) as (texts: string[]) => void,
    speak: async (text: string) => {
      for (const cb of listeners.start) cb(text);
      for (const cb of listeners.audioStart) cb(text);
    },
    sample: async (text: string) => {
      for (const cb of listeners.sampleStart) cb(text);
    },
    stop: () => {},
  };
  const setCurrentVoice = vi.fn();
  /** What the screen told the voice about what the user is doing (see keep-warm). */
  const noteVoiceActivity = vi.fn();
  const setHearingOn = vi.fn();
  const emit = (event: string, v: unknown) => {
    for (const cb of listeners[event]) cb(v);
  };
  const requests: { input: SuggestInput; onUpdate: (u: SuggestUpdate) => void }[] = [];
  /** What each SuggestClient was built with. */
  const clientDeps: { maxWords?: () => number | undefined }[] = [];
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
  const hear = (event: string, v: unknown) => {
    for (const cb of hearingListeners[event]) cb(v);
  };
  type LearnRequest = import("@/lib/learning/protocol").LearnRequest;
  type Proposal = import("@/lib/learning/protocol").Proposal;
  const learnBodies: LearnRequest[] = [];
  let learnAnswer: (body: LearnRequest) => Proposal[] = () => [];
  const setLearnAnswer = (f: (body: LearnRequest) => Proposal[]) => {
    learnAnswer = f;
  };
  const postLearn = async (body: LearnRequest) => {
    learnBodies.push(body);
    return { ok: true as const, proposals: learnAnswer(body) };
  };
  /** What the screen asked the measurement log to keep. */
  const logged: { type: string; at: number; index?: number | null; mode?: string }[] = [];
  /** True: a profile is first opened today, so the daily energy question waits. Otherwise it was opened long ago. */
  const firstDay = { today: false };
  /** True: the person's profile says they use a switch. */
  const ability = { switch: false };
  return { ability, firstDay, logged, voice, setCurrentVoice, noteVoiceActivity, setHearingOn, emit, requests, clientDeps, hearing, hear, learnBodies, setLearnAnswer, postLearn };
});

vi.mock("@/harness/ability/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/harness/ability/store")>()),
  loadAbility: async (...args: Parameters<typeof import("@/harness/ability/store").loadAbility>) => {
    const loaded = await (await importOriginal<typeof import("@/harness/ability/store")>()).loadAbility(...args);
    return h.ability.switch ? { ...loaded, input: "switch" as const } : loaded;
  },
  firstDay: async (_profileId: string, today: string) => (h.firstDay.today ? today : "2000-01-01"),
}));
vi.mock("@/lib/voice/browser", () => ({
  getBrowserVoice: () => h.voice,
  setCurrentVoice: h.setCurrentVoice,
  noteVoiceActivity: h.noteVoiceActivity,
  setHearingOn: h.setHearingOn,
}));
vi.mock("@/lib/metrics/log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/metrics/log")>()),
  logEvent: (e: (typeof h.logged)[number]) => void h.logged.push(e),
}));
vi.mock("@/lib/hearing/browser", () => ({ getBrowserHearing: () => h.hearing }));
vi.mock("@/lib/learning/client", () => ({ postLearnBatch: (body: import("@/lib/learning/protocol").LearnRequest) => h.postLearn(body) }));

vi.mock("@/lib/memory/browser", async () => {
  const { MemoryStore } = await import("@/lib/memory/store");
  const { ProfileRegistry } = await import("@/lib/profiles/registry");
  const { memoryKeyValue } = await import("@/lib/profiles/kv");
  return {
    // A fresh, empty browser for every render.
    getBrowserRegistry: () => ProfileRegistry.open(memoryKeyValue()),
    openProfileMemory: (reg: import("@/lib/profiles/registry").ProfileRegistry, id: string) => MemoryStore.create({ persist: reg.persistFor(id) }),
    openDemoMemory: async (p: { notes: never[]; phrases: never[] }) => {
      const store = await MemoryStore.create();
      await store.replaceAll(p.notes, p.phrases);
      return store;
    },
  };
});

vi.mock("@/lib/suggest/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/suggest/client")>();
  class FakeSuggestClient {
    // Mirrors the real client's generation counter: cancel() bumps it, so an
    // update for a request issued before the cancel is dropped when it
    // finally answers instead of applying to whatever is on screen now.
    private generation = 0;
    constructor(deps: { maxWords?: () => number | undefined }) {
      h.clientDeps.push(deps);
    }
    cancel() {
      this.generation++;
    }
    clearCache() {}
    async request(input: SuggestInput, onUpdate: (u: SuggestUpdate) => void) {
      const generation = this.generation;
      const guardedUpdate = (u: SuggestUpdate) => {
        if (generation === this.generation) onUpdate(u);
      };
      h.requests.push({ input, onUpdate: guardedUpdate });
      return null;
    }
  }
  return { ...actual, SuggestClient: FakeSuggestClient };
});

import { ConversationScreen } from "./conversation-screen";

const reply = (text: string): Reply => ({ text, noteIds: [], source: "model" });

/** Answer the latest suggestion request. */
function answer(...texts: string[]) {
  act(() => h.requests.at(-1)!.onUpdate({ replies: texts.map(reply), reactions: [], done: true }));
}

/** Answer the latest suggestion request with a reaction on offer. */
/** More phrases: the other floor lines are hidden (and out of a switch's scan) until it is pressed. */
const openFloor = () => user.click(screen.getByRole("button", { name: "More phrases" }));

function answerWithReaction(text: string) {
  act(() => h.requests.at(-1)!.onUpdate({ replies: [], reactions: [{ id: "r1", text }], done: true }));
}

async function partnerSays(text: string) {
  await user.click(screen.getByRole("button", { name: "They said" }));
  await user.type(screen.getByLabelText("What they said"), text);
  await user.click(screen.getByRole("button", { name: "Add" }));
}

async function startWithMaya() {
  render(<ConversationScreen />);
  await user.click(await screen.findByRole("button", { name: "Try a demo first" }));
  await user.click(await screen.findByRole("button", { name: /^Maya/ }));
  await screen.findByRole("heading", { name: "Replies" });
}

/** Goes through setup (already on screen) for `name`, choosing a male voice if asked. */
async function fillSetup(name: string, male = false) {
  await user.type(await screen.findByLabelText("What's your name?"), `${name}{Enter}`);
  await user.click(screen.getByRole("button", { name: "Next" }));
  // The abilities step is skipped: the defaults apply.
  await user.click(screen.getByRole("button", { name: /^Skip/ }));
  if (male) await user.click(screen.getByRole("radio", { name: "Male" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Skip" }));
  await user.click(screen.getByRole("button", { name: "Finish" }));
  await screen.findByRole("heading", { name: "Replies" });
}

async function setUpPriya() {
  render(<ConversationScreen />);
  await fillSetup("Priya");
}

/** Opens the profile menu and picks an item from it. */
async function fromMenu(profile: string, item: string | RegExp) {
  await user.click(screen.getByRole("button", { name: profile }));
  await user.click(screen.getByRole("button", { name: item }));
}

/** The page goes to the background, which sends any queued lines. */
function hidePage() {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
}

/**
 * What the browser has saved. The privacy question is already answered unless a test says otherwise,
 * so flows that press Listen don't meet the sheet.
 */
function saved(values: Record<string, string> = {}) {
  localStorage.clear();
  localStorage.setItem("onbeat:privacy-asked", "yes");
  for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
  forgetSettings();
}

/** What the browser has saved when the privacy question has not been answered yet. */
function asking(values: Record<string, string> = {}) {
  saved(values);
  localStorage.removeItem("onbeat:privacy-asked");
  forgetSettings();
}

/** Suggested notes are off until chosen: this is someone who has chosen them. */
/** No artificial delay between steps: a loaded machine otherwise spends the test timeout waiting on timers. */
const user = userEvent.setup({ delay: null });

const OPTED_INTO_NOTES = { "onbeat:learning": "on", "onbeat:learning-told": "yes" };

const liveRegion = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!;

beforeEach(() => {
  setAnnouncerGapForTests(50);
  saved();
  sessionStorage.clear();
  h.firstDay.today = false;
  h.ability.switch = false;
  h.requests.length = 0;
  h.clientDeps.length = 0;
  h.hearing.status = "off";
  h.voice.stop = vi.fn();
  h.setCurrentVoice.mockClear();
  h.noteVoiceActivity.mockClear();
  h.setHearingOn.mockClear();
  h.hearing.start = vi.fn(async () => {});
  h.hearing.stop = vi.fn();
  h.hearing.pause = vi.fn();
  h.hearing.resume = vi.fn();
  h.hearing.mute = vi.fn();
  h.hearing.unmute = vi.fn();
  h.learnBodies.length = 0;
  h.logged.length = 0;
  h.setLearnAnswer(() => []);
});

describe("ConversationScreen", () => {
  it("resets focus to the top of the page after choosing a profile", async () => {
    await startWithMaya();
    // The picker's own (now removed) button must not leave the browser's next
    // Tab landing somewhere in the middle of the page.
    expect(document.activeElement).toBe(document.body);
    expect(document.body).not.toHaveAttribute("tabindex");
  });

  it("holds new replies while the pointer is over the list after choosing a profile", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    expect(screen.getByRole("button", { name: "Large, please." })).toBeInTheDocument();

    const list = document.getElementById("replies")!;
    fireEvent.pointerEnter(list);
    fireEvent.pointerMove(list);
    await partnerSays("Anything else?");
    answer("No, thank you.");
    expect(screen.getByRole("button", { name: "Large, please." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "No, thank you." })).not.toBeInTheDocument();

    fireEvent.pointerLeave(list);
    expect(screen.getByRole("button", { name: "No, thank you." })).toBeInTheDocument();
  });

  it("cancels an in-flight request when switching profiles, so the old profile's late reply never appears", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    expect(h.requests).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    await user.click(screen.getByRole("button", { name: "Try another demo" }));
    await user.click(await screen.findByRole("button", { name: /^Tom/ }));
    await screen.findByRole("heading", { name: "Replies" });

    // The late result for Maya's request must never reach the screen now
    // that Tom is the active profile.
    answer("Large, please.");
    expect(screen.queryByRole("button", { name: "Large, please." })).not.toBeInTheDocument();
  });

  it("announces new caption lines and each new set of replies", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Sam said: What size?"));
    answer("Large, please.");
    await waitFor(() => expect(liveRegion()).toHaveTextContent("1 reply ready"), { timeout: 2000 });
    answer("Large, please.", "Medium, please.");
    await waitFor(() => expect(liveRegion()).toHaveTextContent("2 replies ready"), { timeout: 2000 });
  });

  it("labels their lines \"Other person\" until you say who it is, never \"Them\"", async () => {
    await setUpPriya();
    await partnerSays("Do you want soup?");
    const line = (await screen.findByText("Do you want soup?")).closest("li")!;
    expect(within(line).getByText("Other person")).toBeInTheDocument();
    expect(screen.queryByText("Them")).not.toBeInTheDocument();
  });

  it("buzzes for each new line they say or send, not for one you typed with + They said, and never when off or unsupported", async () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    const heard = (text: string) => act(() => h.hear("turnEnd", { text, startedAt: Date.now() - 1500, endedAt: Date.now() - 100 }));
    try {
      await startWithMaya();
      // Off: nothing buzzes.
      heard("What size?");
      await waitFor(() => expect(liveRegion()).toHaveTextContent("Sam said: What size?"));
      expect(vibrate).not.toHaveBeenCalled();
      act(() => setBuzz(true));
      // A line the person typed for them is theirs, not something that just happened to them.
      await partnerSays("Typed by me");
      expect(vibrate).not.toHaveBeenCalled();
      heard("Anything else?");
      await waitFor(() => expect(vibrate).toHaveBeenCalledExactlyOnceWith([200, 100, 200]));
      // Where the browser cannot buzz, a new line is still fine.
      Object.defineProperty(navigator, "vibrate", { value: undefined, configurable: true });
      heard("Name?");
      await waitFor(() => expect(liveRegion()).toHaveTextContent("Sam said: Name?"), { timeout: 4000 });
    } finally {
      act(() => setBuzz(false));
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    }
  });

  it("stops speech with Escape, and only clears the reply box when focus is in it or outside text fields", async () => {
    await startWithMaya();
    const composer = screen.getByLabelText("Type a reply");
    await user.type(composer, "hello");

    await user.click(screen.getByRole("button", { name: "They said" }));
    await user.keyboard("{Escape}");
    expect(composer).toHaveValue("hello");

    act(() => screen.getByLabelText("Place").focus());
    await user.keyboard("{Escape}");
    expect(composer).toHaveValue("hello");

    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    act(() => composer.focus());
    await user.keyboard("{Escape}");
    expect(h.voice.stop).toHaveBeenCalledTimes(1);
    expect(composer).toHaveValue("hello");

    act(() => h.emit("end", "Large, please."));
    await user.keyboard("{Escape}");
    expect(composer).toHaveValue("");
    expect(h.voice.stop).toHaveBeenCalledTimes(1);

    await user.type(composer, "hi");
    act(() => composer.blur());
    await user.keyboard("{Escape}");
    expect(composer).toHaveValue("");
  });

  it("stops speech when another view covers the conversation while speaking", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    expect(screen.getByRole("button", { name: "Stop saying: Large, please." })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    expect(h.voice.stop).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Try another demo" }));
    expect(h.voice.stop).toHaveBeenCalledTimes(1);
  });

  it("shows Stop in the top bar while speaking, on every screen, and it stops the voice", async () => {
    await startWithMaya();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    const stop = screen.getByRole("button", { name: "Stop" });
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "Stop" })).toBe(stop);
    expect(stop).toHaveAttribute("data-scan-priority", "stop");
    await user.click(stop);
    expect(h.voice.stop).toHaveBeenCalled();
  });

  it("says one line, once, that notes won't be saved, and hides it by itself", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(browserMemory, "getBrowserRegistry").mockRejectedValueOnce(new Error("indexeddb boom"));
    render(<ConversationScreen />);
    await screen.findByText("Profiles and notes won't be saved in this window.");
    await waitFor(() => expect(within(screen.getByRole("main")).queryByText("Profiles and notes won't be saved in this window.")).toBeNull(), { timeout: 10_000 });
    errorSpy.mockRestore();
  }, 15_000);

  it("after importing a profile says it by name and does not ask the energy question", async () => {
    h.firstDay.today = true;
    render(<ConversationScreen />);
    const file = new File(
      [JSON.stringify({ format: "onbeat-profile", version: 1, exportedAt: new Date().toISOString(), profile: { name: "Raj" }, notes: [], phrases: [], suggestions: [] })],
      "raj.json",
      { type: "application/json" },
    );
    await user.upload(await screen.findByLabelText("Have an OnBeat export? Import it"), file);
    await screen.findByText("Imported Raj's profile.");
    expect(screen.queryByText("How is your energy today?")).toBeNull();
  });

  it("keeps profiles for this visit when loading them fails, instead of staying blank", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(browserMemory, "getBrowserRegistry").mockRejectedValueOnce(new Error("indexeddb boom"));

    render(<ConversationScreen />);

    // The page recovers with profiles kept in memory instead of staying blank forever.
    await screen.findByRole("heading", { name: "Set up OnBeat" });
    await screen.findByText("Profiles and notes won't be saved in this window.");
    // Read out once, without the Dismiss button's name, which sits outside any live region.
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Profiles and notes won't be saved in this window."), { timeout: 2000 });
    expect(screen.getByRole("button", { name: "Dismiss" }).closest('[role="status"], [aria-live]')).toBeNull();
    // It can be dismissed once read.
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(within(screen.getByRole("main")).queryByText("Profiles and notes won't be saved in this window.")).toBeNull();
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });

  it("does not save a reaction as a phrase, but does save a spoken reply and clears the suggestion cache", async () => {
    const { SuggestClient } = await import("@/lib/suggest/client");
    const addPhrase = vi.spyOn(MemoryStore.prototype, "addPhrase");
    const clearCache = vi.spyOn(SuggestClient.prototype, "clearCache");

    await startWithMaya();
    // Choosing the profile itself clears the cache; that's not what this test covers.
    clearCache.mockClear();
    await partnerSays("What size?");
    answerWithReaction("Thanks!");
    await user.click(screen.getByRole("button", { name: "Thanks!" }));
    expect(addPhrase).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();

    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    await waitFor(() => expect(addPhrase).toHaveBeenCalledWith("Large, please.", expect.anything()));
    await waitFor(() => expect(clearCache).toHaveBeenCalled());

    addPhrase.mockRestore();
    clearCache.mockRestore();
  });

  it("opens on setup with no profiles, and a finished setup shows the conversation", async () => {
    render(<ConversationScreen />);
    await user.type(await screen.findByLabelText("What's your name?"), "Priya{Enter}");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Add a person" }));
    await user.type(screen.getByLabelText("Name", { selector: "#person-name" }), "Sam");
    await user.type(screen.getByLabelText("Who they are to you"), "my barista");
    await user.click(screen.getByRole("button", { name: "Add person" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("option", { name: "Sam" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument();
    // Not a banner over the first screen, and not a second hint beside the thread's own.
    expect(screen.queryByText("You can add or change notes any time from your profile menu.")).toBeNull();
    expect(screen.queryByText("Add or change notes about you any time from the profile menu.")).toBeNull();
  });

  it("prepares the on-screen replies again after a voice is saved", async () => {
    await setUpPriya();
    await partnerSays("What size?");
    answer("Large, please.");
    const prepare = vi.spyOn(h.voice, "prepareReplies");
    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: /^Voice:/ }));
    await user.click(screen.getByRole("button", { name: "Change" }));
    await user.click(screen.getByRole("radio", { name: "Faster" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("heading", { name: "Replies" });
    await waitFor(() => expect(prepare).toHaveBeenCalledWith(["Large, please."]));
    prepare.mockRestore();
  });

  it("goes back from the demo list to setup", async () => {
    render(<ConversationScreen />);
    await user.click(await screen.findByRole("button", { name: "Try a demo first" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Set up OnBeat" })).toBeInTheDocument();
  });

  it("edits notes, and a deleted person leaves the Talking with list", async () => {
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    await user.click(screen.getByRole("button", { name: "Set up your own profile" }));
    await user.type(screen.getByLabelText("What's your name?"), "Priya{Enter}");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Add a person" }));
    await user.type(screen.getByLabelText("Name", { selector: "#person-name" }), "Sam");
    await user.click(screen.getByRole("button", { name: "Add person" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByRole("option", { name: "Sam" });
    expect(screen.queryByText("Nothing you do here is saved.")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Talking with"), "Sam");

    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Your notes" }));
    await user.click(await screen.findByRole("button", { name: "Delete: Sam" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("option", { name: "Sam" })).toBeNull());
    expect(screen.getByLabelText("Talking with")).toHaveValue("");
  });
});

describe("ConversationScreen new conversation", () => {
  const newConversation = () => screen.queryByRole("button", { name: "New conversation" });

  it("shows the button only once there is something to clear", async () => {
    await startWithMaya();
    expect(newConversation()).toBeNull();
    await partnerSays("What size?");
    expect(newConversation()).toBeInTheDocument();
  });

  it("asks first, and Cancel changes nothing", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await user.click(newConversation()!);
    expect(screen.getByText("Clear this conversation? It's only kept in this tab for 15 minutes, in case the page reloads.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Clear this conversation? It's only kept in this tab for 15 minutes, in case the page reloads.")).toBeNull();
    expect(screen.getByText("What size?")).toBeInTheDocument();
    expect(newConversation()).toHaveFocus();
  });

  it("clears the lines, replies, last said line and reply box, and keeps the place and person", async () => {
    await startWithMaya();
    const place = (screen.getByLabelText("Place") as HTMLSelectElement).value;
    const person = (screen.getByLabelText("Talking with") as HTMLSelectElement).value;
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(await screen.findByRole("button", { name: /Large, please./ }));
    await user.type(screen.getByLabelText("Type a reply"), "and a muffin");
    await user.click(screen.getByRole("button", { name: "They said" }));
    await user.type(screen.getByLabelText("What they said"), "Anything");

    await user.click(newConversation()!);
    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(screen.queryByText("What size?")).toBeNull();
    expect(screen.queryByRole("button", { name: /Large, please./ })).toBeNull();
    expect(screen.getByText("Ready when you are")).toBeInTheDocument();
    expect(screen.getByLabelText("Type a reply")).toHaveValue("");
    expect(screen.queryByLabelText("What they said")).toBeNull();
    expect(screen.getByLabelText("Place")).toHaveValue(place);
    expect(screen.getByLabelText("Talking with")).toHaveValue(person);
    expect(newConversation()).toBeNull();
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
    // Announcements go out one a second, after the caption line and replies queued above.
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Conversation cleared."), { timeout: 5000 });
  });

  it("stops speech and drops a reply that arrives after clearing", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(await screen.findByRole("button", { name: /Large, please./ }));
    await partnerSays("Anything else?");
    await user.click(newConversation()!);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(h.voice.stop).toHaveBeenCalled();
    answer("No, thank you.");
    expect(screen.queryByRole("button", { name: /No, thank you./ })).toBeNull();
  });

  it("sends the finished conversation's lines for suggested notes", async () => {
    saved(OPTED_INTO_NOTES);
    await setUpPriya();
    await partnerSays("Your new carer Ana starts on Monday.");
    await user.type(screen.getByLabelText("Type a reply"), "Great, thanks for telling me{Enter}");
    expect(h.learnBodies).toHaveLength(0);
    await user.click(newConversation()!);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => l.text)).toEqual(["Your new carer Ana starts on Monday.", "Great, thanks for telling me"]);
  });
});

describe("ConversationScreen listening", () => {
  it("starts listening from the Listen button", async () => {
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    expect(h.hearing.start).toHaveBeenCalled();
  });

  it("shows the partner's words live, then as a line that brings replies", async () => {
    await startWithMaya();
    act(() => h.hear("partial", "What size would"));
    expect(screen.getByText("What size would…")).toBeInTheDocument();
    expect(screen.getByText("(still talking)")).toBeInTheDocument();
    // 4 more words than the request made as they talked, so that one doesn't cover the line.
    act(() => h.hear("turnEnd", { text: "What size would you like this morning?", endedAt: Date.now() }));
    expect(screen.queryByText("(still talking)")).not.toBeInTheDocument();
    expect(screen.getByText("What size would you like this morning?")).toBeInTheDocument();
    expect(h.requests.at(-1)?.input).toMatchObject({ partnerSaid: "What size would you like this morning?", priority: "final" });
  });

  it("pauses listening while a reply is spoken", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    expect(h.hearing.pause).toHaveBeenCalled();
    act(() => h.emit("end", "Large, please."));
    expect(h.hearing.resume).toHaveBeenCalledWith(400);
  });

  it("keeps listening while a reply waits for the voice, and pauses once it plays", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    act(() => h.emit("waiting", true));
    expect(h.hearing.resume).toHaveBeenLastCalledWith(0);
    vi.mocked(h.hearing.pause).mockClear();
    act(() => h.emit("waiting", false));
    expect(h.hearing.pause).toHaveBeenCalled();
  });
});

describe("ConversationScreen reactions on a health, identity or consent question", () => {
  const withReactions = (...ids: [string, string][]) => act(() => h.requests.at(-1)!.onUpdate({ replies: [], reactions: ids.map(([id, text]) => ({ id, text })), done: true }));
  const chips = () => within(screen.getByRole("group", { name: "Quick reactions" }));

  it("shows no agreeing reaction after \"Do you agree to the procedure?\"", async () => {
    await startWithMaya();
    await partnerSays("Do you agree to the procedure?");
    withReactions(["yes", "Yes"], ["agree", "I agree"]);
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "I agree" })).toBeNull();
  });

  it("keeps the others, and keeps them all after an ordinary question", async () => {
    await startWithMaya();
    await partnerSays("Do you agree to the procedure?");
    withReactions(["yes", "Yes"], ["not-sure", "I'm not sure"]);
    expect(chips().getByRole("button", { name: "I'm not sure" })).toBeInTheDocument();
    expect(chips().queryByRole("button", { name: "Yes" })).toBeNull();
    await partnerSays("Do you want fries with that?");
    withReactions(["yes", "Yes"], ["no", "No"]);
    expect(chips().getByRole("button", { name: "Yes" })).toBeInTheDocument();
    expect(chips().getByRole("button", { name: "No" })).toBeInTheDocument();
  });

  it("takes them away when the line grows into such a question, and the number keys don't reach them", async () => {
    saved({ "onbeat:digit-keys": "on" });
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    act(() => h.hear("speechStart", 1_000));
    act(() => h.hear("partial", "Are you in"));
    withReactions(["yes", "Yes"], ["ha", "Ha!"]);
    expect(chips().getByRole("button", { name: "Yes" })).toBeInTheDocument();
    act(() => h.hear("partial", "Are you in pain?"));
    expect(chips().queryByRole("button", { name: "Yes" })).toBeNull();
    expect(chips().getByRole("button", { name: "Ha!" })).toBeInTheDocument();
    // The first key that speaks a reaction (Alt+1) now says "Ha!", not the hidden "Yes".
    await user.keyboard("{Alt>}1{/Alt}");
    expect(speak).toHaveBeenLastCalledWith("Ha!");
    speak.mockRestore();
  });
});

describe("ConversationScreen keeps the voice server awake only while someone is doing something", () => {
  it("tells the voice about typing, not about an empty box", async () => {
    await startWithMaya();
    h.noteVoiceActivity.mockClear();
    await user.type(screen.getByLabelText("Type a reply"), "Lar");
    expect(h.noteVoiceActivity).toHaveBeenCalled();
    h.noteVoiceActivity.mockClear();
    await user.clear(screen.getByLabelText("Type a reply"));
    expect(h.noteVoiceActivity).not.toHaveBeenCalled();
  });

  it("tells the voice when hearing is on and when it is off", async () => {
    await startWithMaya();
    expect(h.setHearingOn).toHaveBeenLastCalledWith(false);
    h.hearing.status = "listening";
    act(() => h.hear("status", "listening"));
    expect(h.setHearingOn).toHaveBeenLastCalledWith(true);
    h.hearing.status = "off";
    act(() => h.hear("status", "off"));
    expect(h.setHearingOn).toHaveBeenLastCalledWith(false);
  });
});

describe("ConversationScreen voice", () => {
  const MALE = { gender: "male", accent: "american", style: "deep", speed: "normal", v: 2 };
  const lastVoice = () => h.setCurrentVoice.mock.calls.at(-1)?.[0];

  it("prepares only the replies on screen, in order", async () => {
    const prepare = vi.spyOn(h.voice, "prepareReplies");
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.", "Medium, please.");
    await waitFor(() => expect(prepare).toHaveBeenLastCalledWith(["Large, please.", "Medium, please."]));
    prepare.mockRestore();
  });

  it("hover or focus on a reply prefetches its clip", async () => {
    const prefetch = vi.spyOn(h.voice, "prepareReply");
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.", "Medium, please.", "Small, please.");
    await user.hover(await screen.findByRole("button", { name: "Medium, please." }));
    expect(prefetch).toHaveBeenLastCalledWith("Medium, please.");
    act(() => screen.getByRole("button", { name: "Small, please." }).focus());
    expect(prefetch).toHaveBeenLastCalledWith("Small, please.");
    prefetch.mockRestore();
  });

  it("says the voice is getting ready while a line waits for it", async () => {
    await startWithMaya();
    await user.type(screen.getByLabelText("Type a reply"), "Hello there{Enter}");
    act(() => h.emit("waiting", true));
    const said = screen.getByRole("region", { name: "Conversation" });
    expect(within(said).getByText("Getting your voice ready…")).toBeInTheDocument();
    act(() => h.emit("waiting", false));
    expect(within(said).queryByText("Getting your voice ready…")).toBeNull();
  });

  it("notes under the line when the device voice said it instead of the chosen one", async () => {
    await startWithMaya();
    await user.type(screen.getByLabelText("Type a reply"), "Hello there{Enter}");
    act(() => h.emit("fallback", "Hello there"));
    const line = within(screen.getByRole("region", { name: "Conversation" })).getAllByRole("listitem").at(-1)!;
    expect(line).toHaveTextContent("Said in this device's voice this time.");
  });

  it("says the voice is used up for today, not that it wasn't ready, when the day's allowance is gone", async () => {
    await startWithMaya();
    h.voice.capped = true;
    try {
      await user.type(screen.getByLabelText("Type a reply"), "Hello there{Enter}");
      act(() => h.emit("fallback", "Hello there"));
      const line = within(screen.getByRole("region", { name: "Conversation" })).getAllByRole("listitem").at(-1)!;
      expect(line).toHaveTextContent("Said in your device's voice: your voice is used up for today.");
      expect(line).not.toHaveTextContent("wasn't ready");
      await user.type(screen.getByLabelText("Type a reply"), "And again{Enter}");
      act(() => h.emit("backup", "And again"));
      expect(await screen.findByText("Said in the backup voice: your voice is used up for today.")).toBeVisible();
    } finally {
      h.voice.capped = false;
    }
  });

  it("notes under the line when the backup voice said it", async () => {
    await startWithMaya();
    await user.type(screen.getByLabelText("Type a reply"), "Hello{Enter}");
    act(() => h.emit("backup", "Hello"));
    expect(await screen.findByText("Said in the backup voice this time.")).toBeVisible();
  });

  it("doesn't speak a reply when a number is pressed while Settings is open", async () => {
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.keyboard("1");
    expect(speak).not.toHaveBeenCalled();
    speak.mockRestore();
  });

  it("goes from the reply box up to the first reply, past the quick reactions", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    act(() => h.requests.at(-1)!.onUpdate({ replies: [reply("Large, please.")], reactions: [{ id: "r1", text: "Mm-hmm" }], done: true }));
    await user.click(screen.getByLabelText("Type a reply"));
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("button", { name: "Large, please." })).toHaveFocus();
  });

  it("speaks in Tom's voice when his demo opens", async () => {
    render(<ConversationScreen />);
    await user.click(await screen.findByRole("button", { name: "Try a demo first" }));
    await user.click(await screen.findByRole("button", { name: /^Tom/ }));
    await screen.findByRole("heading", { name: "Replies" });
    expect(lastVoice()).toEqual(MALE);
  });

  it("speaks in each profile's voice after switching between them", async () => {
    await setUpPriya();
    await fromMenu("Priya", "New profile");
    await fillSetup("Ravi", true);
    expect(lastVoice()).toEqual(MALE);
    await fromMenu("Ravi", "Switch to Priya");
    await waitFor(() => expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument());
    expect(lastVoice()).toEqual(DEFAULT_VOICE);
    await fromMenu("Priya", "Switch to Ravi");
    await waitFor(() => expect(screen.getByRole("button", { name: "Ravi" })).toBeInTheDocument());
    expect(lastVoice()).toEqual(MALE);
  });

  it("keeps the old voice until the profile being switched to has opened", async () => {
    await setUpPriya();
    await fromMenu("Priya", "New profile");
    await fillSetup("Ravi", true);
    const real = browserMemory.openProfileMemory;
    let open = () => {};
    const spy = vi.spyOn(browserMemory, "openProfileMemory").mockImplementationOnce(async (reg, id) => {
      await new Promise<void>((r) => (open = r));
      return real(reg, id);
    });
    h.setCurrentVoice.mockClear();
    await fromMenu("Ravi", "Switch to Priya");
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(h.setCurrentVoice).not.toHaveBeenCalledWith(DEFAULT_VOICE);
    await act(async () => open());
    await waitFor(() => expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument());
    expect(lastVoice()).toEqual(DEFAULT_VOICE);
    spy.mockRestore();
  });

  it("goes back to the default voice after the last profile is deleted", async () => {
    render(<ConversationScreen />);
    await fillSetup("Ravi", true);
    expect(lastVoice()).toEqual(MALE);
    await fromMenu("Ravi", "Delete this profile");
    await user.click(screen.getByRole("button", { name: "Delete Ravi" }));
    await screen.findByRole("heading", { name: "Set up OnBeat" });
    expect(lastVoice()).toEqual(DEFAULT_VOICE);
  });

  it("offers the Settings voice row only on the conversation", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("button", { name: "Change voice" })).toBeInTheDocument();
    await fromMenu("Priya", "New profile");
    expect(screen.getByRole("heading", { name: "Set up OnBeat" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change voice" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await fromMenu("Priya", /^Voice:/);
    expect(screen.getByRole("heading", { name: "Your voice" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change voice" })).toBeNull();
  });

  it("pauses listening while a sample plays, and the sample is not something the user said", async () => {
    await setUpPriya();
    await fromMenu("Priya", /^Voice:/);
    await user.click(screen.getByRole("button", { name: "Play a sample" }));
    expect(h.hearing.pause).toHaveBeenCalled();
    act(() => h.emit("sampleEnd", "Hi, I'm Priya. This is how I'll sound."));
    expect(h.hearing.resume).toHaveBeenCalledWith(400);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByRole("heading", { name: "Replies" });
    expect(screen.queryByText(/This is how I'll sound/)).toBeNull();
  });
});

describe("ConversationScreen learning", () => {
  beforeEach(() => saved(OPTED_INTO_NOTES));

  it("learns from the partner and the user, and a kept suggestion becomes a note", async () => {
    h.setLearnAnswer((body) => [{ action: "add", kind: "person", name: "Ana", text: "Ana is my new carer. She starts on Monday.", lineIds: [body.lines[0].id] }]);
    await setUpPriya();
    await partnerSays("Your new carer Ana starts on Monday.");
    await user.type(screen.getByLabelText("Type a reply"), "Great, thanks for telling me{Enter}");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => [l.speaker, l.text])).toEqual([
      ["partner", "Your new carer Ana starts on Monday."],
      ["user", "Great, thanks for telling me"],
    ]);

    const toggle = await screen.findByRole("button", { name: "Priya, 1 suggested note" });
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "Suggested notes (1)" }));
    expect(await screen.findByText(/The other person said: .Your new carer Ana starts on Monday../)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep: Ana is my new carer. She starts on Monday." }));
    expect(await screen.findByText("Nothing to review. OnBeat suggests notes from your conversations; you choose what to keep.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Done" }));

    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Your notes" }));
    expect(screen.getByText("Ana is my new carer. She starts on Monday.")).toBeInTheDocument();
  });

  it("does not learn from a reply tapped as it is", async () => {
    await setUpPriya();
    await partnerSays("How was your weekend?");
    answer("It was lovely, thanks.");
    await user.click(await screen.findByRole("button", { name: /It was lovely, thanks./ }));
    await partnerSays("Did you do anything fun?");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => l.text)).toEqual(["How was your weekend?", "Did you do anything fun?"]);
  });

  it("speaks a quick phrase without learning from it or changing its tie", async () => {
    // Setup replaces the store's contents, so add the quick phrase right after it.
    const realReplace = MemoryStore.prototype.replaceAll;
    const replaceAll = vi.spyOn(MemoryStore.prototype, "replaceAll").mockImplementation(async function (this: MemoryStore, ...args) {
      await realReplace.apply(this, args);
      await this.addQuickPhrase("My usual, please.", {});
    });
    const speak = vi.spyOn(h.voice, "speak");
    const addPhrase = vi.spyOn(MemoryStore.prototype, "addPhrase");

    await setUpPriya();
    await partnerSays("Your usual order?");
    const row = await screen.findByRole("group", { name: "Your phrases" });
    await user.click(within(row).getByRole("button", { name: "My usual, please." }));
    expect(speak).toHaveBeenCalledWith("My usual, please.");
    await waitFor(() => expect(addPhrase).toHaveBeenCalled());
    await addPhrase.mock.results[0].value;
    hidePage();
    await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 50));
    // The partner line alone is not sent; a learned user line would have sent both.
    expect(h.learnBodies).toHaveLength(0);
    const stored = (addPhrase.mock.contexts[0] as MemoryStore).phrases().find((p) => p.text === "My usual, please.")!;
    expect(stored.quick).toBe(true);
    expect(stored.context.partnerId).toBeUndefined();

    replaceAll.mockRestore();
    speak.mockRestore();
    addPhrase.mockRestore();
  });

  it("never learns in a demo", async () => {
    await startWithMaya();
    await partnerSays("Your physio moved to Thursdays.");
    await partnerSays("Same time as before.");
    hidePage();
    await new Promise((r) => setTimeout(r, 50));
    expect(h.learnBodies).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    expect(screen.queryByRole("button", { name: /Suggested notes/ })).toBeNull();
  });

  it("learns nothing with the setting off", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const box = screen.getByRole("checkbox", { name: "Suggest notes from my conversations" });
    await user.click(box);
    await partnerSays("Your physio moved to Thursdays.");
    await partnerSays("Same time as before.");
    hidePage();
    await new Promise((r) => setTimeout(r, 50));
    expect(h.learnBodies).toHaveLength(0);
    await user.click(box);
  });
});

describe("ConversationScreen Ask OnBeat", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Answers the agent route with the given turns, one after another. */
  function agentSays(...turns: AgentEvent[][]) {
    const fetchStub = vi.fn(async (url: RequestInfo | URL) => {
      if (!String(url).endsWith("/api/agent")) return new Response("", { status: 200 });
      const next = turns.shift() ?? [{ t: "stop" as const, reason: "done" as const }];
      return new Response(next.map(encodeEvent).join(""), { status: 200, headers: { "content-type": "application/x-ndjson" } });
    });
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  }

  it("shows a phrase the agent saved when you go back, with no reload", async () => {
    agentSays(
      [{ t: "client_tool", id: "c1", tool: "phrase.save", args: { text: "Thank you very much." } }, { t: "stop", reason: "client_tool", steps: 1 }],
      [{ t: "text", delta: "Saved." }, { t: "stop", reason: "done" }],
    );
    await setUpPriya();
    expect(screen.queryByRole("button", { name: "Thank you very much." })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    await user.type(await screen.findByLabelText("What do you need?"), "Save thank you very much{Enter}");
    await screen.findByText("Saved.");
    await user.click(screen.getByRole("button", { name: "Back" }));
    const row = await screen.findByRole("group", { name: "Your phrases" });
    expect(within(row).getByRole("button", { name: "Thank you very much." })).toBeVisible();
  });

  it("removes what Ask OnBeat kept as soon as off the record goes on", async () => {
    const forget = vi.spyOn(forgetSession, "forgetAgentSession").mockResolvedValue();
    await setUpPriya();
    expect(forget).not.toHaveBeenCalled();
    act(() => setOffTheRecord(true));
    await waitFor(() => expect(forget).toHaveBeenCalledWith(expect.any(String)));
  });

  describe("episode notes", () => {
    const typedTwice = async () => {
      await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
      const box = await screen.findByLabelText("What do you need?");
      await user.type(box, "My shoulder aches at night{Enter}");
      await screen.findByText("Done one.");
      await user.type(box, "It started two weeks ago{Enter}");
      await screen.findByText("Done two.");
    };
    const twoTurns = () => agentSays([{ t: "text", delta: "Done one." }, { t: "stop", reason: "done" }], [{ t: "text", delta: "Done two." }, { t: "stop", reason: "done" }]);

    it("hands what you typed to learning when the conversation ends, with Suggest notes on", async () => {
      saved(OPTED_INTO_NOTES);
      twoTurns();
      const askEnded = vi.spyOn(LearningSession.prototype, "askEnded");
      await setUpPriya();
      await typedTwice();
      expect(askEnded).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "New chat" }));
      await waitFor(() => expect(askEnded).toHaveBeenCalledTimes(1));
      expect(askEnded).toHaveBeenCalledWith([
        { speaker: "user", text: "My shoulder aches at night" },
        { speaker: "user", text: "It started two weeks ago" },
      ]);
      expect(await screen.findByRole("button", { name: "Priya, 1 suggested note" })).toBeVisible();
    });

    it("hands nothing over off the record", async () => {
      saved(OPTED_INTO_NOTES);
      twoTurns();
      const askEnded = vi.spyOn(LearningSession.prototype, "askEnded");
      await setUpPriya();
      act(() => setOffTheRecord(true));
      await typedTwice();
      await user.click(screen.getByRole("button", { name: "New chat" }));
      await new Promise((r) => setTimeout(r, 50));
      expect(askEnded).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: /suggested note/ })).toBeNull();
    });

    it("never feeds an episode from Read a letter or form", async () => {
      saved(OPTED_INTO_NOTES);
      const events: AgentEvent[] = [
        { t: "tool_call", id: "c1", tool: "document.read", args: {} },
        { t: "tool_result", id: "c1", ok: true, result: { plain: "It is a letter.", keyPoints: [], deadlines: [] } },
        { t: "stop", reason: "done" },
      ];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: RequestInfo | URL) => {
          if (String(url).endsWith("/api/document")) return Response.json({ text: "Name: ____" });
          if (!String(url).endsWith("/api/agent")) return new Response("", { status: 200 });
          return new Response(events.map(encodeEvent).join(""), { status: 200, headers: { "content-type": "application/x-ndjson" } });
        }),
      );
      const askEnded = vi.spyOn(LearningSession.prototype, "askEnded");
      await setUpPriya();
      await user.click(screen.getByRole("button", { name: "More" }));
      await user.click(screen.getByRole("button", { name: "Read a letter or form" }));
      await user.upload(await screen.findByLabelText(/Choose a letter or form/), new File(["Name: ____"], "form.txt", { type: "text/plain" }));
      await screen.findByText("It is a letter.");
      await user.click(screen.getByRole("button", { name: "Choose another document" }));
      await new Promise((r) => setTimeout(r, 50));
      expect(askEnded).not.toHaveBeenCalled();
    });
  });

  it("opens Ask OnBeat from the top bar and goes back to the conversation", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    expect(await screen.findByRole("heading", { name: "Ask OnBeat" })).toBeVisible();
    // Already there, so the button is gone.
    expect(screen.queryByRole("button", { name: "Ask OnBeat" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("heading", { name: "Ask OnBeat" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ask OnBeat" })).toBeVisible();
  });

  it("shows Your record from the profile menu", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Your record" }));
    expect(await screen.findByRole("heading", { name: "Your record" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("heading", { name: "Your record" })).toBeNull();
  });

  it("has no Stop button while nothing is speaking or running", async () => {
    await setUpPriya();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });
});

describe("ConversationScreen cloud caption corrections", () => {
  const piece = (text: string, startedAt: number, endedAt: number) => act(() => h.hear("turnEnd", { text, startedAt, endedAt }));
  const lines = () => within(screen.getByRole("region", { name: "Conversation" })).getAllByRole("listitem").map((li) => li.textContent);

  it("corrects the line in place and asks for replies to the corrected words, without reading it out again", async () => {
    await startWithMaya();
    piece("So the fizzy oh moved", 1_000, 2_000);
    await waitFor(() => expect(liveRegion().textContent).toBe("Sam said: So the fizzy oh moved"), { timeout: 2000 });
    act(() => h.hear("turnRevised", { from: "So the fizzy oh moved", to: "So the physio moved." }));
    expect(lines()).toEqual(["SamSo the physio moved."]);
    expect(h.requests.at(-1)?.input).toMatchObject({ partnerSaid: "So the physio moved.", priority: "final" });
    await new Promise((r) => setTimeout(r, 1500));
    expect(liveRegion().textContent).not.toContain("physio");
  });

  it("learns from the corrected line", async () => {
    saved(OPTED_INTO_NOTES);
    await setUpPriya();
    piece("Your fizzy oh moved", 1_000, 2_000);
    act(() => h.hear("turnRevised", { from: "Your fizzy oh moved", to: "Your physio moved." }));
    await user.type(screen.getByLabelText("Type a reply"), "OK, thanks{Enter}");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => [l.speaker, l.text])).toEqual([
      ["partner", "Your physio moved."],
      ["user", "OK, thanks"],
    ]);
  });
});

describe("ConversationScreen pauses in one line", () => {
  /** A piece of the partner's speech, as hearing reports it when they pause. */
  const piece = (text: string, startedAt: number, endedAt: number) => act(() => h.hear("turnEnd", { text, startedAt, endedAt }));
  const lines = () => within(screen.getByRole("region", { name: "Conversation" })).getAllByRole("listitem").map((li) => li.textContent);
  const joinBox = () => screen.getByRole("checkbox", { name: "Keep the other person's pauses in one line" });

  it("adds what they say within 3 s of a pause to the same line, and asks with the whole line", async () => {
    await startWithMaya();
    piece("So the physio", 1_000, 2_000);
    expect(lines()).toEqual(["SamSo the physio"]);
    act(() => h.hear("speechStart", 4_000));
    act(() => h.hear("partial", "moved to Thursdays"));
    // The live caption shows only the new words, under the line they will join.
    expect(lines()).toEqual(["SamSo the physio", "Sam (still talking)moved to Thursdays…"]);
    expect(h.requests.at(-1)?.input).toMatchObject({ partnerSaid: "So the physio moved to Thursdays", priority: "speculative" });
    piece("moved to Thursdays, is that OK with you?", 4_000, 6_000);
    expect(lines()).toEqual(["SamSo the physio moved to Thursdays, is that OK with you?"]);
    expect(h.requests.at(-1)?.input).toMatchObject({ partnerSaid: "So the physio moved to Thursdays, is that OK with you?", priority: "final" });
    // More than 3 s later: a new line.
    piece("Anything else?", 9_001, 10_000);
    expect(lines()).toEqual(["SamSo the physio moved to Thursdays, is that OK with you?", "SamAnything else?"]);
  });

  it("reads out only the new words when a line grows", async () => {
    await startWithMaya();
    piece("So the physio", 1_000, 2_000);
    await waitFor(() => expect(liveRegion().textContent).toBe("Sam said: So the physio"), { timeout: 2000 });
    piece("moved to Thursdays", 3_000, 4_000);
    await waitFor(() => expect(liveRegion().textContent).toBe("Sam said: moved to Thursdays"), { timeout: 2500 });
  });

  it("keeps each piece on its own line with the setting off", async () => {
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(joinBox()).toBeChecked();
    await user.click(joinBox());
    piece("So the physio", 1_000, 2_000);
    piece("moved to Thursdays", 3_000, 4_000);
    expect(lines()).toEqual(["SamSo the physio", "Sammoved to Thursdays"]);
    await user.click(joinBox());
  });

  it("never carries a line on across New conversation", async () => {
    await startWithMaya();
    piece("So the physio", 1_000, 2_000);
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    piece("moved to Thursdays", 3_000, 4_000);
    expect(lines()).toEqual(["Sammoved to Thursdays"]);
  });

  it("learns from the whole line once", async () => {
    saved(OPTED_INTO_NOTES);
    await setUpPriya();
    piece("Your physio", 1_000, 2_000);
    piece("moved to Thursdays.", 3_000, 4_000);
    await user.type(screen.getByLabelText("Type a reply"), "OK, thanks{Enter}");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => [l.speaker, l.text])).toEqual([
      ["partner", "Your physio moved to Thursdays."],
      ["user", "OK, thanks"],
    ]);
  });
});

describe("ConversationScreen floor bar", () => {
  const bar = () => within(screen.getByRole("group", { name: "Say right away" }));
  /** The newest finished line; the other person's live caption may be below it. */
  const lastLine = () =>
    within(screen.getByRole("region", { name: "Conversation" }))
      .getAllByRole("listitem")
      .filter((li) => !li.textContent?.includes("(still talking)"))
      .at(-1)!;
  /** The lines on offer, without the button that opens the rest. */
  /** More phrases: the other lines are hidden (and out of a switch's scan) until it is pressed. */
  const lines = () => bar().getAllByRole("button").filter((b) => !b.hasAttribute("aria-expanded")).map((b) => b.textContent);
  const POLITE = ["Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said."];
  const CASUAL = ["Hold on, typing.", "Mm-hmm.", "Ha!", "Wait, more coming.", "Back to that."];

  /** Taps each line of the set in turn: each is spoken at once and becomes the user's latest line. */
  async function tapAll(lines: string[]) {
    const speak = vi.spyOn(h.voice, "speak");
    for (const line of lines) {
      await user.click(bar().getByRole("button", { name: line }));
      expect(speak).toHaveBeenLastCalledWith(line);
      expect(lastLine()).toHaveTextContent(line);
      act(() => h.emit("end", line));
    }
    expect(speak).toHaveBeenCalledTimes(lines.length);
    speak.mockRestore();
  }

  it("floor bar speaks the polite set by default and the casual set when chosen, and adds the line to the thread", async () => {
    await startWithMaya();
    expect(lines()).toEqual(POLITE.slice(0, 1));
    await openFloor();
    expect(lines()).toEqual(POLITE);
    await tapAll(POLITE);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("radio", { name: "Casual" }));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(lines()).toEqual(CASUAL);
    await tapAll(CASUAL);
  });

  it("uses the casual set from the start when that was chosen before", async () => {
    saved({ "onbeat:floor-tone": "casual" });
    await startWithMaya();
    await openFloor();
    expect(lines()).toEqual(CASUAL);
  });

  it("is separate from the reactions the model picks, and is not saved as a phrase or learned from", async () => {
    saved(OPTED_INTO_NOTES);
    const addPhrase = vi.spyOn(MemoryStore.prototype, "addPhrase");
    await startWithMaya();
    await partnerSays("What size?");
    answerWithReaction("Thanks!");
    expect(screen.getByRole("group", { name: "Quick reactions" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Quick reactions" })).queryByRole("button", { name: "Ha!" })).toBeNull();
    await openFloor();
    await user.click(bar().getByRole("button", { name: "Wait, I have more." }));
    expect(addPhrase).not.toHaveBeenCalled();
    addPhrase.mockRestore();
  });

  it("stays on screen while the other person is talking and while the user types", async () => {
    await startWithMaya();
    act(() => h.hear("partial", "What size would"));
    await user.type(screen.getByLabelText("Type a reply"), "Lar");
    expect(lines()).toHaveLength(1);
    await openFloor();
    expect(lines()).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Fewer phrases" })).toHaveAttribute("aria-expanded", "true");
  });

  /** The real hearing engine, with a fake worker and microphone, stands in for the page's hearing. */
  async function withRealHearing() {
    const worker = {
      sent: [] as { type: string }[],
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null,
      postMessage(m: { type: string }) {
        this.sent.push(m);
      },
      terminate() {},
      reply(m: unknown) {
        act(() => this.onmessage?.({ data: m } as MessageEvent));
      },
    };
    let feedMic: (samples: Float32Array, level: number) => void = () => {};
    const engine = new HearingEngine({
      createWorker: () => worker,
      openMic: async (onChunk) => {
        feedMic = onChunk;
        return { stop: () => {} };
      },
      model: "moonshine",
    });
    const saved = { on: h.hearing.on, pause: h.hearing.pause, resume: h.hearing.resume, mute: h.hearing.mute, unmute: h.hearing.unmute };
    Object.assign(h.hearing, {
      on: engine.on.bind(engine),
      pause: engine.pause.bind(engine),
      resume: engine.resume.bind(engine),
      mute: engine.mute.bind(engine),
      unmute: engine.unmute.bind(engine),
    });
    return {
      worker,
      engine,
      feed: () => feedMic(new Float32Array(4), 0.5),
      audioSent: () => worker.sent.filter((m) => m.type === "audio").length,
      listen: async () => {
        await act(async () => {
          await engine.start();
        });
        worker.reply({ type: "ready" });
      },
      restore: () => Object.assign(h.hearing, saved),
    };
  }

  it("a floor-bar tap while they talk keeps what they said so far, and the turn still completes after the line", async () => {
    const real = await withRealHearing();
    try {
      await startWithMaya();
      await real.listen();
      real.worker.reply({ type: "speechStart" });
      real.worker.reply({ type: "partial", text: "What size would", ms: 50 });
      expect(screen.getByText("What size would…")).toBeInTheDocument();

      await openFloor();
      await user.click(bar().getByRole("button", { name: "Mm-hmm." }));
      // The caption stays, and the worker is neither reset nor fed the app's own voice.
      expect(screen.getByText("What size would…")).toBeInTheDocument();
      expect(real.worker.sent.some((m) => m.type === "reset")).toBe(false);
      real.feed();
      expect(real.audioSent()).toBe(0);

      act(() => h.emit("end", "Mm-hmm."));
      real.worker.reply({ type: "turnEnd", text: "What size would you like?", endedAt: Date.now(), ms: 50 });
      expect(screen.getByText("What size would you like?")).toBeInTheDocument();
      expect(screen.queryByText("(still talking)")).not.toBeInTheDocument();
    } finally {
      real.restore();
    }
  });

  it("a reaction while they talk keeps their caption too, but a reply of the user's own still pauses and clears it", async () => {
    const real = await withRealHearing();
    try {
      await startWithMaya();
      await real.listen();
      real.worker.reply({ type: "partial", text: "What size would", ms: 50 });
      act(() => h.requests.at(-1)?.onUpdate({ replies: [reply("Large, please.")], reactions: [{ id: "r1", text: "Thanks!" }], done: true }));
      await user.click(screen.getByRole("button", { name: "Thanks!" }));
      expect(screen.getByText("What size would…")).toBeInTheDocument();
      act(() => h.emit("end", "Thanks!"));

      await user.click(screen.getByRole("button", { name: "Large, please." }));
      expect(screen.queryByText("What size would…")).not.toBeInTheDocument();
    } finally {
      real.restore();
    }
  });

  it("waiting for the voice for a floor line doesn't clear the caption either", async () => {
    const real = await withRealHearing();
    try {
      await startWithMaya();
      await real.listen();
      real.worker.reply({ type: "partial", text: "What size would", ms: 50 });
      await openFloor();
      await user.click(bar().getByRole("button", { name: "Wait, I have more." }));
      act(() => h.emit("waiting", true));
      act(() => h.emit("waiting", false));
      expect(screen.getByText("What size would…")).toBeInTheDocument();
      expect(real.worker.sent.some((m) => m.type === "reset")).toBe(false);
    } finally {
      real.restore();
    }
  });

  it("auto-hold speaks once per partner turn only when enabled", async () => {
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    const box = screen.getByLabelText("Type a reply");
    act(() => h.hear("speechStart", 1_000));
    act(() => h.hear("partial", "What size would"));
    await user.type(box, "Lar");
    expect(speak).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("checkbox", { name: "Auto-hold when I start typing" }));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await user.type(box, "ge");
    expect(speak.mock.calls).toEqual([["Please wait, I'm typing."]]);
    expect(lastLine()).toHaveTextContent("Please wait, I'm typing.");
    await user.type(box, ", please");
    expect(speak).toHaveBeenCalledTimes(1);

    // The next time they talk, typing holds again.
    act(() => h.emit("end", "Please wait, I'm typing."));
    act(() => h.hear("turnEnd", { text: "What size would you like?", endedAt: 2_000 }));
    act(() => h.hear("speechStart", 5_000));
    act(() => h.hear("partial", "Anything else"));
    await user.type(box, "!");
    expect(speak).toHaveBeenCalledTimes(2);
    speak.mockRestore();
  });

  it("auto-hold uses the casual wording when that is the tone", async () => {
    saved({ "onbeat:auto-hold": "on", "onbeat:floor-tone": "casual" });
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    act(() => h.hear("partial", "What size would"));
    await user.type(screen.getByLabelText("Type a reply"), "L");
    expect(speak.mock.calls).toEqual([["Hold on, typing."]]);
    speak.mockRestore();
  });
});

describe("ConversationScreen caption size", () => {
  const scale = () => screen.getByRole("region", { name: "Conversation" }).style.getPropertyValue("--caption-scale");
  const choose = async (name: string) => {
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("radio", { name }));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
  };

  it("caption size applies the scale", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    expect(scale()).toBe("1");
    await choose("Large");
    expect(scale()).toBe("1.25");
    await choose("Extra large");
    expect(scale()).toBe("1.5");
    await choose("Small");
    expect(scale()).toBe("0.875");
    await choose("Medium");
    expect(scale()).toBe("1");
  });

  it("starts at the size that was chosen before", async () => {
    saved({ "onbeat:caption-size": "xl" });
    await startWithMaya();
    expect(scale()).toBe("1.5");
  });
});

describe("ConversationScreen capacity", () => {
  const maxWords = () => h.clientDeps.at(-1)!.maxWords!();
  const checkIn = () => screen.queryByRole("group", { name: "How is your energy today?" });
  const replyButtons = () => within(document.getElementById("replies")!).getAllByRole("listitem").flatMap((li) => within(li).queryAllByRole("button"));

  it("asks the reply client for the longest reply the open profile can take, read each time it asks", async () => {
    await setUpPriya();
    expect(maxWords()).toBe(25);
    await user.click(await screen.findByRole("button", { name: /^Skip/ }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("checkbox", { name: "Fewer, simpler replies" }));
    expect(maxWords()).toBe(12);
    await user.click(screen.getByRole("checkbox", { name: "Fewer, simpler replies" }));
    expect(maxWords()).toBe(25);
  });

  it("starts with short reading when Fewer, simpler replies was on before abilities existed", async () => {
    saved({ "onbeat:simple-language": "on" });
    await setUpPriya();
    await waitFor(() => expect(maxWords()).toBe(12));
    await user.click(screen.getByRole("button", { name: /^Skip/ }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("checkbox", { name: "Fewer, simpler replies" })).toBeChecked();
  });

  it("saves what the setup step chose and applies it", async () => {
    render(<ConversationScreen />);
    await user.type(await screen.findByLabelText("What's your name?"), "Priya{Enter}");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "How do you use your phone or computer?" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "How do you talk, hear and see?" })).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Short sentences" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByRole("heading", { name: "Replies" });
    await waitFor(() => expect(maxWords()).toBe(12));
  });

  it("asks about energy once, and a demo is never asked", async () => {
    await startWithMaya();
    expect(checkIn()).toBeNull();
  });

  it("does not ask on the first day: the first spoken line comes first; a profile first opened earlier is asked", async () => {
    h.firstDay.today = true;
    await setUpPriya();
    expect(await screen.findByLabelText("Type a reply")).toBeInTheDocument();
    expect(checkIn()).toBeNull();
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    expect(checkIn()).toBeNull();
  });

  it("shows the energy question after setup: three big buttons and Skip", async () => {
    await setUpPriya();
    const group = within(await screen.findByRole("group", { name: "How is your energy today?" }));
    expect(group.getAllByRole("button").map((b) => b.textContent)).toEqual(["Good", "Okay", "Low", "Skip"]);
  });

  it("Skip stores nothing and the question does not come back", async () => {
    await setUpPriya();
    await user.click(await screen.findByRole("button", { name: /^Skip/ }));
    expect(checkIn()).toBeNull();
    expect(maxWords()).toBe(25);
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    expect(checkIn()).toBeNull();
    expect(replyButtons()).toHaveLength(3);
  });

  it("Low shows two replies at a time, in bigger buttons, and keys 1 and 2 only", async () => {
    await setUpPriya();
    await user.click(await screen.findByRole("button", { name: "Low" }));
    expect(checkIn()).toBeNull();
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    expect(replyButtons().map((b) => b.textContent)).toEqual([expect.stringContaining("Large."), expect.stringContaining("Medium.")]);
    expect(screen.queryByRole("button", { name: /Small\./ })).not.toBeInTheDocument();
    for (const b of replyButtons()) expect(b).toHaveStyle({ minHeight: "92px" });
    // The third reply is not on screen, so its key does nothing.
    const speak = vi.spyOn(h.voice, "speak");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "3", code: "Digit3" }));
    });
    expect(speak).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", code: "Digit2" }));
    });
    expect(speak).toHaveBeenCalledWith("Medium.");
    speak.mockRestore();
    expect(maxWords()).toBe(8);
  });

  it("with a switch scanning by itself, Stop is one step away while a reply is speaking", async () => {
    render(<ConversationScreen />);
    await user.type(await screen.findByLabelText("What's your name?"), "Priya{Enter}");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("radio", { name: "A switch" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByRole("heading", { name: "Replies" });
    // The energy question is the first thing a switch reaches, since it waits for an answer.
    const status = () => within(screen.getByRole("group", { name: "Switch controls" })).getByRole("status");
    await waitFor(() => expect(status()).toHaveTextContent("Questions"));
    await user.click(await screen.findByRole("button", { name: /^Skip/ }));
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    await waitFor(() => expect(status()).toHaveTextContent("Replies"));

    await user.click(screen.getByRole("button", { name: "Large." }));
    expect(screen.getByRole("button", { name: "Stop saying: Large." })).toBeInTheDocument();
    // Speech has started: the highlight is on Stop, and a bar button of its own is there too.
    await waitFor(() => expect(status()).toHaveTextContent("Stop"));
    // The top bar's Stop is there too, so the switch bar's own is picked out of the bar.
    expect(within(screen.getByRole("group", { name: "Switch controls" })).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    // Speaking a line clears the voice first; only what comes after is the switch's doing.
    vi.mocked(h.voice.stop).mockClear();
    // One press of the switch (any key in auto mode) stops it.
    act(() => {
      fireEvent.keyDown(document.body, { key: "x", code: "KeyX" });
    });
    expect(h.voice.stop).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("with a switch, the bar's own Stop button stops speech", async () => {
    render(<ConversationScreen />);
    await user.type(await screen.findByLabelText("What's your name?"), "Priya{Enter}");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("radio", { name: "A switch" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByRole("heading", { name: "Replies" });
    await user.click(await screen.findByRole("button", { name: /^Skip/ }));
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    await user.click(screen.getByRole("button", { name: "Large." }));
    const stopButton = await within(screen.getByRole("group", { name: "Switch controls" })).findByRole("button", { name: "Stop" });
    vi.mocked(h.voice.stop).mockClear();
    await user.click(stopButton);
    expect(h.voice.stop).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("Good changes nothing", async () => {
    await setUpPriya();
    await user.click(await screen.findByRole("button", { name: "Good" }));
    await partnerSays("What size?");
    answer("Large.", "Medium.", "Small.");
    expect(replyButtons()).toHaveLength(3);
    expect(maxWords()).toBe(25);
  });
});

describe("ConversationScreen privacy sheet", () => {
  const sheet = () => within(screen.getByRole("dialog", { name: "Before you listen" }));
  const stored = () => ({
    captions: localStorage.getItem("onbeat:cloud-captions"),
    notes: localStorage.getItem("onbeat:learning"),
    asked: localStorage.getItem("onbeat:privacy-asked"),
  });

  it("privacy sheet appears on first Listen, preselects stored values, changes nothing until confirmed", async () => {
    asking({ "onbeat:cloud-captions": "on" });
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    // Nothing is heard until the choices are saved.
    expect(h.hearing.start).not.toHaveBeenCalled();
    expect(sheet().getByRole("checkbox", { name: "Clearer captions" })).toBeChecked();
    expect(sheet().getByRole("checkbox", { name: "Suggest notes from my conversations" })).not.toBeChecked();

    await user.click(sheet().getByRole("checkbox", { name: "Clearer captions" }));
    await user.click(sheet().getByRole("checkbox", { name: "Suggest notes from my conversations" }));
    expect(stored()).toEqual({ captions: "on", notes: null, asked: null });
    expect(h.hearing.start).not.toHaveBeenCalled();

    await user.click(sheet().getByRole("button", { name: "Save and listen" }));
    expect(stored()).toEqual({ captions: "off", notes: "on", asked: "yes" });
    expect(h.hearing.start).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("Before you listen")).toBeNull());
  });

  it("offers both choices off to someone who has never chosen", async () => {
    asking();
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    expect(sheet().getByRole("checkbox", { name: "Clearer captions" })).not.toBeChecked();
    expect(sheet().getByRole("checkbox", { name: "Suggest notes from my conversations" })).not.toBeChecked();
    await user.click(sheet().getByRole("button", { name: "Save and listen" }));
    expect(stored()).toEqual({ captions: "off", notes: "off", asked: "yes" });
    expect(h.hearing.start).toHaveBeenCalledTimes(1);
  });

  it("asks once: later presses of Listen go straight to listening", async () => {
    asking();
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    await user.click(sheet().getByRole("button", { name: "Save and listen" }));
    await waitFor(() => expect(screen.queryByText("Before you listen")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Listen" }));
    expect(screen.queryByText("Before you listen")).toBeNull();
    expect(h.hearing.start).toHaveBeenCalledTimes(2);
  });

  it("closing the sheet changes nothing, does not listen, and asks again next time", async () => {
    asking({ "onbeat:learning": "off" });
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    await user.click(sheet().getByRole("checkbox", { name: "Clearer captions" }));
    await user.click(sheet().getByRole("button", { name: "Close privacy choices" }));
    await waitFor(() => expect(screen.queryByText("Before you listen")).toBeNull());
    expect(stored()).toEqual({ captions: null, notes: "off", asked: null });
    expect(h.hearing.start).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    expect(sheet().getByRole("checkbox", { name: "Clearer captions" })).not.toBeChecked();
  });

  it("choosing notes in the sheet lets them be learned", async () => {
    asking();
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    await user.click(sheet().getByRole("checkbox", { name: "Suggest notes from my conversations" }));
    await user.click(sheet().getByRole("button", { name: "Save and listen" }));
    await partnerSays("Your new carer Ana starts on Monday.");
    await partnerSays("She comes on weekday mornings.");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
  });

  it("learns nothing when notes were left off in the sheet", async () => {
    asking();
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Listen" }));
    await user.click(sheet().getByRole("button", { name: "Save and listen" }));
    await partnerSays("Your new carer Ana starts on Monday.");
    await partnerSays("She comes on weekday mornings.");
    hidePage();
    await new Promise((r) => setTimeout(r, 50));
    expect(h.learnBodies).toHaveLength(0);
  });

  it("does not ask when stopping", async () => {
    asking();
    await startWithMaya();
    act(() => {
      h.hearing.status = "listening";
      h.hear("status", "listening");
    });
    await user.click(screen.getByRole("button", { name: "Listen" }));
    expect(h.hearing.stop).toHaveBeenCalled();
    expect(screen.queryByText("Before you listen")).toBeNull();
  });
});

describe("ConversationScreen captions indicator", () => {
  // The server has said which service it uses.
  beforeEach(() => resetCaptionService("deepgram"));
  afterEach(() => resetCaptionService());
  const listening = () =>
    act(() => {
      h.hearing.status = "listening";
      h.hear("status", "listening");
    });

  it("says Captions use Deepgram, and announces it, while listening with Clearer captions on", async () => {
    saved({ "onbeat:cloud-captions": "on" });
    await startWithMaya();
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
    listening();
    expect(screen.getByText("Captions use Deepgram")).toBeVisible();
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Captions use Deepgram"), { timeout: 2000 });
  });

  it("names ElevenLabs when that is the service the server uses", async () => {
    resetCaptionService("elevenlabs");
    saved({ "onbeat:cloud-captions": "on" });
    await startWithMaya();
    listening();
    expect(screen.getByText("Captions use ElevenLabs")).toBeVisible();
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Captions use ElevenLabs"), { timeout: 2000 });
  });

  it("does not say it with Clearer captions off", async () => {
    await startWithMaya();
    listening();
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
  });

  it("follows the Clearer captions setting while listening", async () => {
    await startWithMaya();
    listening();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("checkbox", { name: "Clearer captions" }));
    expect(screen.getByText("Captions use Deepgram")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Clearer captions" }));
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
  });
});

describe("ConversationScreen off the record", () => {
  beforeEach(() => resetCaptionService("deepgram"));
  afterEach(() => resetCaptionService());
  const toggle = () => screen.getByRole("button", { name: "Off the record" });

  it("off the record blocks learning queueing", async () => {
    saved(OPTED_INTO_NOTES);
    await setUpPriya();
    await partnerSays("Your old carer Ben has left.");
    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    await partnerSays("Your new carer Ana starts on Monday.");
    await user.type(screen.getByLabelText("Type a reply"), "Great, thanks for telling me{Enter}");
    await partnerSays("She comes on weekday mornings.");
    hidePage();
    await new Promise((r) => setTimeout(r, 50));
    // Neither what was said off the record nor what was waiting before it is sent.
    expect(h.learnBodies).toHaveLength(0);

    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    await partnerSays("Your physio moved to Thursdays.");
    await partnerSays("Same time as before.");
    hidePage();
    await waitFor(() => expect(h.learnBodies).toHaveLength(1));
    expect(h.learnBodies[0].lines.map((l) => l.text)).toEqual(["Your physio moved to Thursdays.", "Same time as before."]);
  });

  it("keeps no phrase and drops no cache for what is said off the record", async () => {
    const { SuggestClient } = await import("@/lib/suggest/client");
    const addPhrase = vi.spyOn(MemoryStore.prototype, "addPhrase");
    const clearCache = vi.spyOn(SuggestClient.prototype, "clearCache");
    await startWithMaya();
    await userEvent.click(toggle());
    clearCache.mockClear();
    await partnerSays("What size?");
    answer("Large, please.");
    await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
    await new Promise((r) => setTimeout(r, 50));
    expect(addPhrase).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
    addPhrase.mockRestore();
    clearCache.mockRestore();
  });

  it("says so under the top bar while it is on, on a wide screen", async () => {
    await startWithMaya();
    // The announcement is a separate, screen-reader-only copy outside the top bar.
    const topBar = () => within(screen.getByRole("banner"));
    const line = "Off the record. No notes are suggested and captions stay on this device.";
    expect(topBar().queryByText(line)).toBeNull();
    await user.click(toggle());
    expect(topBar().getByText(line)).toBeVisible();
    await user.click(toggle());
    expect(topBar().queryByText(line)).toBeNull();
  });

  it("is never saved: a new visit starts on the record", async () => {
    await startWithMaya();
    await user.click(toggle());
    // The only other thing kept is how many sessions this device has opened (it fades the Emergency button's word), not anything about the page.
    expect(Object.keys(localStorage).filter((k) => k !== "onbeat:sessions")).toEqual(["onbeat:privacy-asked"]);
    expect(localStorage.getItem("onbeat:privacy-asked")).toBe("yes");
  });

  it("turns Clearer captions off for the conversation without changing the setting", async () => {
    saved({ "onbeat:cloud-captions": "on" });
    await startWithMaya();
    act(() => {
      h.hearing.status = "listening";
      h.hear("status", "listening");
    });
    expect(screen.getByText("Captions use Deepgram")).toBeVisible();
    await user.click(toggle());
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
    expect(localStorage.getItem("onbeat:cloud-captions")).toBe("on");
    await user.click(toggle());
    expect(screen.getByText("Captions use Deepgram")).toBeVisible();
  });

  it("says when it starts and ends", async () => {
    await startWithMaya();
    await user.click(toggle());
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Off the record. No notes are suggested and captions stay on this device."), { timeout: 2000 });
    await user.click(toggle());
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Back on the record."), { timeout: 2000 });
  });
});

describe("measurement calls", () => {
  // The log is off until chosen: this is someone who chose it.
  beforeEach(() => saved({ "onbeat:metrics": "on" }));
  const types = () => h.logged.map((e) => e.type);

  it("logs the partner's turn end and the replies shown for it, once", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    expect(types()).toEqual(["partner_turn_end"]);
    answer("Large, please.", "Medium, please.");
    expect(types()).toEqual(["partner_turn_end", "replies_shown"]);
    // More of the same answer streaming in is not another showing.
    act(() => h.requests.at(-1)!.onUpdate({ replies: [reply("Large, please."), reply("Medium, please."), reply("Small.")], reactions: [], done: true }));
    expect(types()).toEqual(["partner_turn_end", "replies_shown"]);
  });

  it("logs a tapped reply as accepted with its place, then the audio starting", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.", "Medium, please.");
    await user.click(screen.getByRole("button", { name: "Medium, please." }));
    const chosen = h.logged.find((e) => e.type === "reply_chosen");
    expect(chosen).toMatchObject({ index: 1, mode: "accepted" });
    expect(types().slice(-2)).toEqual(["reply_chosen", "audio_start"]);
  });

  it("logs a typed line as typed", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.", "Medium, please.");
    await user.type(screen.getByLabelText("Type a reply"), "My stomach hurts{Enter}");
    expect(h.logged.findLast((e) => e.type === "reply_chosen")).toMatchObject({ index: null, mode: "typed" });
  });

  it("logs a shown reply with words added as edited", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.", "Medium, please.");
    await user.type(screen.getByLabelText("Type a reply"), "Large, please, and a straw{Enter}");
    expect(h.logged.findLast((e) => e.type === "reply_chosen")).toMatchObject({ index: 0, mode: "edited" });
  });

  it("logs a floor line as floor_used, with no pick, and a reaction as neither", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answerWithReaction("Mm-hmm");
    h.logged.length = 0;
    // The floor bar leaves out a line that is also a reaction, so Mm-hmm is not on screen twice.
    expect(screen.queryByRole("button", { name: "Mm-hmm." })).toBeNull();
    await openFloor();
    await user.click(screen.getByRole("button", { name: "Ha!" }));
    expect(types()).toEqual(["floor_used", "audio_start"]);
    h.logged.length = 0;
    await user.click(screen.getByRole("button", { name: "Mm-hmm" }));
    expect(types()).toEqual(["audio_start"]);
  });

  it("keeps response gaps only while logging is on", async () => {
    const heardTurn = async () => {
      act(() => {
        h.hear("speechStart", Date.now() - 1500);
        h.hear("turnEnd", { text: "What size?", startedAt: Date.now() - 1500, endedAt: Date.now() - 100 });
      });
      await waitFor(() => expect(h.requests.length).toBeGreaterThan(0));
      answer("Large, please.");
    };
    await startWithMaya();
    await heardTurn();
    expect(localStorage.getItem("onbeat:gaps")).not.toBeNull();
    expect(h.logged.map((e) => e.type)).toEqual(["partner_turn_end", "replies_shown"]);
    expect(h.logged[0].at).toBeLessThan(Date.now());
  });

  it("keeps no response gaps while logging is off", async () => {
    saved();
    await startWithMaya();
    act(() => {
      h.hear("speechStart", Date.now() - 1500);
      h.hear("turnEnd", { text: "What size?", startedAt: Date.now() - 1500, endedAt: Date.now() - 100 });
    });
    await waitFor(() => expect(h.requests.length).toBeGreaterThan(0));
    answer("Large, please.");
    expect(localStorage.getItem("onbeat:gaps")).toBeNull();
  });

  it("never gives the log any words", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    answer("Large, please.");
    await user.click(screen.getByRole("button", { name: "Large, please." }));
    await user.type(screen.getByLabelText("Type a reply"), "My stomach hurts{Enter}");
    expect(JSON.stringify(h.logged)).not.toMatch(/size|Large|stomach/i);
  });
});

describe("ConversationScreen restore after a reload", () => {
  const KEY = "onbeat.session";
  const stored = () => {
    const raw = sessionStorage.getItem(KEY);
    return raw === null ? null : (JSON.parse(raw) as { profileId: string; placeId?: string; partnerId?: string; lines: { who: string; text: string }[] });
  };
  /** The save is debounced: wait until it has been written. */
  const waitForSave = (lines: number) => waitFor(() => expect(stored()?.lines).toHaveLength(lines), { timeout: 2000 });
  /** A reload: the page is gone, a new one opens, and the demo is picked again. */
  async function reloadInto(persona: RegExp) {
    cleanup();
    h.requests.length = 0;
    render(<ConversationScreen />);
    await user.click(await screen.findByRole("button", { name: "Try a demo first" }));
    await user.click(await screen.findByRole("button", { name: persona }));
    await screen.findByRole("heading", { name: "Replies" });
  }

  it("puts back the lines and the place and person after a reload", async () => {
    await startWithMaya();
    await user.selectOptions(screen.getByLabelText("Place"), "m-home");
    await user.selectOptions(screen.getByLabelText("Talking with"), "m-leila");
    await partnerSays("What size?");
    await user.type(screen.getByLabelText("Type a reply"), "Large, please.{Enter}");
    await waitForSave(2);

    await reloadInto(/^Maya/);
    const thread = within(screen.getByRole("list", { name: "Conversation lines" }));
    expect(thread.getByText("What size?")).toBeInTheDocument();
    expect(thread.getByText("Large, please.")).toBeInTheDocument();
    expect(screen.getByLabelText("Place")).toHaveValue("m-home");
    expect(screen.getByLabelText("Talking with")).toHaveValue("m-leila");
    // The reply to the last thing they said is asked for again.
    await waitFor(() => expect(h.requests.length).toBeGreaterThan(0));
  });

  it("does not buzz for a line put back by a reload, even one that came from their phone", async () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    try {
      await startWithMaya();
      await partnerSays("What size?");
      await waitForSave(1);
      const saved = JSON.parse(sessionStorage.getItem(KEY)!);
      saved.lines[0].via = "Typed on Sam's phone";
      saved.lines[0].untrusted = true;
      sessionStorage.setItem(KEY, JSON.stringify(saved));
      act(() => setBuzz(true));
      await reloadInto(/^Maya/);
      expect(within(screen.getByRole("list", { name: "Conversation lines" })).getByText("What size?")).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 100));
      expect(vibrate).not.toHaveBeenCalled();
    } finally {
      act(() => setBuzz(false));
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    }
  });

  it("keeps the place and person when nothing has been said yet", async () => {
    await startWithMaya();
    await user.selectOptions(screen.getByLabelText("Place"), "m-home");
    await waitFor(() => expect(stored()?.placeId).toBe("m-home"));
    await reloadInto(/^Maya/);
    expect(screen.getByLabelText("Place")).toHaveValue("m-home");
  });

  it("ignores a conversation saved for another profile", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await waitForSave(1);

    await reloadInto(/^Tom/);
    expect(screen.queryByText("What size?")).toBeNull();
    expect(screen.getByLabelText("Place")).toHaveValue("t-pharmacy");
  });

  it("ignores a conversation saved more than 15 minutes ago", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await waitForSave(1);
    sessionStorage.setItem(KEY, JSON.stringify({ ...stored(), v: 1, savedAt: Date.now() - 15 * 60_000 - 1 }));

    await reloadInto(/^Maya/);
    expect(screen.queryByText("What size?")).toBeNull();
  });

  it("saves nothing while off the record, removes what was saved, and leaves off-the-record lines out afterwards", async () => {
    await startWithMaya();
    await partnerSays("Before.");
    await waitForSave(1);

    await user.click(screen.getByRole("button", { name: "Off the record" }));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await partnerSays("Private.");
    await user.selectOptions(screen.getByLabelText("Place"), "m-home");
    await new Promise((r) => setTimeout(r, 600));
    expect(sessionStorage.getItem(KEY)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Off the record" }));
    await partnerSays("After.");
    await waitFor(() => expect(stored()).not.toBeNull(), { timeout: 2000 });
    await waitFor(() => expect(stored()!.lines.map((l) => l.text)).toEqual(["Before.", "After."]), { timeout: 2000 });
  });

  it("clears it on New conversation, but keeps the place and person", async () => {
    await startWithMaya();
    await user.selectOptions(screen.getByLabelText("Place"), "m-home");
    await partnerSays("What size?");
    await waitForSave(1);

    await user.click(screen.getByRole("button", { name: "New conversation" }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(stored()?.lines ?? []).toHaveLength(0), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 500));
    expect(stored()?.lines ?? []).toHaveLength(0);

    await reloadInto(/^Maya/);
    expect(screen.queryByText("What size?")).toBeNull();
    expect(screen.getByLabelText("Place")).toHaveValue("m-home");
  });

  it("keeps the words of a line as they were on the record when off-the-record speech carries it on", async () => {
    const piece = (text: string, startedAt: number, endedAt: number) => act(() => h.hear("turnEnd", { text, startedAt, endedAt }));
    await startWithMaya();
    piece("So the physio", 1_000, 2_000);
    await waitForSave(1);
    await user.click(screen.getByRole("button", { name: "Off the record" }));
    piece("moved to Thursdays", 3_000, 4_000);
    expect(screen.getByText("So the physio moved to Thursdays")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 600));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    // Back on the record: the joined line is still saved as it was said on the record.
    await user.click(screen.getByRole("button", { name: "Off the record" }));
    await waitFor(() => expect(stored()?.lines.map((l) => l.text)).toEqual(["So the physio"]), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 600));
    expect(stored()!.lines.map((l) => l.text)).toEqual(["So the physio"]);
    // Carried on again on the record: the words said off it still stay out.
    piece("next week", 5_000, 6_000);
    expect(screen.getByText("So the physio moved to Thursdays next week")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 600));
    expect(stored()!.lines.map((l) => l.text)).toEqual(["So the physio"]);
  });

  it("never files one profile's lines under another when switching inside the save delay", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    await user.click(screen.getByRole("button", { name: "Try another demo" }));
    await user.click(await screen.findByRole("button", { name: /^Tom/ }));
    await screen.findByRole("heading", { name: "Replies" });
    await new Promise((r) => setTimeout(r, 700));
    const snap = stored();
    expect(snap?.lines ?? []).toHaveLength(0);
    expect(snap?.profileId ?? "demo:tom").toBe("demo:tom");
  });

  it("says the demo ended after a reload, and how to keep notes", async () => {
    await startWithMaya();
    cleanup();
    render(<ConversationScreen />);
    const notice = await screen.findByText("The demo ended. Nothing in it was saved. To keep your notes, make your own profile below.");
    expect(notice).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  it("says the demo ended when you make your own profile, and says who is in use", async () => {
    await startWithMaya();
    await fromMenu("Demo: Maya", "Set up your own profile");
    await fillSetup("Priya");
    expect(await screen.findByText("The demo ended. Nothing in it was saved. Now using Priya.")).toBeVisible();
  });

  it("reads off the record at mount: nothing is put back and what was saved is removed", async () => {
    await startWithMaya();
    await partnerSays("What size?");
    await waitForSave(1);
    setOffTheRecord(true);
    await reloadInto(/^Maya/);
    expect(screen.queryByText("What size?")).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe("situation packs", () => {
  it("asks for replies in the situation the person picked, and in none after they clear it", async () => {
    await startWithMaya();
    await user.selectOptions(screen.getByLabelText("Situation"), "pharmacy");
    await waitFor(() => expect(liveRegion()).toHaveTextContent("Situation: Pharmacy."));
    await partnerSays("Which pharmacy do you use?");
    expect(h.requests.at(-1)!.input.situation).toBe("pharmacy");
    await user.selectOptions(screen.getByLabelText("Situation"), "");
    await waitFor(() => expect(h.requests.at(-1)!.input.situation).toBeUndefined());
  });

  it("starts with no situation for another person, and the gutter chip shows the icon only", async () => {
    await startWithMaya();
    await user.selectOptions(screen.getByLabelText("Situation"), "pharmacy");
    const chip = screen.getByLabelText("Situation").parentElement!;
    expect(chip).toHaveAttribute("title", "Situation: Pharmacy");
    // Beside the conversation column the name is under the icon, in words (UX2-F6).
    expect(chip.firstElementChild).toHaveTextContent("Pharmacy");
    await user.click(screen.getByRole("button", { name: "Demo: Maya" }));
    await user.click(screen.getByRole("button", { name: "Try another demo" }));
    await user.click(await screen.findByRole("button", { name: /^Tom/ }));
    await screen.findByRole("heading", { name: "Replies" });
    expect(screen.getByLabelText("Situation")).toHaveValue("");
  });

  it("gives the agent the situation and the device's date and time", async () => {
    const bodies: { pack?: string; localNow?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (!String(url).endsWith("/api/agent")) return new Response("", { status: 200 });
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(encodeEvent({ t: "stop", reason: "done" }), { status: 200, headers: { "content-type": "application/x-ndjson" } });
      }),
    );
    await setUpPriya();
    await user.selectOptions(screen.getByLabelText("Situation"), "doctor");
    await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    await user.type(await screen.findByLabelText("What do you need?"), "Get me ready for the visit{Enter}");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].pack).toBe("doctor");
    expect(bodies[0].localNow).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("offers the pack's phrases, one tap to say each", async () => {
    await startWithMaya();
    expect(screen.queryByRole("group", { name: /^Phrases for/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText("Situation"), "doctor");
    const speak = vi.spyOn(h.voice, "speak");
    const group = within(screen.getByRole("group", { name: "Phrases for Doctor" }));
    await user.click(group.getByRole("button", { name: "Can you write that down?" }));
    expect(speak).toHaveBeenCalledWith("Can you write that down?");
    speak.mockRestore();
  });
});

describe("the emergency button", () => {
  class Utterance {
    lang = "";
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }
  let speak: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is on the conversation screen and says its words in the device voice with the network off", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetchSpy = vi.fn(async () => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetchSpy);
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "Emergency" }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect((speak.mock.calls[0][0] as Utterance).text).toMatch(/I need help/);
    // The app's own voice is stopped first, and nothing goes out on the network.
    expect(h.voice.stop).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Call 911" })).toHaveAttribute("href", "tel:911");
    online.mockRestore();
  });

  it("says the profile's own message and offers its contacts, as edited in Settings", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const message = await screen.findByRole("textbox", { name: "Emergency message" });
    await user.clear(message);
    await user.type(message, "I had a stroke. Call my brother.");
    await user.click(screen.getByRole("button", { name: "Add a contact" }));
    await user.type(screen.getByRole("textbox", { name: "Contact 1 name" }), "Omar");
    await user.type(screen.getByRole("textbox", { name: "Contact 1 phone" }), "555 0100");
    await user.click(screen.getByRole("button", { name: "Save emergency card" }));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await user.click(screen.getByRole("button", { name: "Emergency" }));
    expect((speak.mock.calls.at(-1)![0] as Utterance).text).toBe("I had a stroke. Call my brother.");
    expect(screen.getByRole("link", { name: "Call Omar" })).toHaveAttribute("href", "tel:5550100");
  });

  it("keeps the emergency editor away until the stored card has been read, even after the button has become ready", async () => {
    const { ProfileRegistry } = await import("@/lib/profiles/registry");
    const { memoryKeyValue } = await import("@/lib/profiles/kv");
    const { READ_WAIT_MS } = await import("@/harness/emergency/use-emergency");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = memoryKeyValue();
    // Reading the stored card is slow; everything else answers at once.
    const slow = { ...base, get: async <T,>(key: string) => (key.includes("emergency") ? (await gate, base.get<T>(key)) : base.get<T>(key)) };
    vi.spyOn(browserMemory, "getBrowserRegistry").mockImplementationOnce(async () => ProfileRegistry.open(slow));
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await screen.findByRole("heading", { name: "Settings" });
    // The wait that makes the button usable has run out, but the editor still has nothing real to start from.
    await new Promise((r) => setTimeout(r, READ_WAIT_MS + 200));
    expect(screen.getByRole("button", { name: "Emergency" })).toBeEnabled();
    expect(screen.queryByRole("textbox", { name: "Emergency message" })).toBeNull();
    await act(async () => release());
    expect(await screen.findByRole("textbox", { name: "Emergency message" })).toBeVisible();
  });

  it("tells you in Settings when the stored card cannot be read, and offers another try instead of an editor", async () => {
    const { ProfileRegistry } = await import("@/lib/profiles/registry");
    const { memoryKeyValue } = await import("@/lib/profiles/kv");
    let broken = true;
    const base = memoryKeyValue();
    const flaky = { ...base, get: async <T,>(key: string) => (key.includes("emergency") && broken ? Promise.reject(new Error("locked")) : base.get<T>(key)) };
    vi.spyOn(browserMemory, "getBrowserRegistry").mockImplementationOnce(async () => ProfileRegistry.open(flaky));
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByText("Couldn’t open your emergency card. Try again.".replace("’", "'"))).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Emergency message" })).toBeNull();
    broken = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("textbox", { name: "Emergency message" })).toBeVisible();
  });

  it("is on setup too, and on the other main screens once a profile exists", async () => {
    render(<ConversationScreen />);
    // Setup: no profile yet, and Emergency is still in reach.
    await screen.findByLabelText("What's your name?");
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
    await fillSetup("Priya");
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "Your notes" }));
    await screen.findByRole("heading", { name: /notes/i });
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Done" }));

    await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    await screen.findByRole("heading", { name: "Ask OnBeat" });
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Back" }));

    await user.click(screen.getByRole("button", { name: "Priya" }));
    await user.click(screen.getByRole("button", { name: "New profile" }));
    await screen.findByLabelText("What's your name?");
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
  });

  it("is not on the demo picker", async () => {
    render(<ConversationScreen />);
    await user.click(await screen.findByRole("button", { name: "Try a demo first" }));
    await screen.findByRole("button", { name: /^Maya/ });
    expect(screen.queryByRole("button", { name: "Emergency" })).toBeNull();
  });

  it("opens the card from the Ask screen too, and says the profile's message", async () => {
    await setUpPriya();
    await user.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    await screen.findByRole("heading", { name: "Ask OnBeat" });
    await user.click(screen.getByRole("button", { name: "Emergency" }));
    expect((speak.mock.calls.at(-1)![0] as Utterance).text).toMatch(/I need help/);
    expect(screen.getByRole("dialog", { name: "Emergency" })).toBeVisible();
  });

  it("stays on the screen while typing", async () => {
    await startWithMaya();
    await user.type(screen.getByLabelText("Type a reply"), "Large");
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
  });
});

describe("the top bar keeps to one row", () => {
  it("has Ask OnBeat and Emergency straight in it, and Read a letter and Share behind More", async () => {
    await setUpPriya();
    expect(screen.getByRole("button", { name: "Ask OnBeat" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Emergency" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Read a letter or form" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Share on their phone" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "Read a letter or form" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Share on their phone" }));
    expect(await screen.findByRole("dialog", { name: "Share on their phone" })).toBeVisible();
  });

  it("in a demo, More offers Share, and Stop is not in the bar until there is something to stop", async () => {
    await startWithMaya();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "Share on their phone" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });
});

describe("ConversationScreen words", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("has a Words toggle, off until chosen, and says a sentence made from the words", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        url === "/api/keywords" ? new Response(JSON.stringify({ sentences: ["I would like some tea."] }), { status: 200 }) : real(url, init),
      ),
    );
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    const words = screen.getByRole("button", { name: "Words" });
    expect(words).toHaveAttribute("aria-pressed", "false");
    await user.click(words);
    await user.click(within(screen.getByRole("group", { name: "Your words" })).getByRole("button", { name: "tea" }));
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await user.click(await screen.findByRole("button", { name: "I would like some tea." }));
    expect(speak).toHaveBeenLastCalledWith("I would like some tea.");
    speak.mockRestore();
  });

  it("does not save sentences made from keywords, or the words as they are, as the person's phrases", async () => {
    const { SuggestClient } = await import("@/lib/suggest/client");
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        url === "/api/keywords" ? new Response(JSON.stringify({ sentences: ["I would like some tea."] }), { status: 200 }) : real(url, init),
      ),
    );
    const addPhrase = vi.spyOn(MemoryStore.prototype, "addPhrase");
    const speak = vi.spyOn(h.voice, "speak");
    await startWithMaya();
    const clearCache = vi.spyOn(SuggestClient.prototype, "clearCache");
    // Choosing the profile itself clears the cache; that is not what this test covers.
    clearCache.mockClear();
    await user.click(screen.getByRole("button", { name: "Words" }));
    const group = screen.getByRole("group", { name: "Your words" });
    await user.click(within(group).getByRole("button", { name: "tea" }));
    await user.click(within(group).getByRole("button", { name: "Make sentences" }));
    await user.click(await screen.findByRole("button", { name: "I would like some tea." }));
    await user.click(within(group).getByRole("button", { name: "Speak my words" }));
    expect(speak.mock.calls.map((c) => c[0])).toEqual(["I would like some tea.", "tea"]);
    await new Promise((r) => setTimeout(r, 50));
    expect(addPhrase).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();

    // A line the person typed is still saved.
    await user.type(screen.getByLabelText("Type a reply"), "Tea, please{Enter}");
    await waitFor(() => expect(addPhrase).toHaveBeenCalledWith("Tea, please", expect.anything()));
    addPhrase.mockRestore();
    clearCache.mockRestore();
    speak.mockRestore();
  });
});

describe("a line the device could not play", () => {
  it("is not recorded as spoken, and one that played is", async () => {
    const ledger = await import("@/harness/ledger/ledger");
    const append = vi.spyOn(ledger, "appendLedger").mockResolvedValue(undefined as never);
    const realSpeak = h.voice.speak;
    try {
      await setUpPriya();
      await partnerSays("What size?");
      answer("Large, please.", "Small, please.");
      h.voice.speak = async () => {
        throw new Error("speech failed");
      };
      await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
      await new Promise((r) => setTimeout(r, 50));
      expect(append).not.toHaveBeenCalled();
      h.voice.speak = realSpeak;
      await userEvent.click(screen.getByRole("button", { name: "Small, please." }));
      await waitFor(() => expect(append).toHaveBeenCalledOnce());
    } finally {
      h.voice.speak = realSpeak;
      append.mockRestore();
    }
  });
});

describe("a line the device could not play, on screen", () => {
  const savedLines = () => (JSON.parse(sessionStorage.getItem("onbeat.session") ?? "null") as { lines: { text: string }[] } | null)?.lines.map((l) => l.text) ?? [];
  const failingSpeak = (text: string) => {
    h.emit("start", text);
    return Promise.reject(new Error("speech failed"));
  };

  it("shows Not played with Try again, keeps it out of a reload, and Try again says it once", async () => {
    const realSpeak = h.voice.speak;
    const realOk = async (text: string) => {
      h.emit("start", text);
      h.emit("audioStart", text);
    };
    try {
      await setUpPriya();
      await partnerSays("What size?");
      answer("Large, please.");
      h.voice.speak = failingSpeak;
      await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
      expect(await screen.findByText("Not played")).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 450));
      expect(savedLines()).not.toContain("Large, please.");
      h.voice.speak = realOk;
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText("Not played")).toBeNull());
      await waitFor(() => expect(savedLines()).toContain("Large, please."));
      expect(savedLines().filter((l) => l === "Large, please.")).toHaveLength(1);
    } finally {
      h.voice.speak = realSpeak;
    }
  });

  it("is not kept for a reload until it started", async () => {
    const realSpeak = h.voice.speak;
    let finish: () => void = () => {};
    try {
      await setUpPriya();
      await partnerSays("What size?");
      answer("Large, please.");
      h.voice.speak = (text: string) => {
        h.emit("start", text);
        return new Promise<void>((resolve) => (finish = resolve));
      };
      await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
      await new Promise((r) => setTimeout(r, 450));
      expect(savedLines()).not.toContain("Large, please.");
      act(() => h.emit("audioStart", "Large, please."));
      await waitFor(() => expect(savedLines()).toContain("Large, please."));
      finish();
    } finally {
      h.voice.speak = realSpeak;
    }
  });
});

describe("a switch user reaches the whole of every screen", () => {
  const key = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
  const where = () => document.querySelector('[aria-label="Switch controls"] [role=status]')?.textContent ?? "";
  const walkTo = async (text: string) => {
    for (let i = 0; i < 60 && !where().includes(text); i++) {
      key(" ");
      await act(async () => {});
    }
    expect(where()).toContain(text);
  };
  const pick = async (text: string) => {
    await walkTo(text);
    key("Enter");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  };

  it("Menu, Your notes, then Done by switch returns to the conversation", async () => {
    h.ability.switch = true;
    render(<ConversationScreen />);
    await fillSetup("Priya");
    const { setScanMode } = await import("@/lib/settings");
    act(() => setScanMode("step"));
    await screen.findByRole("group", { name: "Switch controls" });
    await walkTo("Top bar");
    key("Enter");
    await pick("Menu");
    await pick("Your notes");
    await screen.findByRole("heading", { name: /notes/i });
    // A new screen settles for a moment: a select right after the lit choice changed is not taken.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 800));
    });
    // Wherever the highlight was left, the Back choice (or Escape) gets it out to the groups.
    await walkTo("Back");
    key("Enter");
    await walkTo("This screen");
    key("Enter");
    await pick("Done");
    expect(await screen.findByRole("heading", { name: "Replies" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /notes/i })).toBeNull();
  });
});
