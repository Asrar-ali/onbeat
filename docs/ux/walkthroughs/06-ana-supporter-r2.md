# Walkthrough 06-ana-supporter-r2: Ana sets up Raj's profile from a discharge summary, exports, imports (round 2)

Date: 2026-11-09 (app date in source lines: 9 Nov 2026). Phone 390x844, dark review and dark main screen, small-phone 320x640 main screen.
Fixture: `fixtures/raj-discharge-summary.txt` (discharge 23 Sep 2026).
Script: `docs/ux/walkthroughs/06-ana-supporter-r2.mjs` (plus `06-ana-supporter-r2-dark-main.mjs` for the dark main screen).
Shots: `docs/ux/walkthroughs/shots/06-ana-supporter-r2/`, `shots/06-ana-supporter-r2-dark/`, `shots/06-ana-supporter-r2-dark-main/`, `shots/06-ana-supporter-r2-import/`, `shots/06-ana-supporter-r2-small-phone/`.

## Summary
- Ana can do the whole job. Nothing is kept until a tick: all five suggestions start unticked, "Keep 0 notes" is disabled, and only the two ticked notes were kept. Export and import in a fresh context came back intact (name, 3 notes ignoring IDs, phrases, no energy question on import).
- No medicine or dose notes were suggested in either run. The source lines are the one new trust problem: they show today's date as the document's date, and one suggested appointment, "around 7 Oct 2026", is already in the past on that date.
- The Edit button keeps a note as soon as it is saved (code, `document-import.tsx`), so Ana can write a line that Raj never ticked.
- Verdict: **Usable with friction**. No Blocker. One Major to fix before launch: the dates.

## Steps
Taps are presses by the script (file picks and typing excluded). Seconds are script time; the document read is the only real wait.

| Step | Taps | Seconds | Screenshot |
|---|---|---|---|
| A. Name profile "Raj", Next | 1 | <1 | `shots/06-ana-supporter-r2/01-setup-about-step.png` |
| B. Tap "Start from a document" | 1 | <1 | `shots/06-ana-supporter-r2/02-document-chooser.png` |
| C. Choose discharge summary (file pick), suggestions shown | 1 pick | 5 (document read) | `shots/06-ana-supporter-r2/03-suggested-notes-review-nothing-ticked.png` |
| D. Tick 2 notes, "Keep 2 notes" | 3 | <1 | `shots/06-ana-supporter-r2/04-two-notes-ticked.png`, `05-after-keeping.png` |
| E. Next, Skip abilities, Next voice, Finish (no energy question) | 4 | 1 | `shots/06-ana-supporter-r2/06-conversation-after-setup.png` |
| F. Profile name, "Export this profile" | 2 | <1 | `shots/06-ana-supporter-r2/07-profile-menu-open.png` |
| G. Fresh context: import file on first screen | 1 pick | <1 | `shots/06-ana-supporter-r2-import/01-after-import.png` |
| H. Re-export and compare | 2 | <1 | (log only) |

Total for Ana: 11 presses plus 2 file picks, excluding typing. About 10 s of script time, including the 5 s document read.

## Round 1 findings — fixed?

| Round-1 finding | Status | Evidence |
|---|---|---|
| [Blocker] Every suggested note kept by one "Save" tap | **Fixed** | All 5 boxes unticked by default; "Keep 0 notes" disabled. `shots/06-ana-supporter-r2/03-suggested-notes-review-nothing-ticked.png` |
| [Major] Medicine notes give doses as Raj's current facts | **Fixed** (by design) | No aspirin, atorvastatin or ramipril line in either run (main and dark). The "3 more items were not suggested" line does not say they are medicines (see new Minor). `03-...nothing-ticked.png`, `shots/06-ana-supporter-r2-dark/01-dark-review.png` |
| [Major] Notes in Raj's voice with no label that OnBeat wrote them | **Partly** | Each note now says "OnBeat wrote this." (`03-...nothing-ticked.png`). But the source line gives the wrong date and a filename (new Major below), and Edit keeps the note (new Major below) |
| [Minor] Relative times go stale ("in two weeks") | **Not fixed, now worse** | "in two weeks" became "around 7 Oct 2026", a date already past on the source line's date (new Major below) |
| [Minor] Gaps in the suggestions (cane walking, left-hand rehab) | **Partly** | Now says "3 more items in the document were not suggested." It does not say which, or why |
| [Minor] Small phone (320): "Speak" label disappears | **Fixed** | "Speak" label visible at 320 px (`shots/06-ana-supporter-r2-small-phone/01-conversation-small-phone.png`) |
| [Minor] Energy question shows straight after import | **Fixed** | After import the screen shows "Imported Raj's profile." and no energy question (`shots/06-ana-supporter-r2-import/01-after-import.png`) |

## Suggested notes checked against the document

Two runs this round. Each note is first person and written by OnBeat. Wording changes run to run (the model writes it each time).

Main run (light, `03-...nothing-ticked.png`):

| Suggested line | Source line | Verdict |
|---|---|---|
| I am Raj. I had a stroke and have weakness in my left arm and leg. | 9 Nov 2026 | Supported. Two facts in one note; "I am Raj" is the name field, not the document |
| I understand everything that is said to me. | 9 Nov 2026 | Supported |
| I have physiotherapy on Tuesdays and Fridays at the Lakeshore outpatient clinic. | 9 Nov 2026 | Supported |
| I see my family doctor around 7 Oct 2026 to check my blood pressure. | 9 Nov 2026 | "Two weeks" from 23 Sep is 7 Oct, which is before the source line's date. Wrong for the reader |
| Call the clinic or go to the emergency department if I have new weakness, trouble speaking, or a bad headache. | 9 Nov 2026 | Supported; a safety instruction in Raj's voice |

Dark run (`shots/06-ana-supporter-r2-dark/01-dark-review.png`): seven suggestions, all supported by the document, with the same date problem ("I have a family doctor visit around 7 Oct 2026."). One item was not suggested. No medicine lines. "I had an ischemic stroke affecting my left side" and "My speech is slow and quiet" are correct.

Not in the suggestions, correctly: date of birth, admission dates, the signing doctor, the surname "Mehta", any medicine or dose. Walking with a cane and left-hand rehab are left out, which is the "not suggested" count.

## New findings

### [Major] Source line gives today's date, not the document's date
- Screen: review list, every note. `shots/06-ana-supporter-r2/03-suggested-notes-review-nothing-ticked.png`.
- What happened: each note says "From raj-discharge-summary.txt, 9 Nov 2026." The document is dated discharge 23 Sep 2026. The date is the day the file was read.
- What Raj or Ana would think: "This came from a note on 9 Nov." The provenance is wrong, and it is the one thing the round-1 fix was meant to make clear.
- Fix: take the date from the document (the discharge or letter date); if none is found, say "From raj-discharge-summary.txt (no date in the document)" and never print today's date. Show the file's name in plain words, for example "From your discharge summary".

### [Major] A suggested appointment is already in the past
- Screen: review list. "I see my family doctor around 7 Oct 2026 to check my blood pressure." (main), "I have a family doctor visit around 7 Oct 2026." (dark).
- What happened: "in two weeks" was turned into 7 Oct 2026 using the discharge date. The source line says 9 Nov 2026, so the appointment is shown as past. The sentence also says "I see" and "I have", as if it is current.
- What Raj would think: "I've missed my doctor?" Raj could tell a physio or pharmacist a visit is upcoming when it has passed.
- Fix: when the document gives a relative time, keep the sentence as the document says it ("Family doctor visit in two weeks to check blood pressure", with "From the discharge summary, 23 Sep 2026" in the source line). Do not convert it to a date unless the date is in the document. Never suggest a date before the day it is read.

### [Major] Edit keeps the note without a tick
- Screen: review list, "Edit" under each note. Confirmed in code only, not walked: `src/components/document-import.tsx` sets `kept: true, edited: true` on "Done changing", so the edited wording is kept at once.
- What happened: Ana can rewrite a line and it is kept without Raj ticking it. The story says Ana must never be the author of what Raj says, and an edited note is now Ana's wording kept by default.
- What Raj would think: "Ana changed it and it's in my profile, and I didn't say that."
- Fix: "Done changing" should put the edited note back as an unticked suggestion, with a label "Changed by Ana. Tick to keep." Raj ticks it. Keep the Edit button, which is useful.

### [Minor] "3 more items were not suggested" does not say why
- Screen: review list, under the notes. `03-...nothing-ticked.png`.
- Fix: "3 more items were not suggested. Medicines and doses are not suggested from a document: add them yourself." Raj and Ana then know the medicine lines are missing on purpose.

### [Minor] Two facts in one note
- Screen: review list, first row. "I am Raj. I had a stroke and have weakness in my left arm and leg."
- Fix: split into "I had a stroke." and "I have weakness in my left arm and leg." so Raj can keep one and not the other. "I am Raj." is not from the document; drop it from suggestions (it is already the name field).

### [Minor] Small phone (320): Emergency loses its label (main screen, not story-specific)
- Screen: `shots/06-ana-supporter-r2-small-phone/01-conversation-small-phone.png`. The Emergency button shows only the bell icon, with no word. "No place set" and "Someone new" are cut to "No pl..." and "Som eo...".
- Fix: keep the word "Emergency" at 320 px, and wrap the context chips to two lines instead of cutting them.

### [Minor] "Type or pick" placeholder is cut off at 390 px
- Screen: main screen, light and dark (`shots/06-ana-supporter-r2/06-conversation-after-setup.png`, `shots/06-ana-supporter-r2-dark-main/01-dark-main-screen.png`). The placeholder reads "Type or pick" and is clipped.
- Fix: shorten it to "Type", or move the text below the field.

### [Minor] Document filename shown to Raj
- Screen: source line. "raj-discharge-summary.txt" is a technical filename. A real letter would be "scan_0023.pdf".
- Fix: show the document's type and date ("Discharge summary, 23 Sep 2026") and keep the filename out of the note.

## Export and import
- Export: "Export this profile" downloaded `onbeat-raj-2026-11-10.json` (the app's date in UTC).
- Import into a fresh browser context: name Raj, 3 notes (2 kept suggestions and the pinned "I'm Raj."), 0 phrases. Compared with the re-export, the notes match ignoring IDs (`same notes ignoring ids: true`). The energy question did not appear.

## What worked well
- Nothing is kept until a tick. Before any tick the button reads "Keep 0 notes" and is disabled. Ticking two and pressing "Keep 2 notes" kept exactly those two.
- Each note has its own line "OnBeat wrote this." and an Edit button. The review is readable at 390 px and in dark mode, with large checkboxes.
- The "Nothing is kept until you tick it." line is in bold, right under the heading.
- No invented numbers, names or body parts. No medicines or doses. Every suggestion is supported by the summary (except the date, see above).
- The document warning appears before the file picker, and the post-keep line says "2 notes from your document will be added." with "Remove them".
- Export and import worked first time. The app says "Imported Raj's profile." in plain words.
- About 11 presses from name to the main screen, the same as round 1.

## Limits
- Ana reading the notes aloud and Raj's choice were not simulated. The script ticks the first two suggestions.
- The Edit flow was not walked; the Edit finding comes from code.
- The export file download was checked in the script (the file was saved and re-imported), not by looking at the download dialog.

## Verdict
**Usable with friction.** No Blocker. Three Majors: the source date, the stale appointment date, and Edit keeping a note without a tick. Fix the dates before launch.

Counts: Blocker 0, Major 3, Minor 6 (new this round).
