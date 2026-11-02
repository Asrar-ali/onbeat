import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendLedger, hashText, keepMyWords, setKeepMyWords } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { LedgerView } from "./ledger-view";

afterEach(() => vi.restoreAllMocks());

async function seed() {
  const kv = memoryKeyValue();
  await setKeepMyWords("p1", true, kv);
  await appendLedger("p1", { at: 1_800_000_000_000, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("Hello."), text: "Hello." }, kv);
  await appendLedger("p1", { at: 1_800_000_100_000, kind: "action", how: "agent-approved", aiDrafted: true, tool: "handoff.share", textHash: await hashText("Share it"), text: "Share it" }, kv);
  return kv;
}

describe("LedgerView", () => {
  it("lists what was said and approved, newest first, with how and whether OnBeat drafted it", async () => {
    const kv = await seed();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} />);
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("You approved: handoff.share");
    expect(items[0]).toHaveTextContent("OnBeat drafted it and you said yes");
    expect(items[0]).toHaveTextContent("OnBeat drafted the words.");
    expect(items[0]).toHaveTextContent("Share it");
    expect(items[1]).toHaveTextContent("You spoke");
    expect(items[1]).toHaveTextContent("You typed it");
    expect(items[1]).toHaveTextContent("You wrote the words.");
  });

  it("says when there is nothing yet", async () => {
    render(<LedgerView profileId="p1" kv={memoryKeyValue()} onDone={vi.fn()} />);
    expect(await screen.findByText("Nothing here yet.")).toBeVisible();
  });

  it("exports the record as JSON", async () => {
    const kv = await seed();
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), "blob:record"));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const announce = vi.fn();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} announce={announce} />);
    await screen.findAllByRole("listitem");
    await userEvent.click(screen.getByRole("button", { name: "Export my record" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const parsed = JSON.parse(await blob!.text()) as { v: number; profileId: string; entries: { how: string }[] };
    expect(blob!.type).toBe("application/json");
    expect(parsed).toMatchObject({ v: 1, profileId: "p1" });
    expect(parsed.entries.map((e) => e.how)).toEqual(["typed", "agent-approved"]);
    expect(announce).toHaveBeenCalledWith("Saved your record.");
  });

  it("turns keeping words on and off", async () => {
    const kv = memoryKeyValue();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} />);
    const box = await screen.findByRole("checkbox", { name: "Keep my words in the record" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    await waitFor(async () => expect(await keepMyWords("p1", kv)).toBe(true));
    await userEvent.click(box);
    await waitFor(async () => expect(await keepMyWords("p1", kv)).toBe(false));
  });

  it("is done", async () => {
    const onDone = vi.fn();
    render(<LedgerView profileId="p1" kv={memoryKeyValue()} onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalled();
  });
});
