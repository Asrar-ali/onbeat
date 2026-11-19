import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE, type VoiceChoice } from "@/lib/voice/choices";
import {
  ElevenLabsVoiceSettings,
  loadElevenVoices,
  type ElevenVoiceInfo,
} from "./elevenlabs-voice-settings";

const VOICES: ElevenVoiceInfo[] = [
  { id: "abcdefgh1234", name: "My own voice", category: "cloned" },
  { id: "zyxwvuts9876", name: "Rachel", category: "premade" },
];

function Harness({
  start = DEFAULT_VOICE,
  load,
  onSave,
}: {
  start?: VoiceChoice;
  load: () => Promise<ElevenVoiceInfo[] | null>;
  onSave?: (c: VoiceChoice) => void;
}) {
  const [c, setC] = useState(start);
  return (
    <ElevenLabsVoiceSettings
      choice={c}
      onChange={(n) => {
        setC(n);
        onSave?.(n);
      }}
      load={load}
    />
  );
}

describe("ElevenLabsVoiceSettings", () => {
  it("shows nothing when there are no voices to offer", async () => {
    const load = vi.fn(async () => null);
    const { container } = render(<Harness load={load} />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing, and asks for nothing, when the profile does not use the OnBeat voice service", () => {
    const load = vi.fn(async () => VOICES);
    const { container } = render(
      <Harness start={{ ...DEFAULT_VOICE, engine: "device" }} load={load} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(load).not.toHaveBeenCalled();
  });

  it("lists the voices, marks a cloned one, and saves the pick on the profile's choice", async () => {
    const onSave = vi.fn();
    render(<Harness load={async () => VOICES} onSave={onSave} />);
    expect(
      await screen.findByRole("radiogroup", { name: "Other voices" }),
    ).toBeVisible();
    expect(screen.getByRole("radio", { name: "OnBeat voice" })).toBeChecked();
    expect(screen.getByText("Made from a real person's voice")).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: /My own voice/ }));
    expect(onSave).toHaveBeenLastCalledWith({
      ...DEFAULT_VOICE,
      custom: {
        provider: "elevenlabs",
        voiceId: "abcdefgh1234",
        name: "My own voice",
      },
    });
    expect(screen.getByRole("radio", { name: /My own voice/ })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "OnBeat voice" }));
    expect(onSave).toHaveBeenLastCalledWith(DEFAULT_VOICE);
  });

  it("treats a professional or generated voice like a cloned one: the label and the consent line", async () => {
    for (const category of ["professional", "generated"]) {
      const { unmount } = render(
        <Harness
          load={async () => [
            VOICES[1],
            { id: "pro123456789", name: "Pro", category },
          ]}
        />,
      );
      const group = await screen.findByRole("radiogroup");
      expect(screen.getByText("Made from a real person's voice")).toBeVisible();
      expect(group).toHaveAccessibleDescription(
        /only with their permission/,
      );
      unmount();
    }
  });

  it("shows the consent line when a cloned voice is listed, and not otherwise", async () => {
    const { unmount } = render(<Harness load={async () => VOICES} />);
    expect(await screen.findByRole("radiogroup")).toHaveAccessibleDescription(
      /only with their permission/,
    );
    unmount();
    render(<Harness load={async () => [VOICES[1]]} />);
    expect(
      await screen.findByRole("radiogroup"),
    ).not.toHaveAccessibleDescription(/permission/);
  });

  it("says the OnBeat voice goes to ElevenLabs too when the server speaks it from there", async () => {
    render(<ElevenLabsVoiceSettings choice={DEFAULT_VOICE} onChange={() => {}} load={async () => VOICES} standIn />);
    await screen.findByRole("radiogroup");
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription(/whichever you pick here, the OnBeat voice too/);
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription(/a voice on this device does/);
  });

  it("names ElevenLabs in the privacy note and keeps every control reachable by keyboard", async () => {
    render(<Harness load={async () => VOICES} />);
    await screen.findByRole("radiogroup");
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription(
      /sent through OnBeat to ElevenLabs/,
    );
    await userEvent.tab();
    expect(screen.getByRole("radio", { name: "OnBeat voice" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: /My own voice/ })).toBeChecked();
    for (const r of screen.getAllByRole("radio"))
      expect(r).not.toHaveAttribute("hidden");
  });
});

describe("loadElevenVoices", () => {
  it("is null when the route refuses or fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response('{"error":"unconfigured"}', { status: 503 }),
      ),
    );
    expect(await loadElevenVoices()).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await loadElevenVoices()).toBeNull();
    vi.unstubAllGlobals();
  });
});
