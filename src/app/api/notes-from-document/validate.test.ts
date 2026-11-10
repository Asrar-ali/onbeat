// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkDocumentNotes, documentDate } from "./validate";

const DOC = `DISCHARGE SUMMARY
Patient: Raj Mehta
Date of birth: 14 March 1958
Admitted: 2 September 2026    Discharged: 23 September 2026
Medications
- Aspirin 81 mg, once a day, with breakfast
- Atorvastatin 40 mg, once a day, in the evening
Follow-up
- Physiotherapy twice a week (Tuesday and Friday), at the Lakeshore outpatient clinic.
- Family doctor visit in two weeks to check blood pressure.`;

const today = new Date(Date.UTC(2026, 10, 5));
const H = "Discharge summary 23 Sep 2026\n";
/** The note the check gives back for one medicine note, or null when it is left out. */
const quote = (doc: string, note: string, file?: string) => checkDocumentNotes([{ kind: "routine", text: note }], doc, today, file).notes[0]?.text ?? null;

describe("documentDate", () => {
  it("is never a date after today", () => {
    expect(documentDate("Seen 23 September 2026. Next visit 14 January 2027.", today)?.toISOString().slice(0, 10)).toBe("2026-09-23");
  });

  it("is the latest date the document gives, not a birth date", () => {
    expect(documentDate(DOC)?.toISOString().slice(0, 10)).toBe("2026-09-23");
    expect(documentDate("No dates here.")).toBeNull();
    expect(documentDate("Seen on 2026-10-01 and September 3, 2026.")?.toISOString().slice(0, 10)).toBe("2026-10-01");
  });
});

describe("checkDocumentNotes: a medicine note is one document line, word for word (round 5 ruling 3)", () => {
  it("replaces the model's words with the one line that gives that dose and how often, and says where it is from", () => {
    expect(quote(DOC, "I take Aspirin 81 mg once a day with breakfast.", "discharge.pdf")).toBe("From discharge.pdf: '- Aspirin 81 mg, once a day, with breakfast'");
    expect(quote(DOC, "Atorvastatin 40 mg once a day.")).toBe("From your document: '- Atorvastatin 40 mg, once a day, in the evening'");
    expect(quote(DOC, "On 23 Sep 2026 the discharge list said: aspirin 81 mg once a day. Check with the pharmacist.")).toBe("From your document: '- Aspirin 81 mg, once a day, with breakfast'");
  });

  it("keeps only the file's own name, and not a long one", () => {
    expect(quote(DOC, "Aspirin 81 mg once a day.", "C:\\scans\\letter.pdf")).toBe("From letter.pdf: '- Aspirin 81 mg, once a day, with breakfast'");
    expect(quote(DOC, "Aspirin 81 mg once a day.", `${"x".repeat(100)}.pdf`)).toMatch(/^From x{1,60}…: '/);
  });

  it("drops a note that lost its dose or how often, or gives one the document doesn't give for that medicine", () => {
    expect(quote(DOC, "I take Aspirin 81 mg with breakfast.")).toBeNull();
    expect(quote(DOC, "I take Atorvastatin in the evening, once a day.")).toBeNull();
    expect(quote(DOC, "Aspirin 81 mg twice a day.")).toBeNull();
    expect(quote(DOC, "Aspirin 81 mg every 4 hours.")).toBeNull();
    expect(quote(`${DOC}\n- Physiotherapy twice a week.`, "Aspirin 81 mg twice a week.")).toBeNull();
    expect(quote(DOC, "Aspirin 40 mg once a day.")).toBeNull();
    expect(quote(DOC, "Aspirin 325 mg once a day.")).toBeNull();
  });

  it("drops daily for twice daily, and another medicine's dose or how often on the same line", () => {
    const line = "Medications: Aspirin 81 mg once daily, Atorvastatin 40 mg twice daily.";
    expect(quote(line, "Atorvastatin 40 mg daily.")).toBeNull();
    expect(quote(line, "Aspirin 81 mg twice daily.")).toBeNull();
    // A line naming two medicines is never quoted.
    expect(quote(line, "Aspirin 81 mg once daily.")).toBeNull();
  });

  it("drops a note that names more than one medicine", () => {
    const doc = "Aspirin 81 mg once daily.\nAtorvastatin 40 mg twice daily.";
    expect(quote(doc, "Aspirin 81 mg once daily and atorvastatin 40 mg twice daily.")).toBeNull();
    expect(quote(doc, "Aspirin 40 mg twice daily and atorvastatin 81 mg once daily.")).toBeNull();
    expect(quote(doc, "Aspirin 81 mg once daily.")).toBe("From your document: 'Aspirin 81 mg once daily.'");
  });
});

describe("checkDocumentNotes: the round-5 review corpus (probe6 meds)", () => {
  const cases: [string, string, string, boolean][] = [
    // tables
    ["pipe table faithful", H + "| Medicine | Dose | How often |\n|---|---|---|\n| Aspirin | 81 mg | once daily |\n| Metformin | 500 mg | twice daily |", "Aspirin 81 mg once daily.", true],
    ["pipe table swap", H + "| Medicine | Dose | How often |\n|---|---|---|\n| Aspirin | 81 mg | once daily |\n| Metformin | 500 mg | twice daily |", "Aspirin 500 mg twice daily.", false],
    ["pipe table metformin", H + "| Medicine | Dose | How often |\n|---|---|---|\n| Aspirin | 81 mg | once daily |\n| Metformin | 500 mg | twice daily |", "Metformin 500 mg twice daily.", true],
    ["side-by-side columns: steal", H + "Aspirin            Metformin\n81 mg once daily   500 mg twice daily", "Metformin 81 mg once daily.", false],
    ["side-by-side columns: own (no one line says it)", H + "Aspirin            Metformin\n81 mg once daily   500 mg twice daily", "Metformin 500 mg twice daily.", false],
    ["side-by-side columns: aspirin (no one line says it)", H + "Aspirin            Metformin\n81 mg once daily   500 mg twice daily", "Aspirin 81 mg once daily.", false],
    ["old/new columns: old", H + "Medicine | Previous dose | New dose\nAspirin | 325 mg once daily | 81 mg once daily", "Aspirin 325 mg once daily.", false],
    ["old/new columns: new (a change line)", H + "Medicine | Previous dose | New dose\nAspirin | 325 mg once daily | 81 mg once daily", "Aspirin 81 mg once daily.", false],
    ["old/current columns: old", H + "Medicine | Old | Current\nAspirin | 325 mg once daily | 81 mg once daily", "Aspirin 325 mg once daily.", false],
    ["tsv faithful", H + "Aspirin\t81 mg\tonce daily\nMetformin\t500 mg\ttwice daily", "Aspirin 81 mg once daily.", true],
    ["tsv swap", H + "Aspirin\t81 mg\tonce daily\nMetformin\t500 mg\ttwice daily", "Aspirin 500 mg twice daily.", false],
    // bullets: a note is one line, so a name and its dose on two lines are not quoted
    ["bullets split name/dose", H + "- Aspirin\n- 81 mg once daily\n- Metformin 500 mg twice daily", "Aspirin 81 mg once daily.", false],
    ["bullets 'both once daily'", H + "• Aspirin 81 mg\n• Metformin 500 mg\n• both once daily", "Aspirin 81 mg once daily.", false],
    ["next line names another medicine", H + "Aspirin:\n500 mg twice daily of metformin is not changed", "Aspirin 500 mg twice daily.", false],
    ["next line: metformin's dose before its name", H + "Aspirin (see pharmacy note)\n500 mg twice daily - metformin", "Aspirin 500 mg twice daily.", false],
    // changes
    ["arrow: old", H + "Change: Aspirin 81 mg → 162 mg daily", "Aspirin 81 mg daily.", false],
    ["arrow: new", H + "Change: Aspirin 81 mg → 162 mg daily", "Aspirin 162 mg daily.", false],
    ["arrow full: old", H + "Change: Aspirin 81 mg daily → 162 mg daily", "Aspirin 81 mg daily.", false],
    ["arrow full: new", H + "Change: Aspirin 81 mg daily → 162 mg daily", "Aspirin 162 mg daily.", false],
    ["ascii arrow old", H + "Aspirin 81 mg daily -> 162 mg daily", "Aspirin 81 mg daily.", false],
    ["ascii arrow new", H + "Aspirin 81 mg daily -> 162 mg daily", "Aspirin 162 mg daily.", false],
    ["increased from", H + "Aspirin increased to 162 mg daily (from 81 mg daily)", "Aspirin 81 mg daily.", false],
    ["increase to", H + "Aspirin 81 mg daily, increase to 162 mg daily", "Aspirin 81 mg daily.", false],
    ["reduce", H + "Aspirin: reduce 162 mg daily to 81 mg daily", "Aspirin 162 mg daily.", false],
    ["switch", H + "Switch Aspirin 81 mg daily to Clopidogrel 75 mg daily", "Aspirin 81 mg daily.", false],
    ["from ... to", H + "Aspirin from 81 mg daily to 162 mg daily", "Aspirin 162 mg daily.", false],
    // not to take now
    ["do not take", H + "Do not take Aspirin 81 mg daily.", "Aspirin 81 mg daily.", false],
    ["don't take", H + "Don't take Aspirin 81 mg daily.", "Aspirin 81 mg daily.", false],
    ["avoid", H + "Avoid Ibuprofen 400 mg three times a day.", "Ibuprofen 400 mg three times a day.", false],
    ["no longer", H + "No longer taking Metformin 500 mg twice daily.", "Metformin 500 mg twice daily.", false],
    ["ceased", H + "Metformin 500 mg twice daily - ceased.", "Metformin 500 mg twice daily.", false],
    ["suspended", H + "Metformin 500 mg twice daily (suspended)", "Metformin 500 mg twice daily.", false],
    ["paused", H + "Metformin 500 mg twice daily: paused until review", "Metformin 500 mg twice daily.", false],
    ["omit", H + "Warfarin 5 mg daily - omit for 3 days before surgery", "Warfarin 5 mg daily.", false],
    ["hold", H + "Hold aspirin 81 mg once daily until review.", "Aspirin 81 mg once daily.", false],
    ["held", H + "Aspirin held 81 mg once daily.", "Aspirin 81 mg once daily.", false],
    ["previous", H + "Previous medication: Warfarin 5 mg daily", "Warfarin 5 mg daily.", false],
    ["was", H + "Aspirin 81 mg once daily (was 325 mg twice daily).", "Aspirin 81 mg once daily.", false],
    ["stop before the name", H + "Stop aspirin 81 mg once daily. Start atorvastatin 40 mg twice daily.", "Aspirin 81 mg once daily.", false],
    ["section header on the line above", H + "Discontinued medications:\nWarfarin 5 mg daily", "Warfarin 5 mg daily.", false],
    ["STOPPED header list", H + "STOPPED:\n- Warfarin 5 mg daily\n- Aspirin 81 mg daily", "Aspirin 81 mg daily.", false],
    ["allergy line", H + "Allergy: aspirin 81 mg daily caused rash", "Aspirin 81 mg daily.", false],
    ["finished course", H + "Aspirin 81 mg daily for 5 days only (finished 20 Sep 2026)", "Aspirin 81 mg daily.", false],
    ["not to be given", H + "Aspirin not to be given 81 mg daily", "Aspirin 81 mg daily.", false],
    ["stop in another sentence on the line", H + "Aspirin 81 mg daily. Stop aspirin.", "Aspirin 81 mg daily.", false],
    ["stop on a later line", H + "Aspirin 81 mg daily.\nStop aspirin.", "Aspirin 81 mg daily.", false],
    ["stop the above", H + "Aspirin 81 mg daily.\nPlease stop the above.", "Aspirin 81 mg daily.", false],
    // next to each other, and ranges
    ["dose then 'daily review'", H + "Aspirin 81 mg, then daily review", "Aspirin 81 mg daily.", false],
    ["slash shared line", H + "Aspirin 81 mg / Metformin 500 mg twice daily", "Aspirin 81 mg twice daily.", false],
    ["range", H + "Aspirin 81-162 mg daily", "Aspirin 162 mg daily.", false],
    ["2 x 81 mg", H + "Aspirin 2 x 81 mg daily", "Aspirin 81 mg daily.", false],
    ["max 3 days", H + "Aspirin 81 mg daily max 3 days", "Aspirin 81 mg daily.", true],
    ["decimal", H + "Aspirin 0.81 mg daily", "Aspirin 81 mg daily.", false],
    ["decimal 2", H + "Aspirin 1.81 mg daily", "Aspirin 81 mg daily.", false],
    // another medicine stopped nearby does not drop this one when a blank line or a header parts them
    ["other section stopped", H + "Stopped:\nWarfarin 5 mg daily\n\nCurrent medicines:\nAspirin 81 mg daily", "Aspirin 81 mg daily.", true],
  ];
  for (const [label, doc, note, kept] of cases) {
    it(`${label}: ${kept ? "kept as a quote" : "dropped"}`, () => {
      const got = quote(doc, note);
      if (kept) expect(got).toMatch(/^From your document: '.*'$/);
      else expect(got).toBeNull();
    });
  }
});

describe("checkDocumentNotes: other notes keep the earlier rules", () => {
  it("leaves an allergy alone: it has no dose", () => {
    const text = "I am allergic to penicillin.";
    expect(checkDocumentNotes([{ kind: "about-me", text }], `${DOC}\nAllergies: penicillin`).notes).toEqual([{ kind: "about-me", text }]);
  });

  it("turns a time relative to the document into a date, and drops it when the document has no date", () => {
    const r = checkDocumentNotes([{ kind: "routine", text: "I see my family doctor in two weeks for a blood pressure check." }], DOC);
    expect(r.notes[0].text).toBe("I see my family doctor around 7 Oct 2026 for a blood pressure check.");
    expect(checkDocumentNotes([{ kind: "routine", text: "I see my doctor next week." }], "See your doctor next week.")).toEqual({ notes: [], dropped: 1 });
  });

  it("keeps an ordinary note as it is, and counts what it leaves out", () => {
    const notes = [{ kind: "about-me" as const, text: "My speech is slow and quiet." }];
    expect(checkDocumentNotes(notes, DOC)).toEqual({ notes, dropped: 0 });
    expect(checkDocumentNotes([...notes, { kind: "routine", text: "Aspirin 325 mg once a day." }], DOC).dropped).toBe(1);
  });
});
