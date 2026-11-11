# Walkthrough 08 round 2: Jordan, research assistant (story 08-jordan-research-r2)

Build: local server http://localhost:3200, study config NOT set (no NEXT_PUBLIC_STUDY_CONTACT / NEXT_PUBLIC_STUDY_REB).
Script: `docs/ux/walkthroughs/08-jordan-research-r2.mjs`. Shots: `docs/ux/walkthroughs/shots/08-jordan-research-r2/`.
Phone 390x844, and 320x640 for the record view.

## Summary
The study join is hidden everywhere I looked (profile menu, Settings), so the consent screens cannot be reached on this
server and nothing shows placeholder text. The authorship record works: 5 spoken lines (2 picked, 2 typed, 1 Words
sentence) are all listed, none of the words appear on screen or in the export (keep my words off), and export saves a
file on first try. But the record rows are five identical "You spoke" blocks with only a time and a method, so Jordan
or Raj cannot tell which line is which. Also, a "Did you mean?" card interrupted four ordinary taps (They said, Add,
Speak, Menu), which costs a person with a shaky hand an extra choice each time.
Verdict: **Usable with friction**. The record part is usable; the study join cannot be checked here.

## Steps
Presses are counted from the script's actions. Seconds are from steps.json (script time, not a human); reply times
include the local model.

| Step | Presses (approx.) | Seconds | Screenshot |
|---|---|---|---|
| Set up Raj profile | about 11 | 1.8 | 01-conversation-after-setup.png |
| Study check, conversation screen | 0 | 0.0 | (text scan, no hits) |
| Profile menu: no Research row | 1 (keyboard), scan | 0.7 | 02-profile-menu-open.png |
| Settings: no Join/Save/Leave buttons, scrolled to bottom | 2 + scroll | 1.7 | 03-settings-all-the-way-down.png, 04-settings-bottom.png |
| Picked reply 1 ("How are you feeling today?") | 3 (+ card dismissed by script) | 3.1 | 05-replies-for-feeling-line.png |
| Picked reply 2 ("Does the arm feel stiff or sore?") | 3 | 5.3 | 06-replies-for-arm-line.png, 07-after-two-picked.png |
| Typed line 1 "I feel tired today." | 2 | 0.9 | 08-after-two-typed.png |
| Typed line 2 "Stiff, not sore." | 2 | 0.9 | 08-after-two-typed.png |
| Words: pick "arm", "stiff", Speak my words | 5 | 2.1 | 10-words-picker-open.png, 11-after-words-sentence.png |
| Open Your record (profile menu) | 2 | 0.6 | 12-your-record.png |
| Record at 320 px | 0 | 1.1 | 13-your-record-small-phone.png |
| Export my record | 1 | 0.5 | record-export.json (1105 bytes) |
| Keep my words on, read record, then off | 2 | 1.2 | 14-your-record-keep-words-on.png, 15-your-record-keep-words-off-again.png |

Note on taps: the "Did you mean?" card appeared on 4 taps (They said, Add, Speak x2). The script answered each
by choosing the option it meant; each costs the person one extra press.

## Checks: study join hidden
- Profile menu: no "Research study" or "Join a study" row (0 found). Shot 02.
- Settings: no "Join a study", "Save study file" or "Leave the study" buttons (0 found). Shots 03, 04.
- Conversation screen and Settings text: no "[", "to be added", "Researcher name", "REB number", "Ethics approval"
  text (0 hits). The only text hit for "Research study" is a row in Settings, "What leaves this device" (see Minor 1).
- Consent screens cannot be reached, so the consent wording (UX-14, UX-15) is not checked here.

## Checks: the record
- Lines in the record: 5 of 5 (picked 2, typed 2, Words 1). Each has a time and a method
  ("You picked it. OnBeat drafted the words.", "You typed it. You wrote the words.", "You built it from key words.").
- Words in the record with keep my words off: none (checked on screen and in the export; 0 of 5 lines found).
- Export: file `onbeat-record-2026-11-10.json`, 1105 bytes. Fields: v, profileId, exportedAt, entries
  (at, kind, how, aiDrafted, textHash). No text field. Each entry has a 64-character hash, not a code, and the screen
  shows no code.
- Keep my words on: the 5 old lines still show no words (they were stored without words). I did not speak a new line
  after turning it on, so whether new lines keep words is not checked.

## Round 1 findings — fixed?
From round 1 (`08-jordan-research.md`) and `findings.md`:

| Round 1 item | Status | Evidence |
|---|---|---|
| Blocker: consent shows "[Researcher name and email]" and "REB number: [to be added]" (UX-03) | **Fixed on this server**: the study join is hidden, no placeholder text anywhere I looked. The config-set path is not checked. | 02, 03, 04 |
| Major: consent is one 45-line scroll (UX-15) | Can't check: consent unreachable here | - |
| Major: "Everything stays on this device" contradicts "What leaves this device" (UX-14) | Partly: the study file text now says "stays on this device until you save it and share it" and "Your conversation still goes to the AI service". Consent itself not checked. | 03, 04 |
| Major: consent promises a list of lines, but the file had none (UX-16) | **Fixed**: the record lists all 5 lines; export has 5 entries. | 12, 15; record-export.json |
| Minor: study hard to find (UX-30) | Can't check (hidden) | - |
| Minor: chips cut to a letter ("N...", "Som...") (UX-21) | **Fixed**: "No place set" and "Someone new" now wrap onto two lines. | 12 |
| Minor: consent words (lines, timing stats) (UX-30) | Can't check (consent unreachable) | - |
| Minor: no question before I agree (UX-15) | Can't check | - |

## Findings

### [Major] "Did you mean?" card fires on ordinary taps
- Screen: Speak (typed line), Add (They said form), They said (tray), Menu (profile). Shots 06-replies-for-arm-line.png
  (card "Did you mean Add or Going back to what you said."), 12-failure.png (card "Did you mean Menu or Maria: my physio").
- What happened: four times in one run a plain centre tap was treated as possibly the neighbouring control, and a card
  asked which one was meant. Each card has the intended button and a "Neither" that drops the tap.
- What Raj would think: "Why is it asking me? I pressed Add." With aphasia or fatigue, a second question is one more
  thing to read; "Neither" then silently drops a sentence he meant to say.
- Fix: the rule is in `src/harness/input/use-scanning.tsx:337-365`. Only ask when the tap lands outside the tapped
  control's own box and is nearer another control; a tap inside a box always counts for that box. Never offer "Neither"
  for a tap inside a box; if a choice is shown, say what will happen to the sentence.
- Acceptance: e2e tap at the centre of each of They said, Add, Speak, Menu on 390 px: no card. Tap 4 px outside a
  box: card with the nearer control.

### [Major] Record rows cannot be told apart with words off
- Screen: Your record. Shots 12-your-record.png, 13-your-record-small-phone.png.
- What happened: five rows, each "You spoke" plus the same kind of line; the time is to the minute and all five say
  "11:15 PM". Nothing shows which line is which, or what was picked or typed.
- What a person with aphasia would think: "Did I say five things? Which one said 'stiff'?" The record says it is "a list
  of what you said", but cannot be checked against what was said.
- Fix: number the rows ("Line 3 of 5"), show the method only in plain words ("You picked a reply", "You typed it",
  "You built it from words") and show the time as "2 minutes ago" (or the clock time under it). Keep the words off by
  default; the row content is the number and method only. The export keeps its hash.
- Acceptance: the record view at 320 px shows a line number, a method and a relative time for each row, and never a
  word unless keep my words is on.

### [Minor] Hint promises a "code" the screen never shows
- Screen: Your record, under "Keep my words in the record". Text: "Off: the record keeps a code for each line, not the words."
- What happened: no code appears on any row; the export has a 64-character hash per entry.
- Fix: say "Off: the record shows when and how each line was made, not the words." Or show a short code per row (see the
  numbering fix above) and say so.

### [Minor] Turning on "Keep my words" does not say it applies only to new lines
- Screen: Your record, checkbox. Shot 14-your-record-keep-words-on.png.
- What happened: after switching it on, the five lines spoken earlier still show no words (they were stored without
  them). Nothing on the screen says this.
- Fix: label "Keep my words from now on" with hint "Lines you say after this are kept with their words. Earlier lines stay without words."

### [Minor] Research study paragraph in "What leaves this device" when no study can be joined
- Screen: Settings, "What leaves this device" list (the "Research study" row). Shot 04-settings-bottom.png.
- What happened: the row explains the study file ("Only if you join one...") on a build where the join is hidden, so the
  study's existence is described to someone who cannot use it.
- Fix: leave the row out when `getStudyConfig()` is null and the profile is not in a study (`src/components/privacy-copy.ts:103-104`
  and `what-leaves-device.tsx`).

### [Minor] "Words" is also a word chip inside the Words picker
- Screen: Words picker, in the "Your words" group. Shot 10-words-picker-open.png (chip "Words" sits between "Raj" and "Maria").
- What happened: the picker's own name is one of its chips, so the same word means the toggle and a word to say.
- Fix: drop "Words" from the chip vocabulary (`src/harness/keywords/vocabulary`).

## What worked well
- The record lists every spoken line: 5 of 5, with the method ("picked", "typed", "built from key words") and whether
  OnBeat drafted the words, so a picked model reply is marked as drafted by OnBeat.
- No word leaks: keep my words off, the record and the export hold none of the five lines.
- Export works first time and says where it went ("It stays on this device unless you save it").
- The study join is absent from the profile menu and Settings, with no bracketed placeholder text anywhere on screen.
- Text is large and short at 390 and 320; the record is readable without zooming.
