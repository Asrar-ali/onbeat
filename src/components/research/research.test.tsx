import "fake-indexeddb/auto";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { adaptation } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { CONSENT_BANNED_WORDS, consentSections } from "@/harness/research/consent";
import { joinStudy } from "@/harness/research/membership";
import { consentVersion, forgetStudy, getStudy } from "@/harness/research/study";
import { getStudyConfig } from "@/harness/research/study-config";
import { logEvent } from "@/lib/metrics/log";
import { clearEvents, readEvents } from "@/lib/metrics/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { forgetSettings } from "@/lib/settings";
import { STUDY_FILE_STAYS, STUDY_STILL_SENT } from "@/harness/research/study-copy";
import { SettingsPanel } from "../settings-panel";
import { readCapacityChanges } from "@/harness/research/capacity-log";
import { useStudyCapacityLog } from "@/harness/research/use-study-capacity-log";
import { JoinStudy } from "./join-study";
import { ResearchSection } from "./research-section";
import { StudyExport } from "./study-export";

const release = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/metrics/store", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/metrics/store")>();
  return { ...real, releaseStudyEvents: (code: string, del: boolean) => (release.fail ? Promise.reject(new Error("storage")) : real.releaseStudyEvents(code, del)) };
});

// The log drops anything older than 30 days, so the events are made now.
const NOW = Date.now();

const CONFIG = { contact: "Dr Jo Rivera, jrivera@example.org", reb: "2026-123" };
const SECTIONS = consentSections(CONFIG);
const stubConfig = () => {
  vi.stubEnv("NEXT_PUBLIC_STUDY_CONTACT", CONFIG.contact);
  vi.stubEnv("NEXT_PUBLIC_STUDY_REB", CONFIG.reb);
};

beforeEach(async () => {
  localStorage.clear();
  forgetSettings();
  forgetStudy();
  await clearEvents();
});
afterEach(() => {
  vi.unstubAllEnvs();
  release.fail = false;
});

/** Types a code, opens the consent text and presses Next to the last screen. */
async function toLastScreen() {
  await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  for (let i = 1; i < SECTIONS.length; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
}

describe("consent text", () => {
  const text = SECTIONS.map((s) => [s.heading, ...s.lines].join(" ")).join(" ");

  it("has a heading for what the study is, what is collected and never collected, how to stop, who to contact, and ethics approval", () => {
    expect(SECTIONS.map((s) => s.heading)).toEqual(
      expect.arrayContaining(["What the study is", "What is collected", "What is never collected", "How to stop", "Who to contact", "Ethics approval"]),
    );
    expect(SECTIONS).toHaveLength(7);
  });

  it("shows the contact and REB number it was built from, and no placeholder", () => {
    expect(text).toContain(CONFIG.contact);
    expect(text).toContain(CONFIG.reb);
    expect(text).not.toContain("[");
  });

  it("says you can stop at any time and delete what was kept, and that every spoken line is recorded without words", () => {
    expect(text).toMatch(/stop at any time/i);
    expect(text).toMatch(/delete what it kept/i);
    expect(text).toMatch(/never keeps what you say/i);
    expect(text).toContain("Each time you speak, OnBeat records that you did, and when.");
    expect(text).toMatch(/does not record the words/i);
  });

  it("no longer says everything stays on the device, and uses the privacy page's words for where things go", () => {
    expect(text).not.toMatch(/everything stays on this device/i);
    expect(text).not.toMatch(/sends nothing by itself/i);
    expect(text).toContain(STUDY_FILE_STAYS);
    expect(text).toContain(STUDY_STILL_SENT);
    expect(STUDY_STILL_SENT).toMatch(/AI service/);
    expect(STUDY_STILL_SENT).toMatch(/voice service/);
  });

  it("keeps hard words out", () => {
    for (const banned of CONSENT_BANNED_WORDS) expect(text).not.toMatch(banned);
  });

  it("is in short sentences: one sentence a line, at most 14 words", () => {
    for (const line of SECTIONS.flatMap((s) => s.lines)) {
      if (line === CONFIG.contact) continue;
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(14);
      expect(line.match(/[.?!](\s|$)/g)?.length ?? 0, line).toBeLessThanOrEqual(1);
    }
  });
});

describe("JoinStudy", () => {
  const join = (onJoin = vi.fn(), onCancel = vi.fn()) => render(<JoinStudy config={CONFIG} onJoin={onJoin} onCancel={onCancel} />);

  it("asks for a code first, and shows the consent text only for a code that looks right", async () => {
    join();
    expect(screen.queryByRole("button", { name: "I agree" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Study code"), "no");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/letters, numbers/i);
    expect(screen.queryByRole("button", { name: "I agree" })).not.toBeInTheDocument();
  });

  it("shows one section a screen, 7 screens, with I agree only on the last", async () => {
    const onJoin = vi.fn();
    join(onJoin);
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    for (let i = 0; i < SECTIONS.length; i++) {
      expect(screen.getByRole("status")).toHaveTextContent(`${i + 1} of 7`);
      expect(screen.getByRole("heading", { name: SECTIONS[i].heading })).toBeInTheDocument();
      expect(screen.getAllByRole("heading")).toHaveLength(1);
      // Back and No thanks above and below the text, on every screen.
      expect(screen.getAllByRole("button", { name: "Back" })).toHaveLength(2);
      expect(screen.getAllByRole("button", { name: "No thanks" })).toHaveLength(2);
      if (i < SECTIONS.length - 1) {
        expect(screen.queryByRole("button", { name: "I agree" })).not.toBeInTheDocument();
        expect(screen.queryByText("Do you want to join the study?")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Next" }));
      }
    }
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
    expect(screen.getByText("Do you want to join the study?")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(CONFIG.reb))).toBeInTheDocument();
    expect(onJoin).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "I agree" }));
    expect(onJoin).toHaveBeenCalledWith("KLARNER-01");
  });

  it("Back steps to the section before, and from the first one back to the code", async () => {
    join();
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Back" })[1]);
    expect(screen.getByRole("heading", { name: SECTIONS[0].heading })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Back" })[0]);
    expect(screen.getByLabelText("Study code")).toHaveValue("klarner-01");
  });

  it("offers Read it aloud when the device can speak, using the device voice", async () => {
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    join();
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "Read it aloud" }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0].text).toContain(SECTIONS[0].lines[0]);
    vi.unstubAllGlobals();
  });

  it("moves focus to the new screen's heading on Next and Back", async () => {
    join();
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: SECTIONS[0].heading })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: SECTIONS[1].heading })).toHaveFocus();
    await userEvent.click(screen.getAllByRole("button", { name: "Back" })[0]);
    expect(screen.getByRole("heading", { name: SECTIONS[0].heading })).toHaveFocus();
  });

  it("No thanks leaves without joining, on any screen", async () => {
    const onJoin = vi.fn();
    const onCancel = vi.fn();
    join(onJoin, onCancel);
    await userEvent.type(screen.getByLabelText("Study code"), "KLARNER-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getAllByRole("button", { name: "No thanks" })[0]);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onJoin).not.toHaveBeenCalled();
  });

  it("makes its controls as big as today's capacity asks", async () => {
    const minimal = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: adaptation("minimal", DEFAULT_ABILITY) };
    render(
      <CapacityProvider value={minimal}>
        <JoinStudy config={CONFIG} onJoin={vi.fn()} onCancel={vi.fn()} />
      </CapacityProvider>,
    );
    expect(screen.getByLabelText("Study code")).toHaveStyle({ minHeight: "72px" });
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-12/);
  });
});

describe("StudyExport", () => {
  it("says what the file holds, saves it on request, and says nothing was sent", async () => {
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    const save = vi.fn();
    render(<StudyExport profileId={null} ability={DEFAULT_ABILITY} save={save} />);
    expect(await screen.findByText(/1 time record/i)).toBeInTheDocument();
    expect(screen.getByText(/0 things you said, no words/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save study file" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [name, json] = save.mock.calls[0] as [string, string];
    expect(name).toMatch(/^onbeat-study-KLARNER-01-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(json)).toMatchObject({ kind: "onbeat-study", study: { code: "KLARNER-01", consentVersion: consentVersion() }, events: [{ type: "audio_start", at: NOW + 1000 }] });
    expect(await screen.findByText(/Nothing was sent/i)).toBeInTheDocument();
  });
});

describe("ResearchSection", () => {
  const props = { profileId: "p1", kv: memoryKeyValue(), ability: DEFAULT_ABILITY, saveFile: vi.fn(), config: CONFIG };

  it("starts with a Join a study button, and joining takes a code, the consent screens and I agree", async () => {
    render(<ResearchSection {...props} />);
    expect(screen.getByRole("heading", { name: "Research study" })).toBeInTheDocument();
    expect(getStudy()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Join a study" }));
    await toLastScreen();
    expect(getStudy()).toBeNull();
    // The environment changes after the text was shown: the version is still the one for the text that was read.
    vi.stubEnv("NEXT_PUBLIC_STUDY_REB", "9999");
    vi.stubEnv("NEXT_PUBLIC_STUDY_CONTACT", "someone else");
    await userEvent.click(screen.getByRole("button", { name: "I agree" }));
    expect(getStudy()).toMatchObject({ code: "KLARNER-01", consentVersion: consentVersion(CONFIG) });
    expect(getStudy()?.consentVersion).toMatch(/^2026-11-b-[0-9a-f]{8}$/);
    expect(screen.getByText("KLARNER-01").closest("p")).toHaveTextContent(/You are in the study KLARNER-01/);
    expect(screen.getByRole("button", { name: "Save study file" })).toBeInTheDocument();
  });

  it("declining the consent leaves nothing joined", async () => {
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Join a study" }));
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getAllByRole("button", { name: "No thanks" })[0]);
    expect(getStudy()).toBeNull();
    expect(screen.getByRole("button", { name: "Join a study" })).toBeInTheDocument();
  });

  it("leaving asks first, deletes the tag, and offers to delete what was kept", async () => {
    localStorage.setItem("onbeat:metrics", "on");
    forgetSettings();
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    await waitFor(async () => expect(await readEvents()).toHaveLength(1));
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    expect(getStudy()).not.toBeNull();
    const ask = screen.getByRole("group", { name: "Leave the study?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Leave and delete what was kept" }));
    await waitFor(() => expect(getStudy()).toBeNull());
    expect(await readEvents()).toEqual([]);
    expect(await screen.findByRole("button", { name: "Join a study" })).toBeInTheDocument();
  });

  it("can leave and keep what was kept, with the tag taken off", async () => {
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    await waitFor(async () => expect(await readEvents()).toHaveLength(1));
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave and keep it on this device" }));
    await waitFor(() => expect(getStudy()).toBeNull());
    expect(await readEvents()).toEqual([{ type: "audio_start", at: NOW + 1000 }]);
  });

  it("says so when the stats could not be deleted, stays in the study, and works when tried again", async () => {
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    await waitFor(async () => expect(await readEvents()).toHaveLength(1));
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    release.fail = true;
    await userEvent.click(screen.getByRole("button", { name: "Leave and delete what was kept" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't delete your stats. Try again.");
    expect(getStudy()).not.toBeNull();
    release.fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Leave and delete what was kept" }));
    await waitFor(() => expect(getStudy()).toBeNull());
    expect(await readEvents()).toEqual([]);
  });

  it("can change its mind about leaving", async () => {
    joinStudy("KLARNER-01", NOW);
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    await userEvent.click(screen.getByRole("button", { name: "Stay in the study" }));
    expect(getStudy()).not.toBeNull();
    expect(screen.queryByRole("group", { name: "Leave the study?" })).not.toBeInTheDocument();
  });
});

describe("without a study config", () => {
  it("shows no way to join, and no consent text", () => {
    render(<ResearchSection profileId="p1" kv={memoryKeyValue()} ability={DEFAULT_ABILITY} config={null} />);
    expect(screen.queryByRole("heading", { name: "Research study" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join a study" })).not.toBeInTheDocument();
  });

  it("reads nothing from an unset environment, a bracketed value or a missing one", () => {
    expect(getStudyConfig()).toBeNull();
    expect(getStudyConfig({ contact: "[Researcher name and email]", reb: "2026-1" })).toBeNull();
    expect(getStudyConfig({ contact: "Dr Rivera", reb: "" })).toBeNull();
    expect(consentVersion(null)).toBe("2026-11-b-none");
  });

  it("someone already in a study can still save the file and leave", () => {
    joinStudy("KLARNER-01", NOW);
    render(<ResearchSection profileId="p1" kv={memoryKeyValue()} ability={DEFAULT_ABILITY} config={null} />);
    expect(screen.getByRole("button", { name: "Leave the study" })).toBeInTheDocument();
  });
});

describe("with a study config in the environment", () => {
  it("reads the contact and REB number, and a changed value is a new consent version", () => {
    stubConfig();
    expect(getStudyConfig()).toEqual(CONFIG);
    expect(consentVersion()).not.toBe(consentVersion({ ...CONFIG, reb: "2026-124" }));
    expect(consentVersion()).not.toBe(consentVersion(null));
  });
});

describe("Settings entry", () => {
  const panel = {
    theme: "system" as const, digitKeys: true, cloudCaptions: false, learning: false, joinLines: true, floorTone: "polite" as const, autoHold: false,
    captionSize: "m" as const, metricsLog: false, stats: null, gaps: [],
    onTheme: () => {}, onDigitKeys: () => {}, onCloudCaptions: () => {}, onLearning: () => {}, onJoinLines: () => {}, onFloorTone: () => {},
    onAutoHold: () => {}, onCaptionSize: () => {}, onMetricsLog: () => {}, onClearStats: () => {},
  };

  it("shows Research study in Settings for an open profile once the study is set up, and not in a demo", () => {
    stubConfig();
    const { rerender } = render(<SettingsPanel {...panel} ability={DEFAULT_ABILITY} onAbility={() => {}} research={{ profileId: "p1" }} />);
    expect(screen.getByRole("heading", { name: "Research study" })).toBeInTheDocument();
    rerender(<SettingsPanel {...panel} />);
    expect(screen.queryByRole("heading", { name: "Research study" })).not.toBeInTheDocument();
  });

  it("hides the study when the environment has no contact or REB number", () => {
    render(<SettingsPanel {...panel} ability={DEFAULT_ABILITY} onAbility={() => {}} research={{ profileId: "p1" }} />);
    expect(screen.queryByRole("heading", { name: "Research study" })).not.toBeInTheDocument();
  });
});

describe("useStudyCapacityLog", () => {
  it("notes the mode when the person joins and each time it changes, and nothing before", () => {
    const { rerender } = renderHook(({ mode }) => useStudyCapacityLog(mode, true), { initialProps: { mode: "full" as "full" | "minimal" } });
    expect(readCapacityChanges()).toEqual([]);
    act(() => void joinStudy("KLARNER-01", NOW));
    expect(readCapacityChanges().map((c) => c.mode)).toEqual(["full"]);
    rerender({ mode: "minimal" });
    expect(readCapacityChanges().map((c) => c.mode)).toEqual(["full", "minimal"]);
  });
});
