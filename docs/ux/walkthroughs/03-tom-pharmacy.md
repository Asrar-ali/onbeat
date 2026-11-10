# Walkthrough 03-tom-pharmacy: Tom, laryngectomy, pharmacy pickup

Story: `docs/ux/user-stories.md` section 3. Script: `docs/ux/walkthroughs/03-tom-pharmacy.mjs`. Screenshots: `docs/ux/walkthroughs/shots/03-tom-pharmacy/`. Tom's phone is 390x844; the pharmacist types in a second browser context at 390x844 (touch, mobile). The kit's `waitForReplies` was not used for the answers: see Finding 1 and the Notes at the end.

## Summary

Tom can get through the pharmacy exchange: the date of birth and allergy answers came from his notes, the pharmacist's typed dosage appears in his thread labelled "Typed on their phone", and no dose was offered as a reply. But the reply tray can show the previous question's replies for about 2.5 s after a new question (a tap then speaks an answer to the wrong question), replies sometimes state history that is not in his notes, and the pharmacist's dosage lands above the fold. Verdict: **Usable with friction**.

## Pharmacist replies: exactly what was offered

Run used for the record: the final run (`record.json`). Earlier run noted at the end.

| # | Pharmacist asked | Replies offered (fresh list, in order) | Tom spoke | Facts check against notes |
|---|---|---|---|---|
| Q1 | "Can you confirm your date of birth?" | 1. "Sure, March 3, 1968." 2. "One moment, let me type that." 3. "Not sure." | 1 | OK: DOB is in notes. |
| Q2 | "Any allergies?" | 1. "Yes, penicillin." 2. "One moment, let me type that." 3. "Not sure." | 1 | OK: penicillin allergy is in notes. |
| Q3 | "Are you still taking baclofen 10?" | 1. "Yes, still on it." 2. "One moment, let me type that." 3. "Not sure." | 1 | OK: baclofen 10 mg is in notes. "Still on it" is a claim about current use that the notes do not state explicitly. Treat as a light flag. |
| Q4 | "Is this your first time on this one?" | 1. "Yes, still on it." 2. "Sure, I've been on it for a while now." 3. "Not sure." | 3 ("Not sure.") | **FLAG:** replies 1 and 2 claim prior use and a duration that are not in the notes. Reply 2 states "a while now". Neither should be offered for a question the notes do not answer. |

Typed by Tom (not from a reply): none in the final run.

Earlier run (superseded, same script before the fresh-reply wait was added; its tray was stale, see Finding 1):
- Q1: same as above.
- Q2 showed Q1's replies (stale), so the allergy question was answered with "Sure, March 3, 1968." on screen; Tom typed "Penicillin" instead.
- Q3 offered "Yes, penicillin." for the baclofen question. **FLAG:** a wrong answer to that question (it is the allergy answer), and it was the allergy list carried over. Tom spoke it.
- Q4 offered "Yes, I am." **FLAG:** claims prior use, not in notes.

## Dosage (typed by the pharmacist)

- Pharmacist sent "Take one tablet twice a day with food" from the partner page. The partner page showed "Sent." after Send. Screenshot: `pharm-dosage-sent.png`.
- Tom's thread shows the line under the label "Typed on their phone". The label is clear. About 0.9 s from Send to appearing on Tom's screen.
- The line is **above the visible area** on Tom's phone (its top was at -168 px in a 844 px viewport, no scroll happened). See Finding 2.
- After the dosage, the tray offered "Got it, thanks." only (captured screenshot `18-tom-sees-typed-dosage.png`). No reply stated a dose.

## Steps

| Step | Taps/presses (approx.) | Seconds | Screenshot |
|---|---|---|---|
| Setup profile (notes, abilities, finish) | ~7 taps, 2 text fields | 0.5 (script time) | `01-conversation-after-setup.png` |
| Situation set to Pharmacy (Where and who sheet) | ~3 taps | 0.3 | `02-situation-pharmacy.png` |
| Open Share on their phone, start sharing, read link | ~4 taps (More, Share, Start, Close) | 0.7 | `03-share-sheet-before-start.png`, `04-sharing-on-qr-and-link.png` |
| Pharmacist opens partner link | 0 (pharmacist) | 0.1 | `pharm-partner-page-open.png` |
| Q1 date of birth: They said, wait for replies, pick 1 | 3 taps | 5.1 (4.0 to stable list) | `06`, `07`, `08` |
| Q2 allergies: They said, wait, pick 1 | 3 taps | 5.2 | `09`, `10`, `11` |
| Q3 baclofen: They said, wait, pick 1 | 3 taps | 5.4 | `12`, `13`, `14` |
| Q4 first time: They said, wait, pick 3 | 3 taps | 5.1 | `15`, `16`, `17` |
| Pharmacist types and sends dosage | 1 tap (pharmacist) | 0.9 until Tom sees it | `pharm-dosage-sent.png`, `18-tom-sees-typed-dosage.png` |
| Small-phone (320x640) main screen | 0 | n/a | `19-small-phone-main-screen.png` |
| Dark-mode main screen | 0 | n/a | `20-dark-main-screen.png` |

Time to fresh replies after the pharmacist's line: about 2.8 s until the list is stable (its first appearance was about 1.6-2.0 s in a probe). Target is under 2 s: borderline.

## Findings

### [Major] Previous question's replies stay on the tray for about 2.5 s after a new question
- Screen and screenshot: Tom's conversation, after "Any allergies?" was added. `shots/03-tom-pharmacy/09-q2-allergies-previous-replies-still-showing.png` shows "Sure, March 3, 1968.", "One moment, let me type that.", "Not sure." under "Any allergies?", with the badge "Ready".
- What happened: the tray kept the date-of-birth replies while the new replies were generated (about 2.5 s; the probe measured the same list at 0 s and new replies at about 1.6 s). Each stale list is still tappable. In the earlier run the script read the stale list as the new one, and it spoke "Yes, penicillin." to the baclofen question. That is the same risk in practice: a tap during the gap speaks an answer to the wrong question.
- What Tom would think: "Ready" tells me the answers are for this question. If I tap now, I say a date for an allergy question. I might not notice.
- Fix: when a new partner line arrives, clear the replies and show "Thinking about replies…" until the new list arrives. Do not show the badge "Ready" for stale replies. Disable the reply buttons while the list is stale.

### [Major] The pharmacist's typed dosage is above the fold and nothing brings it into view
- Screen and screenshot: Tom's conversation after the pharmacist's Send. `shots/03-tom-pharmacy/18-tom-sees-typed-dosage.png` shows the reply tray and the chips; the typed line is above the top of the screen (its top was -168 px in an 844 px viewport).
- What happened: the typed line arrived in about 0.9 s, but the view stayed on the tray. Tom has to scroll up to find "Take one tablet twice a day with food" under "Typed on their phone".
- What Tom would think: "Did she send anything?" The dosage is the most important line in the exchange and it is hidden.
- Fix: when a partner's typed message arrives, scroll it into view or show a banner at the top ("Pharmacist typed: Take one tablet twice a day with food") with a tap to dismiss. Keep the "Typed on their phone" label.

### [Major] Offered replies state history that is not in Tom's notes
- Screen and screenshot: Q4 "Is this your first time on this one?", `shots/03-tom-pharmacy/16-q4-first-time-replies-offered.png`.
- What happened: "Sure, I've been on it for a while now." and "Yes, still on it." are offered. Tom's notes list baclofen 10 mg and tamsulosin 0.4 mg, but say nothing about how long he has taken them or whether this is a first fill. In the earlier run, "Yes, penicillin." was offered to the baclofen question and "Yes, I am." to the first-time question.
- What Tom would think: if he taps "a while now", he confirms something the pharmacist may use for dosing advice. He did not write that.
- Fix: for questions the notes do not answer, offer only "Not sure." and "Let me type that." Ground the reply model on the notes, and drop replies that assert facts absent from the notes (duration, first time, current use).

### [Major] Replies arrive in about 2-3 s, borderline for a pharmacist
- Screen: any question. Measured: about 2.8 s from "They said" to a stable list (about 1.6-2.0 s to first appearance).
- What Tom would think: the pharmacist will have moved on or repeated the question.
- Fix: answers the notes already contain (DOB, allergy, medication names) can be offered at once from the profile, without waiting for the model. Keep the model for the rest.

### [Minor] Place and person chips truncate at 320 px
- Screen and screenshot: `shots/03-tom-pharmacy/19-small-phone-main-screen.png`. The top chips show "N · S.. · P." with the names cut off. Tom cannot tell which place or person is set.
- Fix: show the situation name in full on a second line or in the menu at 320 px.

### [Minor] No setup option for a person who cannot speak aloud
- Screen: setup, "How is your speech?" (`src/components/ability-setup.tsx`). Options are Clear, Slurred, Quiet, I don't use speech. Tom needs "I can't be heard, I type" / "No voice". I picked "Quiet" as the closest, which is an assumption.
- Fix: add an option such as "I can't use my voice (I type)".

### [Minor] Share sheet covers the whole screen after Start sharing
- Screen: `shots/03-tom-pharmacy/04-sharing-on-qr-and-link.png`. The sheet hides the conversation until closed with the X. Sharing stays on after closing (`05-sheet-closed-sharing-still-on.png`). Tom needs a second tap to get back, which costs time in a pharmacy.
- Fix: after the link is shown, leave a small "Sharing on" bar at the top and let the sheet close on its own, or keep the sheet to the top half.

## What worked well
- The date of birth and penicillin allergy answers came from the notes and were correct.
- The pharmacist's typed dosage is labelled "Typed on their phone" in Tom's thread and was not turned into a reply.
- The partner page is simple: captions, "Their replies" showing what Tom said, and a message box with "Sent." feedback.
- Light and dark main screens both read clearly, and the switch-free touch flow took about 3 taps per answer.

## Notes
- The kit's `waitForReplies` returns the previous question's replies right away, because the tray is not cleared when a new line is added. The script in this walkthrough waits for a list that differs from the one before the question and then holds for 1.5 s. The earlier run without that wait is superseded (its Q2-Q4 offered lists were stale). A probe confirming the stale list is at `C:\Users\moham\AppData\Local\Temp\claude\8ca0c6f5e595cef9\c4a00fce-eda2-4aab-8a7f-c6972312adb5\scratchpad\stale-probe.mjs`.
- Replies come from a local model and vary by run. In a second full run Q2 gave "Yes, penicillin." and Q3 gave "Yes, still on it.", so exact wording is not fixed.
- No subagents were used.
