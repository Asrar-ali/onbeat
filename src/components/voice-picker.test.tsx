import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE, type VoiceChoice } from "@/lib/voice/choices";
import type { VoiceEngine } from "@/lib/voice/engine";
import { VoicePicker, VoiceScreen } from "./voice-picker";

const fakeVoice = () =>
  ({ speak: vi.fn(async () => {}), sample: vi.fn(async () => {}), stop: vi.fn(), setEngine: vi.fn() }) as unknown as VoiceEngine & {
    speak: ReturnType<typeof vi.fn>;
    sample: ReturnType<typeof vi.fn>;
    setEngine: ReturnType<typeof vi.fn>;
  };

function Harness({ voice, mode = "natural" as const }: { voice: VoiceEngine; mode?: "natural" | "loading" | "basic" }) {
  const [value, setValue] = useState<VoiceChoice>(DEFAULT_VOICE);
  return <VoicePicker value={value} onChange={setValue} name="Tom" voice={voice} mode={mode} progress={40} />;
}

describe("VoicePicker", () => {
  it("changes the styles with the voice and accent", async () => {
    render(<Harness voice={fakeVoice()} />);
    // Accent, style and speed are folded behind a summary and a Change button.
    expect(screen.getByText("American accent, bright style, normal speed")).toBeVisible();
    expect(screen.queryByRole("radio", { name: "Clear" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByRole("radio", { name: "Clear" })).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: "Male" }));
    expect(screen.getByRole("radio", { name: "Deep" })).toBeChecked();
    expect(screen.queryByRole("radio", { name: "Clear" })).toBeNull();
    expect(screen.queryByText(/less natural/)).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Canadian" }));
    expect(screen.getByRole("radio", { name: "Warm" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "British" }));
    const styleRadios = within(screen.getByRole("group", { name: "Style" })).getAllByRole("radio");
    const styleNames = styleRadios.map((r) => r.closest("label")?.textContent ?? "");
    expect(styleNames).toEqual(["Calm", "Warm", "Bright", "Gentle"]);
  });

  it("plays a sample in the chosen voice and speed", async () => {
    const voice = fakeVoice();
    render(<Harness voice={voice} />);
    await userEvent.click(screen.getByRole("radio", { name: "Male" }));
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    await userEvent.click(screen.getByRole("radio", { name: "Faster" }));
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    expect(voice.sample).toHaveBeenCalledWith("Hi, I'm Tom. This is how I'll sound.", { voice: "m_us_deep", speed: 1.15 });
    expect(voice.speak).not.toHaveBeenCalled();
  });

  it("says the sample is being prepared until it has played", async () => {
    const voice = fakeVoice();
    let finish = () => {};
    voice.sample.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    render(<Harness voice={voice} />);
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    // Marked unavailable but not disabled, so a keyboard user's focus stays on it.
    const preparing = screen.getByRole("button", { name: "Preparing sample" });
    expect(preparing).toHaveAttribute("aria-disabled", "true");
    expect(preparing).toBeEnabled();
    await userEvent.click(preparing);
    expect(voice.sample).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole("button", { name: "Play a sample" })).not.toHaveAttribute("aria-disabled");
  });

  it("pressing Play a sample twice plays two samples and never calls onChange", async () => {
    const voice = fakeVoice();
    const onChange = vi.fn();
    render(
      <VoicePicker value={DEFAULT_VOICE} onChange={onChange} name="Tom" voice={voice} mode="natural" progress={0} />
    );
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    expect(voice.sample).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("waits for the voice to load", () => {
    render(<Harness voice={fakeVoice()} mode="loading" />);
    expect(screen.getByRole("button", { name: "Voice loading, 40%" })).toBeDisabled();
  });

  it("says the sample played in the device's voice only after a sample was played", async () => {
    render(<Harness voice={fakeVoice()} mode="basic" />);
    expect(screen.queryByText(/may not match this choice/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    expect(screen.getByText(/played in your device's voice, because OnBeat's own voice is not ready. It may not match this choice./)).toBeVisible();
  });
});

describe("VoicePicker engines", () => {
  it("offers three places the voice can come from, and the voice server is the default", () => {
    render(<Harness voice={fakeVoice()} />);
    const group = screen.getByRole("group", { name: "Where your voice comes from" });
    expect(within(group).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["OnBeat voice", "Device voice", "On-device AI voice"]);
    expect(within(group).getByRole("radio", { name: "OnBeat voice" })).toBeChecked();
  });

  it("says how big the on-device AI voice is before it is chosen", () => {
    render(<Harness voice={fakeVoice()} />);
    expect(screen.getByText("About 90 MB, downloads once")).toBeVisible();
    expect(screen.getByRole("radio", { name: "On-device AI voice" })).toHaveAccessibleDescription(/About 90 MB, downloads once/);
  });

  it("choosing the on-device AI voice starts it and keeps the choice", async () => {
    const voice = fakeVoice();
    const onChange = vi.fn();
    render(<VoicePicker value={DEFAULT_VOICE} onChange={onChange} name="Tom" voice={voice} mode="natural" progress={0} />);
    await userEvent.click(screen.getByRole("radio", { name: "On-device AI voice" }));
    expect(voice.setEngine).toHaveBeenCalledWith("on-device-ai");
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_VOICE, engine: "on-device-ai" });
  });

  it("choosing the device voice hides the choices it can't follow", async () => {
    const voice = fakeVoice();
    render(<Harness voice={voice} />);
    await userEvent.click(screen.getByRole("radio", { name: "Device voice" }));
    expect(voice.setEngine).toHaveBeenCalledWith("device");
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.queryByRole("group", { name: "Accent" })).toBeNull();
    expect(screen.getByRole("group", { name: "Speed" })).toBeVisible();
  });

  it("choosing the voice server again leaves no engine in the choice", async () => {
    const onChange = vi.fn();
    render(<VoicePicker value={{ ...DEFAULT_VOICE, engine: "device" }} onChange={onChange} name="Tom" voice={fakeVoice()} mode="basic" progress={0} />);
    await userEvent.click(screen.getByRole("radio", { name: "OnBeat voice" }));
    expect(onChange.mock.calls[0][0]).not.toHaveProperty("engine");
  });

  it("shows the download while the on-device AI voice loads", () => {
    render(<VoicePicker value={{ ...DEFAULT_VOICE, engine: "on-device-ai" }} onChange={vi.fn()} name="Tom" voice={fakeVoice()} mode="loading" progress={40} />);
    expect(screen.getByRole("button", { name: "Voice loading, 40%" })).toBeDisabled();
  });
});

describe("VoiceScreen", () => {
  it("saves the new choice", async () => {
    const onSave = vi.fn();
    render(<VoiceScreen initial={DEFAULT_VOICE} name="Tom" voice={fakeVoice()} mode="natural" progress={100} onSave={onSave} onCancel={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Your voice" })).toHaveFocus();
    await userEvent.click(screen.getByRole("radio", { name: "Male" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ gender: "male", accent: "american", style: "deep", speed: "normal", v: 2 });
  });
});
