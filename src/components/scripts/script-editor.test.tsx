import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { listScripts, saveScript } from "@/harness/scripts/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { ScriptEditor } from "./script-editor";

function setup() {
  const kv = memoryKeyValue();
  const onRun = vi.fn();
  const onClose = vi.fn();
  const announce = vi.fn();
  render(<ScriptEditor profileId="p1" kv={kv} onRun={onRun} onClose={onClose} announce={announce} />);
  return { kv, onRun, onClose, announce, user: userEvent.setup() };
}

const button = (name: string) => screen.getByRole("button", { name });
const steps = () => screen.getAllByRole("textbox", { name: /^Step \d+$/ }).map((e) => (e as HTMLTextAreaElement).value);

describe("ScriptEditor", () => {
  it("says there are no scripts yet, and offers a new one", async () => {
    setup();
    expect(await screen.findByText(/no scripts yet/i)).toBeInTheDocument();
    expect(button("New script")).toBeInTheDocument();
  });

  it("makes a script from a title and steps", async () => {
    const { user, kv, announce } = setup();
    await user.click(await screen.findByRole("button", { name: "New script" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Physio");
    await user.type(screen.getByRole("textbox", { name: "Step 1" }), "I use this device to talk.");
    await user.click(button("Add step"));
    await user.type(screen.getByRole("textbox", { name: "Step 2" }), "My arm is weaker at night.");
    await user.click(button("Save script"));
    expect(await screen.findByText("Physio")).toBeInTheDocument();
    const saved = await listScripts("p1", kv);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ title: "Physio", steps: ["I use this device to talk.", "My arm is weaker at night."] });
    expect(saved[0].aiDrafted).toBeUndefined();
    expect(announce).toHaveBeenCalledWith("Script saved");
  });

  it("changes, reorders and removes steps of a script", async () => {
    const kv = memoryKeyValue();
    await saveScript("p1", { title: "Physio", steps: ["one", "two", "three"] }, kv);
    const onRun = vi.fn();
    render(<ScriptEditor profileId="p1" kv={kv} onRun={onRun} onClose={() => {}} announce={() => {}} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit Physio" }));
    expect(steps()).toEqual(["one", "two", "three"]);

    await user.click(button("Move step 3 up"));
    expect(steps()).toEqual(["one", "three", "two"]);
    await user.click(button("Move step 1 down"));
    expect(steps()).toEqual(["three", "one", "two"]);
    expect(button("Move step 1 up")).toBeDisabled();
    expect(button("Move step 3 down")).toBeDisabled();

    await user.clear(screen.getByRole("textbox", { name: "Step 2" }));
    await user.type(screen.getByRole("textbox", { name: "Step 2" }), "uno");
    await user.click(button("Remove step 3"));
    expect(steps()).toEqual(["three", "uno"]);

    await user.click(button("Save script"));
    await screen.findByRole("button", { name: "Edit Physio" });
    expect((await listScripts("p1", kv))[0].steps).toEqual(["three", "uno"]);
  });

  it("leaves a script as it was when editing is cancelled", async () => {
    const kv = memoryKeyValue();
    await saveScript("p1", { title: "Physio", steps: ["one"] }, kv);
    render(<ScriptEditor profileId="p1" kv={kv} onRun={() => {}} onClose={() => {}} announce={() => {}} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit Physio" }));
    await user.type(screen.getByRole("textbox", { name: "Step 1" }), " changed");
    await user.click(button("Cancel"));
    expect((await listScripts("p1", kv))[0].steps).toEqual(["one"]);
  });

  it("asks for a title and a step, and saves nothing without them", async () => {
    const { user, kv } = setup();
    await user.click(await screen.findByRole("button", { name: "New script" }));
    await user.click(button("Save script"));
    expect(screen.getByRole("alert")).toHaveTextContent("Give your script a title and at least one step.");
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Physio");
    await user.click(button("Save script"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(await listScripts("p1", kv)).toEqual([]);
  });

  it("asks before deleting a script", async () => {
    const kv = memoryKeyValue();
    await saveScript("p1", { title: "Physio", steps: ["one"] }, kv);
    await saveScript("p1", { title: "Pharmacy", steps: ["two"] }, kv);
    render(<ScriptEditor profileId="p1" kv={kv} onRun={() => {}} onClose={() => {}} announce={() => {}} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete Physio" }));
    expect(screen.getByText(/Delete "Physio"\?/)).toBeInTheDocument();
    await user.click(button("Keep it"));
    expect(await listScripts("p1", kv)).toHaveLength(2);

    await user.click(button("Delete Physio"));
    await user.click(button("Delete"));
    await waitFor(async () => expect((await listScripts("p1", kv)).map((s) => s.title)).toEqual(["Pharmacy"]));
    expect(screen.queryByText("Physio")).toBeNull();
  });

  it("opens a script in the runner", async () => {
    const kv = memoryKeyValue();
    const made = await saveScript("p1", { title: "Physio", steps: ["one", "two"] }, kv);
    const onRun = vi.fn();
    render(<ScriptEditor profileId="p1" kv={kv} onRun={onRun} onClose={() => {}} announce={() => {}} />);
    const user = userEvent.setup();
    const row = (await screen.findByText("Physio")).closest("li")!;
    expect(within(row).getByText("2 steps")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Physio" }));
    expect(onRun).toHaveBeenCalledWith(made);
  });

  it("closes", async () => {
    const { user, onClose } = setup();
    await user.click(await screen.findByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });
});
