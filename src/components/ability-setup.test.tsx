import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import { AbilityFields, AbilitySetup } from "./ability-setup";
import { ProfileSetup } from "./profile-setup";

const group = (name: string) => within(screen.getByRole("group", { name }));

describe("AbilitySetup", () => {
  it("starts on the defaults", () => {
    render(<AbilitySetup onSave={vi.fn()} onSkip={vi.fn()} />);
    expect(group("Can you type?").getByRole("radio", { name: "Yes, easily" })).toBeChecked();
    expect(group("Which hand do you use?").getByRole("radio", { name: "Both hands" })).toBeChecked();
    expect(group("How do you press things?").getByRole("radio", { name: "Touch or mouse" })).toBeChecked();
  });

  it("saves what was chosen", async () => {
    const onSave = vi.fn();
    render(<AbilitySetup onSave={onSave} onSkip={vi.fn()} />);
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await userEvent.click(group("How is your speech?").getByRole("radio", { name: "Slurred" }));
    await userEvent.click(group("How much can you read?").getByRole("radio", { name: "Short sentences" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onSave).toHaveBeenCalledWith<[AbilityProfile]>({ ...DEFAULT_ABILITY, hands: "left", speech: "slurred", reading: "short" });
  });

  it("can be skipped, which saves nothing", async () => {
    const onSave = vi.fn();
    const onSkip = vi.fn();
    render(<AbilitySetup onSave={onSave} onSkip={onSkip} />);
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Right hand only" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("starts from earlier choices when you come back to it", () => {
    render(<AbilitySetup initial={{ ...DEFAULT_ABILITY, input: "switch" }} onSave={vi.fn()} onSkip={vi.fn()} />);
    expect(group("How do you press things?").getByRole("radio", { name: "A switch" })).toBeChecked();
  });

  it("has a Back button when there is somewhere to go back to", async () => {
    const onBack = vi.fn();
    render(<AbilitySetup onSave={vi.fn()} onSkip={vi.fn()} onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("every choice is a radio at least 48 px tall to tap", () => {
    render(<AbilitySetup onSave={vi.fn()} onSkip={vi.fn()} />);
    for (const label of screen.getAllByRole("radio").map((r) => r.closest("label")!)) expect(label).toHaveClass("min-h-12");
  });
});

describe("AbilityFields", () => {
  function Host({ onChange }: { onChange: (p: AbilityProfile) => void }) {
    const [value, setValue] = useState<AbilityProfile>(DEFAULT_ABILITY);
    return (
      <AbilityFields
        value={value}
        idPrefix="t"
        onChange={(p) => {
          setValue(p);
          onChange(p);
        }}
      />
    );
  }

  it("changes one field and keeps the rest", async () => {
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await userEvent.click(group("Can you see the screen?").getByRole("radio", { name: "I can't see it" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ABILITY, vision: "none" });
    await userEvent.click(group("Can you hear other people?").getByRole("radio", { name: "I hear some" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ABILITY, vision: "none", hearing: "partial" });
  });
});

describe("ProfileSetup abilities step", () => {
  async function toAbilities() {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} voiceMode="natural" voiceProgress={100} voice={null} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    return onDone;
  }

  it("comes between About you and the voice, as step 3 of 5", async () => {
    await toAbilities();
    const heading = screen.getByRole("heading", { name: "How do you use your phone or computer?" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("Step 3 of 5")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toBeVisible();
    expect(screen.getByText("Step 4 of 5")).toBeVisible();
  });

  it("hands the choices to onDone", async () => {
    const onDone = await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][3]).toEqual({ ...DEFAULT_ABILITY, hands: "left" });
  });

  it("can be skipped: onDone gets no abilities, and choices made before Skip are dropped", async () => {
    const onDone = await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][3]).toBeUndefined();
  });

  it("keeps the choices when you go back from the voice", async () => {
    await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Right hand only" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(group("Which hand do you use?").getByRole("radio", { name: "Right hand only" })).toBeChecked();
  });
});
