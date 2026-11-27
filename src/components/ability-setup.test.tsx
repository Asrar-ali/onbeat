import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import { AbilityFields, AbilitySetup } from "./ability-setup";
import { ProfileSetup } from "./profile-setup";

const group = (name: string) => within(screen.getByRole("group", { name }));

function Part({ part, onNext = vi.fn(), onSkip = vi.fn(), onBack, initial = {} }: { part: "use" | "senses"; onNext?: () => void; onSkip?: () => void; onBack?: () => void; initial?: Partial<AbilityProfile> }) {
  const [value, setValue] = useState<Partial<AbilityProfile>>(initial);
  return <AbilitySetup part={part} value={value} onChange={setValue} onNext={onNext} onSkip={onSkip} onBack={onBack} />;
}

describe("AbilitySetup", () => {
  it("the first screen asks only how you press and type", () => {
    render(<Part part="use" />);
    expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual([
      "Can you type?",
      "Which hand do you use?",
      "How do you press things?",
    ]);
  });

  it("starts with nothing chosen: no answer is ticked for the person, including the speech one", () => {
    render(<Part part="use" />);
    expect(screen.getAllByRole("radio").filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    cleanup();
    render(<Part part="senses" />);
    expect(screen.getAllByRole("radio").filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    expect(group("How is your speech?").getByRole("radio", { name: "I can't use my voice (I type or pick)" })).not.toBeChecked();
  });

  it("explains a switch and says what happens when it is picked", async () => {
    render(<Part part="use" />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(group("How do you press things?").getByRole("radio", { name: "A switch" })).toHaveAccessibleDescription(/One button/);
    await userEvent.click(group("How do you press things?").getByRole("radio", { name: "A switch" }));
    expect(screen.getByRole("status")).toHaveTextContent(/lights one choice at a time/);
  });

  it("puts the main button first, then Back and Skip", () => {
    render(<Part part="use" onBack={() => {}} />);
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Next", "Back", "Skip abilities"]);
  });

  it("the second screen asks about speech, hearing, seeing and reading", () => {
    render(<Part part="senses" />);
    expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual([
      "How is your speech?",
      "Can you hear other people?",
      "Can you see the screen?",
      "How much can you read?",
    ]);
  });

  it("offers 'I can't use my voice (I type or pick)' as the speech option that replaces 'I don't use speech'", () => {
    render(<Part part="senses" />);
    expect(group("How is your speech?").getByRole("radio", { name: "I can't use my voice (I type or pick)" })).toBeInTheDocument();
    expect(screen.queryByText("I don't use speech")).toBeNull();
  });

  it("can be skipped", async () => {
    const onSkip = vi.fn();
    render(<Part part="use" onSkip={onSkip} />);
    await userEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("starts from earlier choices when you come back to it", () => {
    render(<Part part="use" initial={{ ...DEFAULT_ABILITY, input: "switch" }} />);
    expect(group("How do you press things?").getByRole("radio", { name: "A switch" })).toBeChecked();
  });

  it("has a Back button when there is somewhere to go back to", async () => {
    const onBack = vi.fn();
    render(<Part part="use" onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("every choice is a radio at least 48 px tall to tap", () => {
    render(<Part part="senses" />);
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

describe("ProfileSetup abilities steps", () => {
  async function toAbilities() {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} voiceMode="natural" voiceProgress={100} voice={null} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    return onDone;
  }
  const next = () => userEvent.click(screen.getByRole("button", { name: "Next" }));

  it("takes two short screens between About you and the voice (steps 3 and 4 of 8)", async () => {
    await toAbilities();
    expect(screen.getByRole("heading", { name: "How do you use your phone or computer?" })).toHaveFocus();
    expect(screen.getByText("Step 3 of 8")).toBeVisible();
    expect(screen.getAllByRole("group")).toHaveLength(3);
    await next();
    expect(screen.getByRole("heading", { name: "How do you talk, hear and see?" })).toBeVisible();
    expect(screen.getByText("Step 4 of 8")).toBeVisible();
    expect(screen.getAllByRole("group")).toHaveLength(4);
    await next();
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toBeVisible();
    expect(screen.getByText("Step 5 of 8")).toBeVisible();
  });

  it("hands the choices from both screens to onDone", async () => {
    const onDone = await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await next();
    await userEvent.click(group("How is your speech?").getByRole("radio", { name: "Slurred" }));
    await next();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    // What was answered, over the defaults for what was not.
    expect(onDone.mock.calls[0][3]).toEqual({ ...DEFAULT_ABILITY, hands: "left", speech: "slurred" });
  });

  it("Next with nothing chosen saves no abilities: nothing is claimed for the person", async () => {
    const onDone = await toAbilities();
    await next();
    await next();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][3]).toBeUndefined();
  });

  it("Skip abilities on the first screen drops every choice, and says it skips both screens", async () => {
    const onDone = await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip abilities" }));
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toBeVisible();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][3]).toBeUndefined();
  });

  it("Skip on the second screen keeps how you press things (a switch stays a switch) and defaults only that screen's answers", async () => {
    const onDone = await toAbilities();
    await userEvent.click(group("How do you press things?").getByRole("radio", { name: "A switch" }));
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Left hand only" }));
    await next();
    await userEvent.click(group("How is your speech?").getByRole("radio", { name: "Slurred" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toBeVisible();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][3]).toEqual({ ...DEFAULT_ABILITY, input: "switch", hands: "left" });
  });

  it("keeps the choices when you go back from the second screen or the voice", async () => {
    await toAbilities();
    await userEvent.click(group("Which hand do you use?").getByRole("radio", { name: "Right hand only" }));
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(group("Which hand do you use?").getByRole("radio", { name: "Right hand only" })).toBeChecked();
  });
});
