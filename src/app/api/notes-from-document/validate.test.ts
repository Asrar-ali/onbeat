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

describe("documentDate", () => {
  it("is the latest date the document gives, not a birth date", () => {
    expect(documentDate(DOC)?.toISOString().slice(0, 10)).toBe("2026-09-23");
    expect(documentDate("No dates here.")).toBeNull();
    expect(documentDate("Seen on 2026-10-01 and September 3, 2026.")?.toISOString().slice(0, 10)).toBe("2026-10-01");
  });
});

describe("checkDocumentNotes (UX-19)", () => {
  it("keeps a medicine note written in third person with its date, dose and how often", () => {
    const text = "On 23 Sep 2026 the discharge list said: aspirin 81 mg once a day with breakfast. Check with the pharmacist.";
    expect(checkDocumentNotes([{ kind: "routine", text }], DOC)).toEqual({ notes: [{ kind: "routine", text }], dropped: 0 });
  });

  it("drops a medicine note that lost its dose or how often", () => {
    const r = checkDocumentNotes(
      [
        { kind: "routine", text: "I take Aspirin 81 mg with breakfast." },
        { kind: "routine", text: "I take Atorvastatin in the evening, once a day." },
      ],
      DOC,
    );
    expect(r).toEqual({ notes: [], dropped: 2 });
  });

  it("drops a medicine note whose dose the document doesn't give", () => {
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 325 mg once a day." }], DOC).dropped).toBe(1);
  });

  it("rewrites a first-person medicine note into what the document said, with its date", () => {
    const r = checkDocumentNotes([{ kind: "routine", text: "I take Aspirin 81 mg once a day with breakfast." }], DOC);
    expect(r.notes[0].text).toBe("On 23 Sep 2026 the document said: Aspirin 81 mg once a day with breakfast. Check with the pharmacist.");
  });

  it("leaves an allergy alone: it has no dose", () => {
    const text = "I am allergic to penicillin.";
    expect(checkDocumentNotes([{ kind: "about-me", text }], `${DOC}\nAllergies: penicillin`).notes).toEqual([{ kind: "about-me", text }]);
  });

  it("turns a time relative to the document into a date, and drops it when the document has no date", () => {
    const r = checkDocumentNotes([{ kind: "routine", text: "I see my family doctor in two weeks for a blood pressure check." }], DOC);
    expect(r.notes[0].text).toBe("I see my family doctor around 7 Oct 2026 for a blood pressure check.");
    expect(checkDocumentNotes([{ kind: "routine", text: "I see my doctor next week." }], "See your doctor next week.")).toEqual({ notes: [], dropped: 1 });
  });

  it("keeps an ordinary note as it is", () => {
    const notes = [{ kind: "about-me" as const, text: "My speech is slow and quiet." }];
    expect(checkDocumentNotes(notes, DOC)).toEqual({ notes, dropped: 0 });
  });
});
