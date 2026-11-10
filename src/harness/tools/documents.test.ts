// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ToolContext } from "@/harness/agent/types";
import { ToolError } from "./core";
import { registerDocumentTools } from "./documents";
import type { FormFillResult } from "./document-schemas";
import { getTool } from "./registry";

registerDocumentTools();

const notes = [
  { id: "n-name", kind: "about-me", text: "My name is Maya Chen." },
  { id: "n-birth", kind: "about-me", text: "My birthday is March 2nd, 1960." },
  { id: "n-cell", kind: "about-me", text: "My cell is 555-0102." },
  { id: "n-sam", kind: "person", text: "Sam's birthday is June 9th, 1971. Sam's cell is 555-0199." },
  { id: "n-stairs", kind: "about-me", text: "No stairs please. I use a ramp." },
];

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  sessionId: "s",
  notes,
  userTexts: ["Read this letter to me"],
  untrustedTexts: [],
  partnerSaid: "",
  maxReplyWords: 12,
  ...over,
});

const run = (name: string, args: unknown, c = ctx()) => {
  const t = getTool(name)!;
  return t.run(t.args.parse(args), c);
};

const fill = async (proposals: unknown[], c = ctx()) => ((await run("form.fill", { proposals }, c)) as FormFillResult).proposals;

describe("document.read", () => {
  it("is a server tool that only drafts", () => {
    expect(getTool("document.read")).toMatchObject({ tier: "draft", where: "server" });
  });

  it("gives back a short plain reading, the key points and the deadlines", async () => {
    const out = await run("document.read", { plain: "This is a letter from the clinic. Your visit is moved. Call to confirm.", keyPoints: ["Visit moved"], deadlines: ["Call by May 3"] }, ctx({ untrustedTexts: ["The clinic moved your visit. Call to confirm by May 3."] }));
    expect(out).toEqual({ plain: "This is a letter from the clinic. Your visit is moved. Call to confirm.", keyPoints: ["Visit moved"], deadlines: ["Call by May 3"] });
  });

  it("makes the model shorten a reading over 120 words", async () => {
    const long = Array.from({ length: 13 }, () => "one two three four five six seven eight nine ten.").join(" ");
    await expect(run("document.read", { plain: long })).rejects.toThrow(/120 words or fewer/);
  });

  it("makes the model split a long sentence", async () => {
    const sentence = `${Array.from({ length: 30 }, () => "word").join(" ")}.`;
    const err = await run("document.read", { plain: sentence }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolError);
    expect((err as Error).message).toMatch(/too long/);
  });
});

describe("document.read grounding (final review)", () => {
  const letter = "Dear Maya. Your clinic visit is on May 3. Please bring your baclofen 10 mg. Call 555-0102 if you cannot come.";
  const withLetter = () => ctx({ untrustedTexts: [letter] });

  it("keeps points and deadlines the document says", async () => {
    const out = (await run("document.read", { plain: "Your visit is on May 3. Bring your baclofen 10 mg.", keyPoints: ["Bring baclofen 10 mg"], deadlines: ["May 3"] }, withLetter())) as { plain: string; keyPoints: string[]; deadlines: string[] };
    expect(out.deadlines).toEqual(["May 3"]);
    expect(out.keyPoints).toEqual(["Bring baclofen 10 mg"]);
    expect(out.plain).toBe("Your visit is on May 3. Bring your baclofen 10 mg.");
  });

  it("drops a deadline with a date the document never gives", async () => {
    const out = (await run("document.read", { plain: "Your visit is soon.", keyPoints: [], deadlines: ["May 3", "Call by June 12"] }, withLetter())) as { deadlines: string[] };
    expect(out.deadlines).toEqual(["May 3"]);
  });

  it("drops a key point with a dose the document never gives", async () => {
    const out = (await run("document.read", { plain: "Your visit is soon.", keyPoints: ["Bring baclofen 10 mg", "Take baclofen 40 mg daily"], deadlines: [] }, withLetter())) as { keyPoints: string[] };
    expect(out.keyPoints).toEqual(["Bring baclofen 10 mg"]);
  });

  it("drops a sentence of the reading with an invented date, and keeps the rest", async () => {
    const out = (await run("document.read", { plain: "Your visit is on May 3. You must pay by June 12.", keyPoints: [], deadlines: [] }, withLetter())) as { plain: string };
    expect(out.plain).toBe("Your visit is on May 3.");
  });

  it("drops a sentence naming a medicine the document never names", async () => {
    const out = (await run("document.read", { plain: "Bring your baclofen. Start warfarin as well.", keyPoints: [], deadlines: [] }, withLetter())) as { plain: string };
    expect(out.plain).toBe("Bring your baclofen.");
  });

  it("says so when something was left out, and says nothing otherwise", async () => {
    const left = (await run("document.read", { plain: "Your visit is on May 3. You must pay by June 12.", keyPoints: [], deadlines: [] }, withLetter())) as { leftOut?: boolean };
    expect(left.leftOut).toBe(true);
    const whole = (await run("document.read", { plain: "Your visit is on May 3.", keyPoints: [], deadlines: [] }, withLetter())) as { leftOut?: boolean };
    expect(whole).not.toHaveProperty("leftOut");
  });

  it("refuses a reading with nothing in it the document backs", async () => {
    await expect(run("document.read", { plain: "Pay 200 dollars by June 12.", keyPoints: [], deadlines: [] }, withLetter())).rejects.toThrow(/document/);
  });
});

describe("form.extract", () => {
  it("numbers the fields itself and drops options a choice can't use", async () => {
    const out = await run("form.extract", {
      fields: [
        { label: "Full name", kind: "text" },
        { label: "Language", kind: "choice", options: ["English", "French"] },
        { label: "Sex", kind: "choice" },
        { label: "I agree", kind: "check", options: ["x"] },
      ],
    });
    expect(out).toEqual({
      fields: [
        { id: "f1", label: "Full name", kind: "text" },
        { id: "f2", label: "Language", kind: "choice", options: ["English", "French"] },
        { id: "f3", label: "Sex", kind: "text" },
        { id: "f4", label: "I agree", kind: "check" },
      ],
    });
  });
});

describe("form.fill", () => {
  it("takes a value from the note that says it, whatever note id the model named", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Full name", value: "Maya Chen", source: "n-name" },
      { fieldId: "f2", label: "Name", value: "maya chen", source: "somewhere" },
    ]);
    expect(out).toEqual([
      { fieldId: "f1", label: "Full name", value: "Maya Chen", source: "n-name" },
      { fieldId: "f2", label: "Name", value: "maya chen", source: "n-name" },
    ]);
  });

  it("turns a field no note backs into a question for the person, and never keeps an invented value", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Health card number", value: "1234 567 890", source: "n-name" },
      { fieldId: "f2", label: "Family doctor", value: "", source: "ask" },
    ]);
    expect(out).toEqual([
      { fieldId: "f1", label: "Health card number", value: "", source: "ask", question: 'What should I write for "Health card number"?' },
      { fieldId: "f2", label: "Family doctor", value: "", source: "ask", question: 'What should I write for "Family doctor"?' },
    ]);
  });

  it("proposes a date of birth only from a note written as the person's own", async () => {
    const own = await fill([{ fieldId: "f1", label: "Date of birth", value: "1960-03-02", source: "n-birth" }]);
    expect(own[0]).toMatchObject({ value: "1960-03-02", source: "n-birth" });

    // Sam's birthday is in the notes, but it is not the person's.
    const other = await fill([{ fieldId: "f1", label: "Date of birth", value: "June 9th, 1971", source: "n-sam" }]);
    expect(other[0]).toMatchObject({ value: "", source: "ask" });

    // A wrong date for the person is not backed either.
    const wrong = await fill([{ fieldId: "f1", label: "Date of birth", value: "March 3rd, 1960", source: "n-birth" }]);
    expect(wrong[0]).toMatchObject({ source: "ask" });
  });

  it("keeps the person's birth date and phone out of fields about something else", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Date of appointment", value: "March 2nd, 1960", source: "n-birth" },
      { fieldId: "f2", label: "Emergency contact phone", value: "555-0102", source: "n-cell" },
      { fieldId: "f3", label: "Phone", value: "555-0102", source: "n-cell" },
      { fieldId: "f4", label: "Phone", value: "555-0199", source: "n-sam" },
    ]);
    expect(out.map((p) => p.source)).toEqual(["ask", "ask", "n-cell", "ask"]);
  });

  it("asks for a value that is only part of a word in a note, and for a single letter", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Surname", value: "Che", source: "n-name" },
      { fieldId: "f2", label: "Initial", value: "M", source: "n-name" },
    ]);
    expect(out.map((p) => p.source)).toEqual(["ask", "ask"]);
  });

  it("asks when the model leaves out the field's label, so someone else's birthday can't slip in", async () => {
    const out = await fill([{ fieldId: "f1", value: "June 9th, 1971", source: "n-sam" }]);
    expect(out[0]).toMatchObject({ value: "", source: "ask" });
  });

  it("does not fill labels the identity check misses with someone else's date, year or number", async () => {
    const out = await fill([
      { fieldId: "f1", label: "D.O.B.", value: "June 9th, 1971", source: "n-sam" },
      { fieldId: "f2", label: "Year of birth", value: "1971", source: "n-sam" },
      { fieldId: "f3", label: "Birth", value: "June 9th, 1971", source: "n-sam" },
      { fieldId: "f4", label: "Tel.", value: "555-0199", source: "n-sam" },
      { fieldId: "f5", label: "Contact number", value: "555-0199", source: "n-sam" },
      // A label nothing knows: dates, years and numbers are still not filled from a note.
      { fieldId: "f6", label: "Reference", value: "1971", source: "n-sam" },
      { fieldId: "f7", label: "Number on file", value: "555-0199", source: "n-sam" },
    ]);
    expect(out.map((p) => p.source)).toEqual(Array(7).fill("ask"));
    // The person's own, under a label the check now reads, is still filled.
    const own = await fill([
      { fieldId: "f1", label: "D.O.B.", value: "March 2, 1960", source: "n-birth" },
      { fieldId: "f2", label: "Tel.", value: "555-0102", source: "n-cell" },
    ]);
    expect(own.map((p) => p.source)).toEqual(["n-birth", "n-cell"]);
  });

  it("does not take a yes, a no or a very short word from a note", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Do you smoke?", value: "No", source: "n-stairs" },
      { fieldId: "f2", label: "Allergies", value: "None", source: "n-stairs" },
      { fieldId: "f3", label: "Floor", value: "no", source: "n-stairs" },
      { fieldId: "f4", label: "Mobility aid", value: "ramp", source: "n-stairs" },
    ]);
    expect(out.map((p) => p.source)).toEqual(["ask", "ask", "ask", "n-stairs"]);
  });

  it("uses the label form.extract gave the field, not the model's", async () => {
    const c = ctx({ formFields: [{ id: "f1", label: "Date of birth" }, { id: "f2", label: "Full name" }] });
    // The model calls the birth date field "Name" to get Sam's birthday past the check.
    const out = await fill(
      [
        { fieldId: "f1", label: "Name", value: "June 9th, 1971", source: "n-sam" },
        { fieldId: "f2", label: "Full name", value: "Maya Chen", source: "n-name" },
        { fieldId: "f9", label: "Full name", value: "Maya Chen", source: "n-name" },
      ],
      c,
    );
    expect(out.map((p) => [p.fieldId, p.label, p.source])).toEqual([
      ["f1", "Date of birth", "ask"],
      ["f2", "Full name", "n-name"],
      // A field the form never had is not filled.
      ["f9", "Full name", "ask"],
    ]);
  });

  it("answers each field once", async () => {
    const out = await fill([
      { fieldId: "f1", label: "Name", value: "Maya Chen", source: "n-name" },
      { fieldId: "f1", label: "Name", value: "Someone Else", source: "n-name" },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].value).toBe("Maya Chen");
  });
});
