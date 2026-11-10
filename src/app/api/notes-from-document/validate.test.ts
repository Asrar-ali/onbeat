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

describe("checkDocumentNotes: documents never suggest medicines or doses (post-cap ruling 2)", () => {
  it("drops a note with a dose, a medicine name or a medicine word", () => {
    for (const note of [
      "I take Aspirin 81 mg once a day with breakfast.",
      "Blood thinner 5 mg once daily.",
      "Warfarin 10 mg daily (allergy check done).",
      "I take aspirin.",
      "I take warfarin every day.",
      "I take 2 tablets at night.",
      "Take two pills in the morning.",
      "I use 2 puffs of my inhaler.",
      "I take 5 ml at bedtime.",
      "My medication is in the red box.",
      "I take my medicine with breakfast.",
      "I take my meds at 8.",
      "My prescription is at the pharmacy.",
      "I take a capsule at night.",
      "I take a pill after lunch.",
    ]) expect([note, quote(DOC, note)]).toEqual([note, null]);
  });

  it("drops a note with a spelled-out unit or a how-often word", () => {
    for (const note of [
      "The dose is 5 milligrams.",
      "One milligram is written on it.",
      "It was 200 micrograms.",
      "A microgram of it.",
      "Two grams of it.",
      "One gram only.",
      "I take it at night.",
      "She takes it with food.",
      "He is taking it now.",
      "Once daily with food.",
      "Twice a week at the clinic.",
      "Three times a day.",
      "Every 6 hours.",
      "Every four hours.",
      "Every morning.",
      "Every night.",
      "Every day.",
      "Once a day.",
      "Two tablets per day.",
      "Every other day.",
      "Every 4-6 hours.",
      "Every 4 to 6 hours.",
      "Every 4–6 hours.",
      "Nightly.",
    ]) expect([note, quote(DOC, note)]).toEqual([note, null]);
  });

  it("keeps weekly appointments", () => {
    expect(quote(DOC, "I have physio weekly on Tuesdays.")).not.toBeNull();
  });

  it("does not drop a word that only contains a unit word", () => {
    expect(quote(DOC, "My program is on Fridays.")).not.toBeNull();
    expect(quote(DOC, "Leila is my daughter.")).not.toBeNull();
  });

  it("keeps non-medicine notes: routine, people, places", () => {
    const notes = [
      { kind: "routine" as const, text: "I have physio on Tuesdays." },
      { kind: "person" as const, name: "Leila", text: "Leila is my daughter." },
      { kind: "place" as const, name: "Lakeshore clinic", text: "I go to the Lakeshore clinic for physio." },
      { kind: "about-me" as const, text: "My speech is slow and quiet." },
    ];
    expect(checkDocumentNotes(notes, DOC, today)).toEqual({ notes, dropped: 0, date: new Date(Date.UTC(2026, 8, 23)) });
  });

  it("keeps an allergy only as a quote of one document line, with where it is from", () => {
    const doc = `${H}Allergy: penicillin (rash)
Family doctor: Dr Rao`;
    expect(quote(doc, "I am allergic to penicillin.", "discharge.pdf")).toBe("From your letter: 'Allergy: penicillin (rash)'");
    expect(quote(doc, "Allergy: penicillin (rash)")).toBe("From your document: 'Allergy: penicillin (rash)'");
  });

  it("drops an allergy the document does not say, says no to, or hangs on a medicine line", () => {
    expect(quote(`${H}No known allergies`, "I have no known allergies.")).toBeNull();
    expect(quote(`${H}Allergies: none`, "I am allergic to nothing.")).toBeNull();
    expect(quote(`${H}No allergy to penicillin`, "I am allergic to penicillin.")).toBeNull();
    expect(quote(`${H}Never had an allergy to penicillin`, "I am allergic to penicillin.")).toBeNull();
    expect(quote(`${H}Allergy: penicillin (rash)`, "I am allergic to peanuts.")).toBeNull();
    expect(quote(`${H}Allergy: penicillin 500 mg caused rash`, "I am allergic to penicillin.")).toBeNull();
    expect(quote(`${H}Warfarin daily (allergy check done)`, "I am allergic to warfarin.")).toBeNull();
    expect(quote(`${H}Allergy: penicillin (rash)
Allergy: penicillin (hives)`, "I am allergic to penicillin.")).toBeNull();
  });
});

describe("checkDocumentNotes: the round-5 review corpus (probe6 meds) is now all dropped", () => {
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
  for (const [label, doc, note] of cases) {
    it(`${label}: dropped`, () => {
      expect(quote(doc, note)).toBeNull();
    });
  }
});

describe("checkDocumentNotes: other notes keep the earlier rules", () => {
  it("quotes an allergy line instead of the model's words, and drops one the document does not have", () => {
    const text = "I am allergic to penicillin.";
    expect(checkDocumentNotes([{ kind: "about-me", text }], `${DOC}
Allergies: penicillin`).notes).toEqual([{ kind: "about-me", text: "From your document: 'Allergies: penicillin'" }]);
    expect(checkDocumentNotes([{ kind: "about-me", text }], DOC).notes).toEqual([]);
  });

  it("turns a time relative to the document into a date, and drops it when the document has no date", () => {
    const r = checkDocumentNotes([{ kind: "routine", text: "I see my family doctor in two weeks for a blood pressure check." }], DOC, new Date(Date.UTC(2026, 8, 24)));
    expect(r.notes[0].text).toBe("I see my family doctor around 7 Oct 2026 for a blood pressure check.");
    expect(checkDocumentNotes([{ kind: "routine", text: "I see my doctor next week." }], "See your doctor next week.")).toEqual({ notes: [], dropped: 1, date: null });
  });

  it("keeps an ordinary note as it is, and counts what it leaves out", () => {
    const notes = [{ kind: "about-me" as const, text: "My speech is slow and quiet." }];
    expect(checkDocumentNotes(notes, DOC)).toEqual({ notes, dropped: 0, date: new Date(Date.UTC(2026, 8, 23)) });
    expect(checkDocumentNotes([...notes, { kind: "routine", text: "Aspirin 325 mg once a day." }], DOC).dropped).toBe(1);
  });
});

describe("checkDocumentNotes: dates, one fact, and no file names", () => {
  const sep24 = new Date(Date.UTC(2026, 8, 24));
  const check = (text: string, now = sep24) => checkDocumentNotes([{ kind: "routine", text }], DOC, now);

  it("works a weekday out from the document's date, not from today", () => {
    // 23 Sep 2026 is a Wednesday; the next Tuesday is 29 Sep.
    expect(check("I see my doctor next Tuesday.").notes[0].text).toBe("I see my doctor on 29 Sep 2026.");
  });

  it("leaves out an appointment whose date has already passed", () => {
    expect(check("I see my family doctor in two weeks.", today)).toMatchObject({ notes: [], dropped: 1 });
    expect(check("I see my doctor next Tuesday.", today).notes).toEqual([]);
    expect(check("My clinic visit is on 14 Oct 2026.", today).notes).toEqual([]);
    expect(check("My clinic visit is on 14 Dec 2026.", today).notes).toHaveLength(1);
  });

  it("gives back the document's own date, or null", () => {
    expect(check("I like tea.").date?.toISOString().slice(0, 10)).toBe("2026-09-23");
    expect(checkDocumentNotes([{ kind: "about-me", text: "I like tea." }], "No dates.").date).toBeNull();
  });

  it("splits a note of two facts and leaves out the part that has no subject of its own", () => {
    const two = checkDocumentNotes([{ kind: "routine", text: "I have physio on Tuesdays. I walk to the clinic on Fridays." }], DOC, sep24);
    expect(two.notes.map((n) => n.text)).toEqual(["I have physio on Tuesdays.", "I walk to the clinic on Fridays."]);
    const leaning = checkDocumentNotes([{ kind: "person", name: "Leila", text: "Leila is my daughter. She studies in Toronto." }], DOC, sep24);
    expect(leaning.notes).toEqual([{ kind: "person", name: "Leila", text: "Leila is my daughter." }]);
    expect(leaning.dropped).toBe(1);
  });

  it("says your letter or your form, never the file's name", () => {
    const doc = `${DOC}\nAllergy: penicillin (rash)`;
    const q = (file: string) => checkDocumentNotes([{ kind: "about-me", text: "I am allergic to penicillin." }], doc, sep24, file).notes[0]?.text;
    expect(q("intake-form.pdf")).toBe("From your form: 'Allergy: penicillin (rash)'");
    expect(q("Mehta_Raj_discharge.pdf")).toBe("From your letter: 'Allergy: penicillin (rash)'");
    expect(q("scan0001.pdf")).toBe("From your document: 'Allergy: penicillin (rash)'");
  });
});

describe("checkDocumentNotes: abbreviations, written dates and the document's own date", () => {
  const sep24 = new Date(Date.UTC(2026, 8, 24));
  const whole = (text: string) => checkDocumentNotes([{ kind: "about-me", text }], DOC, sep24).notes.map((n) => n.text);

  it("keeps a note whole when a full stop follows an abbreviation or an initial", () => {
    for (const text of ["Dr. Smith is my GP.", "Mrs. Patel visits me on Mondays.", "My neighbour J. Okafor drives me to church.", "I see Prof. Lee at the clinic.", "I like tea, e.g. green tea in the morning."]) {
      expect(whole(text)).toEqual([text]);
    }
  });

  it("keeps a note whole when a piece would be under three words", () => {
    expect(whole("I use a cane. It helps.")).toEqual(["I use a cane. It helps."]);
  });

  it("still splits a genuine two-fact note, even with an abbreviation in it", () => {
    expect(whole("Dr. Smith is my GP. I walk to the shop on Fridays.")).toEqual(["Dr. Smith is my GP.", "I walk to the shop on Fridays."]);
  });

  it("drops a past appointment written as Oct 14, 2026 or 2026-10-14", () => {
    const now = new Date(Date.UTC(2026, 10, 5));
    for (const text of ["My clinic visit is on Oct 14, 2026.", "My follow-up appointment is on 2026-10-14."]) {
      expect(checkDocumentNotes([{ kind: "routine", text }], DOC, now).notes).toEqual([]);
    }
  });

  it("takes the document's date from a Date line or the head, not a date in the body", () => {
    const iso = (d: Date | null) => d?.toISOString().slice(0, 10);
    expect(iso(documentDate("Date: 23 Sep 2026\nName: Raj\nHe was last seen on 3 Mar 2020 for a cough.", today))).toBe("2026-09-23");
    expect(iso(documentDate("Clinic letter\n23 Sep 2026\nDear Raj,\nWe saw you on 3 Mar 2027 and 1 Feb 2026.", today))).toBe("2026-09-23");
    const body = "Dear Raj,\n" + "We write about your care.\n".repeat(10) + "Last seen 3 Mar 2020.";
    expect(iso(documentDate(body, today))).toBe("2020-03-03");
    expect(iso(documentDate("Date of birth: 14 March 1958\nDate of letter: 2 Oct 2026", today))).toBe("2026-10-02");
  });
});

describe("documentDate and a birth date", () => {
  const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
  const filler = (n: number) => "Some line of the letter.\n".repeat(n);

  it("never takes a DOB, born or birth line as the document's date", () => {
    const doc = `Discharge letter\nName: Raj Mehta\nDOB: 12 May 1950\n${filler(15)}Discharged: 23 Sep 2026\n`;
    expect(iso(documentDate(doc, today))).toBe("2026-09-23");
    for (const line of ["DOB: 12 May 1950", "D.O.B. 12 May 1950", "Born 12 May 1950", "Date: Birth 12 May 1950", "Patient born on 1950-05-12"]) {
      expect(iso(documentDate(`Letter\n${line}\n${filler(3)}`, today)), line).toBeNull();
    }
  });

  it("says no date when the only date is a birth date", () => {
    expect(documentDate("DOB: 12 May 1950\nHe likes tea.", today)).toBeNull();
  });
});

describe("the word no", () => {
  it("is not an abbreviation: a sentence ending in no still splits", () => {
    const r = checkDocumentNotes([{ kind: "about-me", text: "I said no. I left the room quietly." }], DOC, new Date(Date.UTC(2026, 8, 24)));
    expect(r.notes.map((n) => n.text)).toEqual(["I said no.", "I left the room quietly."]);
  });
});

describe("checkDocumentNotes: a note states only what the document states (final review)", () => {
  it("drops a health fact the document never gives", () => {
    expect(quote(DOC, "I was diagnosed with diabetes.")).toBeNull();
    expect(quote(DOC, "I have a problem with my left knee.")).toBeNull();
  });

  it("drops a number or a day the document never gives", () => {
    expect(quote(DOC, "Physiotherapy three times a week.")).toBeNull();
    expect(quote(DOC, "Physiotherapy on Wednesday.")).toBeNull();
  });

  it("keeps a note whose facts the document gives", () => {
    expect(quote(DOC, "Physiotherapy is at the Lakeshore outpatient clinic.")).toBe("Physiotherapy is at the Lakeshore outpatient clinic.");
    expect(quote(DOC, "I see the family doctor on Tuesday.")).toBe("I see the family doctor on Tuesday.");
  });
});
