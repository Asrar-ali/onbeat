import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { Composer } from "./composer";
import { CueLight } from "./cue-light";
import { ReplyList } from "./reply-list";
import { AnnouncerProvider, useAnnounce } from "./announcer";
import { ListenControl } from "./listen-control";
import { ResponseGap } from "./response-gap";
import { leavesDeviceItems } from "./privacy-copy";
import { SettingsPanel } from "./settings-panel";
import { SettingsButton, SettingsDrawer } from "./settings-drawer";
import type { Reply } from "@/lib/types";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";

const replies: Reply[] = [
  { text: "Large, please.", noteIds: [], source: "model" },
  { text: "My usual, please.", noteIds: [], source: "phrase" },
];

describe("ReplyList", () => {
  it("renders replies as buttons named by their text and speaks on click", async () => {
    const onSpeak = vi.fn();
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={onSpeak} onStop={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
    expect(onSpeak).toHaveBeenCalledWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
    expect(screen.getByText("From your phrases")).toBeInTheDocument();
  });

  it("turns the speaking reply into a stop button", async () => {
    const onStop = vi.fn();
    render(<ReplyList replies={replies} speaking="Large, please." status="ready" onSpeak={vi.fn()} onStop={onStop} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop saying: Large, please." }));
    expect(onStop).toHaveBeenCalled();
  });

  it("keeps one hint at a time before a conversation starts, and adds no error text of its own when replies cannot load (the banner says suggestions are paused, once)", () => {
    const { rerender } = render(<ReplyList replies={[]} speaking={null} status="idle" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.queryByText("Add or change notes about you any time from the profile menu.")).toBeNull();
    rerender(<ReplyList replies={[]} speaking={null} status="idle" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.queryByText(/can't load/)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("puts the cue light first, with anything else beside and under it", () => {
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} aside={<button type="button">Mm-hmm</button>} below={<p>Your phrases</p>} />);
    expect(screen.getByRole("heading", { name: "Replies" })).toHaveClass("sr-only");
    expect(screen.getByText("Replies ready")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mm-hmm" })).toBeInTheDocument();
    expect(screen.getByText("Your phrases")).toBeInTheDocument();
  });

  it("fades new replies in", () => {
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Large, please." })).toHaveClass("reply-in");
  });
});

describe("CueLight", () => {
  it("says what is happening in text", () => {
    const { rerender } = render(<CueLight status="ready" />);
    expect(screen.getByText("Replies ready")).toBeInTheDocument();
    rerender(<CueLight status="thinking" />);
    expect(screen.getByText("Getting replies…")).toBeInTheDocument();
    rerender(<CueLight status="paused" />);
    expect(screen.getByText("Suggestions paused")).toBeInTheDocument();
  });
});

describe("Composer", () => {
  it("speaks on Enter and on the Speak button", async () => {
    const onSpeak = vi.fn();
    render(<Composer value="hello" onChange={vi.fn()} onSpeak={onSpeak} onFocusReplies={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Type a reply"), "{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(onSpeak).toHaveBeenCalledTimes(2);
  });

  it("moves to the replies with the up arrow", async () => {
    const onFocusReplies = vi.fn();
    render(<Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={onFocusReplies} />);
    await userEvent.type(screen.getByLabelText("Type a reply"), "{ArrowUp}");
    expect(onFocusReplies).toHaveBeenCalled();
  });

  it("shows what comes before the box", () => {
    render(<Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} before={<button type="button">They said</button>} />);
    expect(screen.getByRole("button", { name: "They said" })).toBeInTheDocument();
  });

  it("is a text area, so what is typed can run to a few lines; Shift+Enter breaks a line and does not speak", async () => {
    const onSpeak = vi.fn();
    render(<Composer value="hello" onChange={vi.fn()} onSpeak={onSpeak} onFocusReplies={vi.fn()} />);
    const box = screen.getByLabelText("Type a reply");
    expect(box.tagName).toBe("TEXTAREA");
    await userEvent.type(box, "{Shift>}{Enter}{/Shift}");
    expect(onSpeak).not.toHaveBeenCalled();
    await userEvent.type(box, "{Enter}");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("hello");
  });

  it("keeps the up arrow for moving inside a text that has a line break", async () => {
    const onFocusReplies = vi.fn();
    render(<Composer value="one&#10;two" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={onFocusReplies} />);
    await userEvent.type(screen.getByLabelText("Type a reply"), "{ArrowUp}");
    expect(onFocusReplies).not.toHaveBeenCalled();
  });

  it("has a shorter placeholder while the screen is tight, so it is not cut to one word", async () => {
    render(<Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} />);
    const box = screen.getByLabelText("Type a reply");
    expect(box).toHaveAttribute("placeholder", "Type to say it");
    document.documentElement.setAttribute("data-tight", "");
    try {
      await waitFor(() => expect(box).toHaveAttribute("placeholder", "Type here"));
    } finally {
      document.documentElement.removeAttribute("data-tight");
    }
  });

  it("gives the box an outline that meets 3:1", () => {
    render(<Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} />);
    // The frame around the text box carries the outline.
    expect(screen.getByLabelText("Type a reply").parentElement).toHaveClass("border-muted");
  });
});

describe("AnnouncerProvider", () => {
  function Announce({ calls }: { calls: [string, string?][] }) {
    const announce = useAnnounce();
    return (
      <button type="button" onClick={() => calls.forEach(([text, key]) => announce(text, key))}>
        Go
      </button>
    );
  }

  it("announces each caption and only the latest message with the same key, one per second", async () => {
    vi.useFakeTimers();
    try {
      const calls: [string, string?][] = [
        ["Sam said: What size?"],
        ["1 reply ready", "replies"],
        ["3 replies ready", "replies"],
      ];
      render(
        <AnnouncerProvider>
          <Announce calls={calls} />
        </AnnouncerProvider>,
      );
      const region = screen.getByRole("status");
      act(() => screen.getByRole("button", { name: "Go" }).click());
      act(() => vi.advanceTimersByTime(60));
      expect(region).toHaveTextContent("Sam said: What size?");
      act(() => vi.advanceTimersByTime(500));
      expect(region).toHaveTextContent("Sam said: What size?");
      act(() => vi.advanceTimersByTime(600));
      expect(region).toHaveTextContent("3 replies ready");
      act(() => vi.advanceTimersByTime(2000));
      expect(region).toHaveTextContent("3 replies ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps only the newest five messages when captions pile up", () => {
    vi.useFakeTimers();
    try {
      const calls: [string, string?][] = Array.from({ length: 8 }, (_, i) => [`Line ${i + 1}`]);
      render(
        <AnnouncerProvider>
          <Announce calls={calls} />
        </AnnouncerProvider>,
      );
      const region = screen.getByRole("status");
      act(() => screen.getByRole("button", { name: "Go" }).click());
      const seen: string[] = [];
      for (let i = 0; i < 300; i++) {
        act(() => vi.advanceTimersByTime(25));
        const text = region.textContent ?? "";
        if (text && text !== seen.at(-1)) seen.push(text);
      }
      expect(seen).toEqual(["Line 4", "Line 5", "Line 6", "Line 7", "Line 8"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ListenControl", () => {
  it("offers to listen and says what happens the first time", () => {
    render(<ListenControl hearing={null} status="off" progress={0} onToggle={() => {}} />);
    expect(screen.getByRole("button", { name: "Listen" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/downloads speech recognition to this device/)).toBeInTheDocument();
  });

  it("shows progress while getting ready, then says it is listening", () => {
    const { rerender } = render(<ListenControl hearing={null} status="loading" progress={42} onToggle={() => {}} />);
    expect(screen.getByText("Getting speech recognition ready…")).toBeInTheDocument();
    expect(screen.getByText("42%")).toBeInTheDocument();
    rerender(<ListenControl hearing={null} status="listening" progress={100} onToggle={() => {}} />);
    expect(screen.getByRole("button", { name: "Listen" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Listening. Their words appear in the conversation.")).toBeInTheDocument();
  });

  it("explains a blocked microphone", () => {
    render(<ListenControl hearing={null} status="denied" progress={0} onToggle={() => {}} />);
    expect(
      screen.getByText("Microphone is off. You can still type replies. Turn it on in your browser's site settings."),
    ).toBeInTheDocument();
  });

  it("says what happened and what to do when hearing stops on its own", () => {
    const { rerender } = render(<ListenControl hearing={null} status="interrupted" progress={0} onToggle={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "The microphone stopped. Check that it's connected, then press Listen to try again.",
    );
    expect(screen.getByRole("button", { name: "Listen" })).toHaveAttribute("aria-pressed", "false");
    rerender(<ListenControl hearing={null} status="error" progress={0} onToggle={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Speech recognition couldn't load or stopped working. Check your connection, then press Listen to try again.",
    );
  });

  it("keeps the status sentence for screen readers, and shows it on screen only when something is wrong", () => {
    const { rerender } = render(<ListenControl hearing={null} status="listening" progress={100} onToggle={() => {}} />);
    expect(screen.getByText("Listening. Their words appear in the conversation.").closest("p")).toHaveClass("sr-only");
    rerender(<ListenControl hearing={null} status="denied" progress={0} onToggle={() => {}} />);
    expect(screen.getByText(/Microphone is off/).closest("p")).not.toHaveClass("sr-only");
  });

  it("says in words which service captions use while listening with Clearer captions on", () => {
    const { rerender } = render(<ListenControl hearing={null} status="listening" progress={100} cloudCaptions captionService="deepgram" onToggle={() => {}} />);
    expect(screen.getByText("Captions use Deepgram")).toBeVisible();
    rerender(<ListenControl hearing={null} status="listening" progress={100} cloudCaptions captionService="elevenlabs" onToggle={() => {}} />);
    expect(screen.getByText("Captions use ElevenLabs")).toBeVisible();
    // Until the server has said, nothing more is claimed.
    rerender(<ListenControl hearing={null} status="listening" progress={100} cloudCaptions onToggle={() => {}} />);
    expect(screen.getByText("Captions use a caption service")).toBeVisible();
    expect(screen.queryByText(/Deepgram|ElevenLabs/)).toBeNull();
    // The button keeps its name.
    expect(screen.getByRole("button", { name: "Listen" })).toBeInTheDocument();
    rerender(<ListenControl hearing={null} status="listening" progress={100} cloudCaptions={false} onToggle={() => {}} />);
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
    rerender(<ListenControl hearing={null} status="off" progress={0} cloudCaptions onToggle={() => {}} />);
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
    rerender(<ListenControl hearing={null} status="loading" progress={50} cloudCaptions onToggle={() => {}} />);
    expect(screen.queryByText("Captions use Deepgram")).toBeNull();
  });

  it("shows the download progress on the button without changing its name", () => {
    render(<ListenControl hearing={null} status="loading" progress={42} onToggle={() => {}} />);
    const button = screen.getByRole("button", { name: "Listen" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toHaveTextContent("Listen42%");
  });
});

describe("ResponseGap", () => {
  it("shows the last and the median gap", () => {
    render(<ResponseGap gaps={[400, 1200, 800]} />);
    expect(screen.getByText("Replies were ready 0.8 s after they stopped. Median 0.8 s over 3 turns.")).toBeInTheDocument();
  });
});

/** Every prop the panel takes, with nothing changing; a test overrides what it is about. */
const panelProps = (over: Partial<ComponentProps<typeof SettingsPanel>> = {}): ComponentProps<typeof SettingsPanel> => ({
  theme: "system",
  digitKeys: true,
  cloudCaptions: false,
  learning: true,
  joinLines: true,
  floorTone: "polite",
  autoHold: false,
  captionSize: "m",
  metricsLog: false,
  stats: null,
  gaps: [],
  onTheme: () => {},
  onDigitKeys: () => {},
  onCloudCaptions: () => {},
  onLearning: () => {},
  onJoinLines: () => {},
  onFloorTone: () => {},
  onAutoHold: () => {},
  onCaptionSize: () => {},
  onMetricsLog: () => {},
  onClearStats: () => {},
  sections: "all",
  ...over,
});

describe("SettingsPanel", () => {
  it("chooses a theme and turns the number keys off", async () => {
    const onTheme = vi.fn();
    const onDigitKeys = vi.fn();
    render(<SettingsPanel {...panelProps({ onTheme, onDigitKeys })} />);
    expect(screen.getByRole("radio", { name: "Match this device" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "High contrast" }));
    expect(onTheme).toHaveBeenCalledWith("contrast");
    await userEvent.click(screen.getByRole("checkbox", { name: /Number keys speak replies/ }));
    expect(onDigitKeys).toHaveBeenCalledWith(false);
  });

  it("turns clearer captions on, saying where the audio goes", async () => {
    const onCloudCaptions = vi.fn();
    render(<SettingsPanel {...panelProps({ onCloudCaptions })} />);
    const box = screen.getByRole("checkbox", { name: "Clearer captions" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/sent through OnBeat's server to a caption service/);
    await userEvent.click(box);
    expect(onCloudCaptions).toHaveBeenCalledWith(true);
  });

  it("turns suggested notes off, saying what is sent", async () => {
    const onLearning = vi.fn();
    render(<SettingsPanel {...panelProps({ onLearning })} />);
    const box = screen.getByRole("checkbox", { name: "Suggest notes from my conversations" });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription(/sends recent lines from your conversations, and the notes they relate to/);
    await userEvent.click(box);
    expect(onLearning).toHaveBeenCalledWith(false);
  });

  it("turns off keeping the other person's pauses in one line, saying what it does", async () => {
    const onJoinLines = vi.fn();
    render(<SettingsPanel {...panelProps({ onJoinLines })} />);
    const box = screen.getByRole("checkbox", { name: "Keep the other person's pauses in one line" });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription(/When they pause for a moment and carry on, their words stay in one line/);
    box.focus();
    await userEvent.keyboard(" ");
    expect(onJoinLines).toHaveBeenCalledWith(false);
  });

  it("chooses the tone of the quick lines, showing the hold line of each", async () => {
    const onFloorTone = vi.fn();
    render(<SettingsPanel {...panelProps({ onFloorTone })} />);
    const group = screen.getByRole("group", { name: "Tone of the quick lines" });
    expect(within(group).getByRole("radio", { name: "Polite" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "Polite" })).toHaveAccessibleDescription("Please wait, I'm typing.");
    expect(within(group).getByRole("radio", { name: "Casual" })).toHaveAccessibleDescription("Hold on, typing.");
    await userEvent.click(within(group).getByRole("radio", { name: "Casual" }));
    expect(onFloorTone).toHaveBeenCalledWith("casual");
  });

  it("turns auto-hold on, naming the line it says in the chosen tone", async () => {
    const onAutoHold = vi.fn();
    const { rerender } = render(<SettingsPanel {...panelProps({ onAutoHold })} />);
    const box = screen.getByRole("checkbox", { name: "Auto-hold when I start typing" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/Please wait, I'm typing\./);
    await userEvent.click(box);
    expect(onAutoHold).toHaveBeenCalledWith(true);
    rerender(<SettingsPanel {...panelProps({ onAutoHold, floorTone: "casual" })} />);
    expect(screen.getByRole("checkbox", { name: "Auto-hold when I start typing" })).toHaveAccessibleDescription(/Hold on, typing\./);
  });

  it("chooses the size of the captions and the lines in the conversation", async () => {
    const onCaptionSize = vi.fn();
    render(<SettingsPanel {...panelProps({ onCaptionSize, captionSize: "l" })} />);
    const group = screen.getByRole("group", { name: "Caption size" });
    expect(within(group).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["Small", "Medium", "Large", "Extra large"]);
    expect(within(group).getByRole("radio", { name: "Large" })).toBeChecked();
    expect(group).toHaveAccessibleDescription(/other person's captions/);
    await userEvent.click(within(group).getByRole("radio", { name: "Extra large" }));
    expect(onCaptionSize).toHaveBeenCalledWith("xl");
  });

  it("links to the pages about OnBeat and the feedback form, each in a new tab so a conversation stays open", () => {
    render(<SettingsPanel {...panelProps()} />);
    const section = screen.getByRole("region", { name: "About OnBeat" });
    for (const [label, href] of [["About", "/about"], ["Privacy", "/privacy"], ["Terms", "/terms"], ["Safety", "/safety"], ["Send feedback", "/about#feedback"]]) {
      const link = within(section).getByRole("link", { name: `${label} (opens in a new tab)` });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    }
  });

  it("has no Abilities section without a profile's abilities (a demo)", () => {
    render(<SettingsPanel {...panelProps()} />);
    expect(screen.queryByRole("region", { name: "Abilities" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Fewer, simpler replies" })).not.toBeInTheDocument();
  });

  it("turns on fewer, simpler replies in the Look section: it sets short reading, saying what it does", async () => {
    const onAbility = vi.fn();
    render(<SettingsPanel {...panelProps({ ability: DEFAULT_ABILITY, onAbility })} />);
    const section = within(screen.getByRole("region", { name: "Look" }));
    const box = section.getByRole("checkbox", { name: "Fewer, simpler replies" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/fewer words/);
    await userEvent.click(box);
    expect(onAbility).toHaveBeenCalledWith({ ...DEFAULT_ABILITY, reading: "short" });
  });

  it("turns fewer, simpler replies back off to full reading, and shows it on for short reading", async () => {
    const onAbility = vi.fn();
    render(<SettingsPanel {...panelProps({ ability: { ...DEFAULT_ABILITY, reading: "short" }, onAbility })} />);
    const box = screen.getByRole("checkbox", { name: "Fewer, simpler replies" });
    expect(box).toBeChecked();
    await userEvent.click(box);
    expect(onAbility).toHaveBeenCalledWith({ ...DEFAULT_ABILITY, reading: "full" });
  });

  it("changes any ability from Settings", async () => {
    const onAbility = vi.fn();
    render(<SettingsPanel {...panelProps({ ability: DEFAULT_ABILITY, onAbility })} />);
    await userEvent.click(within(screen.getByRole("group", { name: "Which hand do you use?" })).getByRole("radio", { name: "Right hand only" }));
    expect(onAbility).toHaveBeenCalledWith({ ...DEFAULT_ABILITY, hands: "right" });
  });

  const showLeaves = () => userEvent.click(screen.getByRole("button", { name: "Show what leaves this device" }));

  it("says in What leaves this device where the voice is made", async () => {
    const said = () => within(screen.getByRole("region", { name: "What leaves this device" })).getByText("Your voice", { selector: "dt" }).nextElementSibling?.textContent;
    const { rerender } = render(<SettingsPanel {...panelProps()} voiceEngine="device" />);
    await showLeaves();
    expect(said()).toBe("Each line you speak is made by this device's built-in voice. Nothing is sent.");
    rerender(<SettingsPanel {...panelProps()} voiceEngine="on-device-ai" />);
    expect(said()).toBe("Each line you speak is made on this device by a voice downloaded once. Nothing is sent.");
    rerender(<SettingsPanel {...panelProps()} voiceEngine="server" />);
    expect(said()).toMatch(/sent through OnBeat's server to the voice service/);
  });

  it("says where lines are spoken for the voice row", () => {
    const { rerender } = render(<SettingsPanel {...panelProps()} voiceLabel="Female, American, bright" onVoice={vi.fn()} />);
    expect(screen.getByText(/sent through OnBeat to our voice service to be spoken/)).toBeVisible();
    rerender(<SettingsPanel {...panelProps()} voiceLabel="Your device's voice" voiceEngine="device" onVoice={vi.fn()} />);
    expect(screen.queryByText(/sent through OnBeat to our voice service to be spoken/)).toBeNull();
    expect(screen.getByText("Lines you say are spoken on this device. They aren't sent to our voice service.")).toBeVisible();
  });

  it("says in Settings where lines go when ElevenLabs speaks the OnBeat voice (stand-in), and only then", async () => {
    const said = () => within(screen.getByRole("region", { name: "What leaves this device" })).getByText("Your voice", { selector: "dt" }).nextElementSibling?.textContent;
    const { rerender } = render(<SettingsPanel {...panelProps()} voiceLabel="Female, American, bright" onVoice={vi.fn()} standIn />);
    expect(screen.getByText(/sent through OnBeat to ElevenLabs, a voice service, to be spoken in a voice like this one/)).toBeVisible();
    expect(screen.queryByText(/to our voice service to be spoken/)).toBeNull();
    await showLeaves();
    expect(said()).toMatch(/to a voice service, which makes the audio in a voice like the one you picked/);
    // A voice made on this device sends nothing, whatever the server has.
    rerender(<SettingsPanel {...panelProps()} voiceLabel="Your device's voice" voiceEngine="device" onVoice={vi.fn()} standIn />);
    expect(screen.getByText("Lines you say are spoken on this device. They aren't sent to our voice service.")).toBeVisible();
    expect(said()).toBe("Each line you speak is made by this device's built-in voice. Nothing is sent.");
    // The server says no stand-in: the voice service.
    rerender(<SettingsPanel {...panelProps()} voiceLabel="Female, American, bright" onVoice={vi.fn()} standIn={false} />);
    expect(screen.getByText(/sent through OnBeat to our voice service to be spoken/)).toBeVisible();
  });

  it("lists what leaves the device, feature by feature, behind a button next to the toggles", async () => {
    render(<SettingsPanel {...panelProps()} />);
    expect(screen.queryByRole("region", { name: "What leaves this device" })).toBeNull();
    await showLeaves();
    // No study can be joined in tests (no contact or REB number set), so that row is left out.
    expect(screen.queryByText("Research study", { selector: "dt" })).not.toBeInTheDocument();
    const section = within(screen.getByRole("region", { name: "What leaves this device" }));
    const features = section.getAllByRole("term").map((t) => t.textContent);
    expect(features).toEqual(leavesDeviceItems("server", false).map(([feature]) => feature));
    for (const feature of ["Words", "Ask OnBeat", "Partner view", "Scripts", "Feedback"]) expect(features).toContain(feature);
    const said = (feature: string) => section.getByText(feature, { selector: "dt" }).nextElementSibling?.textContent;
    expect(said("Clearer captions")).toMatch(/Off until you turn it on.*audio of that line goes through OnBeat's server to a caption service\. OnBeat doesn't store it; the service handles it under its own terms\./);
    expect(said("Replies")).toMatch(/what the other person just said, the last 4 turns of the conversation \(both of you\), what you have typed, a line about the situation \(the day and time of day, the place, and the name of the person you are talking with, when you have set them\), the few notes that match, and a few of your saved phrases as style examples/);
    expect(said("Your voice")).toBe("Each line you speak is sent through OnBeat's server to the voice service, which makes the audio. It isn't stored or logged.");
    expect(said("Suggested notes")).toMatch(/Off until you turn it on.*Nothing is saved until you choose Keep\./);
    expect(said("Timing stats")).toMatch(/Off until you turn it on\..*never what anyone said\..*stay on this device\./);
    expect(said("Analytics")).toBe("What you or the other person says is never sent to analytics.");
    // After the toggles it describes, before the shortcuts.
    const order = [screen.getByRole("checkbox", { name: "Suggest notes from my conversations" }), section.getByRole("heading", { name: "What leaves this device" }), screen.getByRole("heading", { name: "Keyboard shortcuts" })];
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lists the keyboard shortcuts", async () => {
    render(<SettingsPanel {...panelProps({ theme: "dark", digitKeys: false })} />);
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Number keys speak replies/ })).not.toBeChecked();
    for (const key of ["1, 2, 3", "Alt+1, Alt+2", "Enter", "Up arrow", "Esc"]) expect(screen.getByText(key)).toBeInTheDocument();
  });
});

const stats = {
  medianTimeToSpeakMs: 3200,
  timeToSpeakSamples: 12,
  spokenLines: 20,
  selections: 22,
  selectionsPerLine: 1.1,
  share: { typed: 0.1, edited: 0.3, accepted: 0.6 },
};

describe("Your numbers", () => {
  const section = () => within(screen.getByRole("region", { name: "Your numbers" }));

  it("is off until the user turns it on, and says what it keeps", async () => {
    const onMetricsLog = vi.fn();
    render(<SettingsPanel {...panelProps({ onMetricsLog })} />);
    const box = screen.getByRole("checkbox", { name: "Keep my timing stats" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/never what was said.*stays on this device/);
    await userEvent.click(box);
    expect(onMetricsLog).toHaveBeenCalledWith(true);
  });

  it("asks for the switch instead of showing numbers when there is nothing yet", () => {
    render(<SettingsPanel {...panelProps()} />);
    expect(section().getByText("Turn on timing stats to see how quickly you speak.")).toBeInTheDocument();
    expect(section().queryByText("Time to speak")).toBeNull();
  });

  it("shows the median time to speak, picks per line and how lines were made, for the last 7 days", () => {
    render(<SettingsPanel {...panelProps({ metricsLog: true, stats })} />);
    const said = (label: string) => section().getByText(label, { selector: "dt" }).nextElementSibling?.textContent;
    expect(screen.getByRole("heading", { name: "Your numbers" })).toBeInTheDocument();
    expect(said("Time to speak")).toBe("3.2 s median, over 12 turns");
    expect(said("Picks per line")).toBe("1.1");
    expect(said("How lines are made")).toBe("60% accepted, 30% edited, 10% typed");
    expect(section().getByText(/last 7 days/)).toBeInTheDocument();
  });

  it("says so when there are no turns to time yet, with logging on", () => {
    render(<SettingsPanel {...panelProps({ metricsLog: true, stats: { ...stats, medianTimeToSpeakMs: null, timeToSpeakSamples: 0, spokenLines: 0, selections: 0, selectionsPerLine: null, share: null } })} />);
    expect(section().getByText("Nothing yet. Numbers appear after a few turns.")).toBeInTheDocument();
  });

  it("carries the response-gap timer as a line, with no ?timer needed", () => {
    render(<SettingsPanel {...panelProps({ metricsLog: true, stats, gaps: [400, 1200, 800] })} />);
    expect(section().getByText("Replies were ready 0.8 s after they stopped. Median 0.8 s over 3 turns.")).toBeInTheDocument();
  });

  it("deletes the stats on request", async () => {
    const onClearStats = vi.fn();
    render(<SettingsPanel {...panelProps({ metricsLog: true, stats, onClearStats })} />);
    await userEvent.click(section().getByRole("button", { name: "Delete my stats" }));
    expect(onClearStats).toHaveBeenCalled();
  });
});

describe("SettingsDrawer", () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <SettingsButton onOpen={() => setOpen(true)} />
        <SettingsDrawer
          open={open}
          onClose={() => setOpen(false)}
          {...panelProps()}
        />
      </>
    );
  }

  it("opens from the gear and closes with its close button, giving focus back to the gear", async () => {
    render(<Harness />);
    const gear = screen.getByRole("button", { name: "Settings" });
    await userEvent.click(gear);
    const drawer = await screen.findByRole("dialog", { name: "Settings" }, { timeout: 5000 });
    expect(within(drawer).getByRole("radio", { name: "Match this device" })).toBeChecked();
    await userEvent.click(within(drawer).getByRole("button", { name: "Close settings" }));
    expect(drawer).not.toHaveAttribute("open");
    expect(gear).toHaveFocus();
  });
});
