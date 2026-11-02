import "fake-indexeddb/auto";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { adaptation } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { CONSENT_SECTIONS } from "@/harness/research/consent";
import { joinStudy } from "@/harness/research/membership";
import { CONSENT_VERSION, forgetStudy, getStudy } from "@/harness/research/study";
import { logEvent } from "@/lib/metrics/log";
import { clearEvents, readEvents } from "@/lib/metrics/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { forgetSettings } from "@/lib/settings";
import { SettingsPanel } from "../settings-panel";
import { readCapacityChanges } from "@/harness/research/capacity-log";
import { useStudyCapacityLog } from "@/harness/research/use-study-capacity-log";
import { JoinStudy } from "./join-study";
import { ResearchSection } from "./research-section";
import { StudyExport } from "./study-export";

// The log drops anything older than 30 days, so the events are made now.
const NOW = Date.now();

beforeEach(async () => {
  localStorage.clear();
  forgetSettings();
  forgetStudy();
  await clearEvents();
});

describe("consent text", () => {
  const text = CONSENT_SECTIONS.map((s) => [s.heading, ...s.lines].join(" ")).join(" ");

  it("has a heading for what the study is, what is collected and never collected, how to stop, who to contact, and ethics approval", () => {
    expect(CONSENT_SECTIONS.map((s) => s.heading)).toEqual(
      expect.arrayContaining(["What the study is", "What is collected", "What is never collected", "How to stop", "Who to contact", "Ethics approval"]),
    );
  });

  it("says you can stop at any time and delete your stats, names the researcher and REB placeholders, and says nothing is sent", () => {
    expect(text).toMatch(/stop at any time/i);
    expect(text).toMatch(/delete the stats/i);
    expect(text).toContain("[Researcher name and email]");
    expect(text).toContain("REB number: [to be added]");
    expect(text).toMatch(/sends nothing by itself/i);
    expect(text).toMatch(/never keeps what you say/i);
  });

  it("is in short sentences: one sentence a line, at most 14 words", () => {
    for (const line of CONSENT_SECTIONS.flatMap((s) => s.lines)) {
      if (line.startsWith("[") || line.startsWith("REB number")) continue;
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(14);
      expect(line.match(/[.?!](\s|$)/g)?.length ?? 0, line).toBeLessThanOrEqual(1);
    }
  });
});

describe("JoinStudy", () => {
  it("asks for a code first, and shows the consent text only for a code that looks right", async () => {
    render(<JoinStudy onJoin={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "I agree" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Study code"), "no");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/letters, numbers/i);
    expect(screen.queryByRole("button", { name: "I agree" })).not.toBeInTheDocument();
  });

  it("shows every consent heading before it offers I agree, and joins only on I agree", async () => {
    const onJoin = vi.fn();
    render(<JoinStudy onJoin={onJoin} onCancel={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    for (const s of CONSENT_SECTIONS) expect(screen.getByRole("heading", { name: s.heading })).toBeInTheDocument();
    expect(screen.getByText("REB number: [to be added]")).toBeInTheDocument();
    expect(screen.getByText("[Researcher name and email]")).toBeInTheDocument();
    expect(onJoin).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "I agree" }));
    expect(onJoin).toHaveBeenCalledWith("KLARNER-01");
  });

  it("No thanks leaves without joining", async () => {
    const onJoin = vi.fn();
    const onCancel = vi.fn();
    render(<JoinStudy onJoin={onJoin} onCancel={onCancel} />);
    await userEvent.type(screen.getByLabelText("Study code"), "KLARNER-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onJoin).not.toHaveBeenCalled();
  });

  it("can go back from the consent text to change the code", async () => {
    render(<JoinStudy onJoin={vi.fn()} onCancel={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Study code"), "KLARNER-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Study code")).toHaveValue("KLARNER-01");
  });

  it("makes its controls as big as today's capacity asks", async () => {
    const minimal = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: adaptation("minimal", DEFAULT_ABILITY) };
    render(
      <CapacityProvider value={minimal}>
        <JoinStudy onJoin={vi.fn()} onCancel={vi.fn()} />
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
    expect(await screen.findByText(/1 timing event/i)).toBeInTheDocument();
    expect(screen.getByText(/no words/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save study file" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [name, json] = save.mock.calls[0] as [string, string];
    expect(name).toMatch(/^onbeat-study-KLARNER-01-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(json)).toMatchObject({ kind: "onbeat-study", study: { code: "KLARNER-01", consentVersion: CONSENT_VERSION }, events: [{ type: "audio_start", at: NOW + 1000 }] });
    expect(await screen.findByText(/Nothing was sent/i)).toBeInTheDocument();
  });
});

describe("ResearchSection", () => {
  const props = { profileId: "p1", kv: memoryKeyValue(), ability: DEFAULT_ABILITY, saveFile: vi.fn() };

  it("starts with a Join a study button, and joining takes a code, the consent text and I agree", async () => {
    render(<ResearchSection {...props} />);
    expect(screen.getByRole("heading", { name: "Research study" })).toBeInTheDocument();
    expect(getStudy()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Join a study" }));
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(getStudy()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "I agree" }));
    expect(getStudy()).toMatchObject({ code: "KLARNER-01", consentVersion: "2026-11-draft" });
    expect(screen.getByText("KLARNER-01").closest("p")).toHaveTextContent(/You are in the study KLARNER-01/);
    expect(screen.getByRole("button", { name: "Save study file" })).toBeInTheDocument();
  });

  it("declining the consent leaves nothing joined", async () => {
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Join a study" }));
    await userEvent.type(screen.getByLabelText("Study code"), "klarner-01");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(getStudy()).toBeNull();
    expect(screen.getByRole("button", { name: "Join a study" })).toBeInTheDocument();
  });

  it("leaving asks first, deletes the tag, and offers to delete the stats", async () => {
    localStorage.setItem("onbeat:metrics", "on");
    forgetSettings();
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    await waitFor(async () => expect(await readEvents()).toHaveLength(1));
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    expect(getStudy()).not.toBeNull();
    const ask = screen.getByRole("group", { name: "Leave the study?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Leave and delete my stats" }));
    await waitFor(() => expect(getStudy()).toBeNull());
    expect(await readEvents()).toEqual([]);
    expect(await screen.findByRole("button", { name: "Join a study" })).toBeInTheDocument();
  });

  it("can leave and keep the stats, with the tag taken off", async () => {
    joinStudy("KLARNER-01", NOW);
    logEvent({ type: "audio_start", at: NOW + 1000 });
    await waitFor(async () => expect(await readEvents()).toHaveLength(1));
    render(<ResearchSection {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave the study" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave and keep my stats" }));
    await waitFor(() => expect(getStudy()).toBeNull());
    expect(await readEvents()).toEqual([{ type: "audio_start", at: NOW + 1000 }]);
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

describe("Settings entry", () => {
  const panel = {
    theme: "system" as const, digitKeys: true, cloudCaptions: false, learning: false, joinLines: true, floorTone: "polite" as const, autoHold: false,
    captionSize: "m" as const, metricsLog: false, stats: null, gaps: [],
    onTheme: () => {}, onDigitKeys: () => {}, onCloudCaptions: () => {}, onLearning: () => {}, onJoinLines: () => {}, onFloorTone: () => {},
    onAutoHold: () => {}, onCaptionSize: () => {}, onMetricsLog: () => {}, onClearStats: () => {},
  };

  it("shows Research study in Settings for an open profile, and not in a demo", () => {
    const { rerender } = render(<SettingsPanel {...panel} ability={DEFAULT_ABILITY} onAbility={() => {}} research={{ profileId: "p1" }} />);
    expect(screen.getByRole("heading", { name: "Research study" })).toBeInTheDocument();
    rerender(<SettingsPanel {...panel} />);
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
