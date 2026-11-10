# Walkthrough 06-ana-supporter: Ana sets up Raj's profile from a discharge summary, exports, imports

Date: 2026-11-04. Phone 390x844, plus small-phone 320x640 on the main screen. Fixture: `fixtures/raj-discharge-summary.txt`.
Script: `docs/ux/walkthroughs/06-ana-supporter.mjs`. Shots: `docs/ux/walkthroughs/shots/06-ana-supporter/`.

## Summary
- Ana could do the whole job: start from the document, check the suggestions, save, export, and import in a fresh browser context. The import restored the profile intact (11 notes, name, voice; only internal note IDs were regenerated).
- Accuracy: every suggested note is supported by the discharge summary. No invented numbers, names, or body parts. Two runs gave different wording (the model rewrites each time). Run 2 dropped "once a day" from all three medications.
- Trust fails the story's own rule: all suggestions are pre-ticked and one "Save" keeps them. Nothing waits for Raj to choose Keep.
- Verdict: **Not usable** until the keep default is fixed (one Blocker). Ana's part is otherwise usable with friction.

## Steps
Taps are presses by the script (typing excluded). Seconds are script time, except the document read, which is the only real wait.

| Step | Taps | Seconds | Screenshot |
|---|---|---|---|
| A. Name profile "Raj", Next | 1 | <1 | `shots/06-ana-supporter/01-setup-about-step.png` |
| B. Tap "Start from a document" | 1 | <1 | `shots/06-ana-supporter/02-document-chooser.png` |
| C. Choose discharge summary (file picker) | 2 | 5 (document read) | `shots/06-ana-supporter/03-suggested-notes-review.png` |
| D. Save 10 notes (all pre-ticked) | 1 | <1 | `shots/06-ana-supporter/04-after-saving-suggested-notes.png` |
| E. Next, Skip abilities, Next voice, Finish, energy Skip | 5 | <1 | `shots/06-ana-supporter/05-conversation-after-setup.png` |
| F. Profile name, Export this profile (download) | 2 | <1 | `shots/06-ana-supporter/06-profile-menu-open.png` |
| G. Fresh context: Import file on first screen | 1 + picker | <1 | `shots/06-ana-supporter-import/01-after-import.png` |
| H. Re-export and compare | 2 | <1 | (no screen) |
| Small phone: setup and main screen | - | - | `shots/06-ana-supporter-small-phone/01-conversation-small-phone.png` |

Total for Ana: about 14 presses, excluding typing.

## Suggested notes checked against the document (run 2, the export file)
Every note is in the first person and was checked against the summary.

| Note | Verdict |
|---|---|
| I had an ischemic stroke affecting my left side. | Supported |
| I have weakness in my left arm and leg. | Supported |
| My speech is slow and quiet. | Supported |
| I understand everything said to me. | Supported |
| I have physiotherapy twice a week at Lakeshore outpatient clinic. | Supported; drops "Tuesday and Friday" |
| I take Aspirin 81 mg with breakfast. | Supported but incomplete: "once a day" missing (run 1 had it) |
| I take Atorvastatin 40 mg in the evening. | Supported but incomplete: "once a day" missing |
| I take Ramipril 5 mg in the morning. | Supported but incomplete: "once a day" missing |
| I see my family doctor in two weeks for a blood pressure check. | Supported; "in two weeks" is relative to discharge (23 Sep 2026) and goes stale |
| I should call the clinic or go to the emergency department if I have new weakness, trouble speaking, or a bad headache. | Supported; a safety instruction written as Raj's own words |
| I'm Raj. (pinned, in the export) | Not from the document. Made from the name field. Harmless |

Not suggested, so omitted: walking with a cane, left-hand rehab work. Not in the notes, correctly: date of birth, admission dates, the signing doctor's name (Dr. A. Singh), and the surname "Mehta".

## Findings

### [Blocker] Every suggested note is kept by one "Save" tap
- Screen: setup, "Or start from a document", review list. `shots/06-ana-supporter/03-suggested-notes-review.png`, then `04-after-saving-suggested-notes.png`.
- What happened: all 10 checkboxes were ticked by default. "Save 10 notes" kept all of them. Raj was never asked to choose Keep. The story's rule is "nothing is kept until Raj chooses Keep".
- What Raj would think: "I didn't pick these. Ana saved them, and they're now what I'm told I said." He could also say medicine lines he never agreed to.
- Fix: start with every box unticked. Relabel the button "Keep 0 notes" until someone ticks one. Have Raj tick them himself, or show the review so Ana reads each one aloud and Raj answers. Do not keep anything without an explicit tick.

### [Major] Medicine notes give doses as Raj's current facts, and lose the frequency
- Screen: review list and the saved notes. `03-suggested-notes-review.png`; saved as kind "routine" in the export.
- What happened: "I take Aspirin 81 mg with breakfast." Run 1 said "once a day"; run 2 dropped it. The source says "as listed in his notes" at discharge.
- What Raj would think: a dose stated as his own and current, with no date or source. Replies could repeat it to a pharmacist or physio.
- Fix: write dosing notes with the source and date, for example "On 23 Sep 2026 discharge, the list said: aspirin 81 mg once a day with breakfast. Check with the pharmacist." Always keep "once a day" and the dose. Keep medicine notes out of automatic first-person wording.

### [Major] Notes are in Raj's voice, written by the app, with no label that says so
- Screen: review list. `03-suggested-notes-review.png`.
- What happened: the review says "Check these notes" and "Untick any you don't want", but never says that OnBeat wrote the wording from the document, or which document or date. Ana ends up approving the wording of what Raj will say.
- What Raj would think: "Ana wrote this for me." The story says Ana must not become the author.
- Fix: show a line under each note, "From the discharge summary, 23 Sep 2026. OnBeat wrote this." Offer a plain "Edit before keeping" for each note.

### [Minor] Relative times go stale
- Screen: review list. Note "I see my family doctor in two weeks ...".
- Fix: turn the time into a date when the document has one ("about 7 Oct 2026"), or keep the sentence without a time.

### [Minor] Gaps in the suggestions
- Screen: review list. Walking with a cane and left-hand rehab are in the summary but not suggested.
- Fix: list the functional items too, or say "5 more items in the document were not suggested" with a way to see them.

### [Minor] Small phone (320 wide): the "Speak" label disappears
- Screen: `shots/06-ana-supporter-small-phone/01-conversation-small-phone.png`. Only the speaker icon shows, and "Type or pick" is cut off.
- Fix: keep the "Speak" label, or move the label below the field at 320 wide.

### [Minor] Energy question shows straight after importing on a new device
- Screen: `shots/06-ana-supporter-import/01-after-import.png`. "How is your energy today?" and "Imported Raj." appear at once.
- Fix: say "Imported Raj's profile" in plain words, and show the energy question only after the first tap on the main screen.

## What worked well
- The document warning appears before the file picker: "its text is sent to the AI service OnBeat uses. OnBeat doesn't keep a copy."
- The review is readable at 390 width, with large checkboxes and one note per row.
- Suggestions matched the document. No invented doses, numbers, names or body parts.
- Export and import worked first time. The name, all 11 notes (ignoring IDs), voice and empty phrases came back the same. Re-exporting gave the same content.
- The setup flow is short: about 10 presses from name to the main screen.

## Limits
- The export menu screenshot shows the menu open, not the file download itself. The download was verified in code (`onbeat-raj-2026-11-04.json`).
- Ana's reading aloud and Raj's approval are not simulated. The script keeps all suggestions, which is the default and the source of the Blocker.
