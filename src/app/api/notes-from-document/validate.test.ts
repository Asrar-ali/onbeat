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
  it("is never a date after today", () => {
    const today = new Date(Date.UTC(2026, 10, 5));
    expect(documentDate("Seen 23 September 2026. Next visit 14 January 2027.", today)?.toISOString().slice(0, 10)).toBe("2026-09-23");
  });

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

  it("drops a medicine note whose how-often the document doesn't give for that medicine (review I6)", () => {
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg twice a day." }], DOC).dropped).toBe(1);
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg every 4 hours." }], DOC).dropped).toBe(1);
    // "twice a week" is in the document, but for physiotherapy, not for aspirin.
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg twice a week." }], `${DOC}\n- Physiotherapy twice a week.`).dropped).toBe(1);
    // A dose the document gives for another medicine is not this one's.
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 40 mg once a day." }], DOC).dropped).toBe(1);
  });

  it("dates a medicine note that is not in the first person too", () => {
    const r = checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg once a day with breakfast." }], DOC);
    expect(r.notes[0].text).toBe("On 23 Sep 2026 the document said: Aspirin 81 mg once a day with breakfast. Check with the pharmacist.");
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

describe("checkDocumentNotes: dose and how often exactly as given for that medicine (review round 2, I6)", () => {
  const line = "Medications: Aspirin 81 mg once daily, Atorvastatin 40 mg twice daily.";

  it("keeps a note whose dose and how often are that medicine's own", () => {
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg once daily." }], line).dropped).toBe(0);
    expect(checkDocumentNotes([{ kind: "routine", text: "Atorvastatin 40 mg twice daily." }], line).dropped).toBe(0);
  });

  it("drops a how-often that only part-matches: daily is not twice daily", () => {
    expect(checkDocumentNotes([{ kind: "routine", text: "Atorvastatin 40 mg daily." }], line).dropped).toBe(1);
  });

  it("drops a dose or how-often that belongs to another medicine on the same line", () => {
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg twice daily." }], line).dropped).toBe(1);
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 40 mg once daily." }], line).dropped).toBe(1);
  });

  it("drops a note that names more than one medicine, even with each dose right (round 3)", () => {
    const doc = "Aspirin 81 mg once daily.\nAtorvastatin 40 mg twice daily.";
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg once daily and atorvastatin 40 mg twice daily." }], doc).dropped).toBe(1);
    // Swapped between the two: still dropped.
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 40 mg twice daily and atorvastatin 81 mg once daily." }], doc).dropped).toBe(1);
    expect(checkDocumentNotes([{ kind: "routine", text: "Aspirin 81 mg once daily." }], doc).dropped).toBe(0);
  });
});
