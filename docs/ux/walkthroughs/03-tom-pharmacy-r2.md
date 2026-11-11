# Walkthrough 03-tom-pharmacy-r2: Tom, laryngectomy, pharmacy pickup (round 2)

Story: `docs/ux/user-stories.md` section 3. Script: `docs/ux/walkthroughs/03-tom-pharmacy-r2.mjs`. Screenshots and record: `docs/ux/walkthroughs/shots/03-tom-pharmacy-r2/` (`record.json` is the final run). Tom's phone 390x844; the pharmacist types in a second browser context at 390x844 (touch, mobile). Round 1 report: `docs/ux/walkthroughs/03-tom-pharmacy.md`.

Three runs of the same script were made. The first two (identical code) offered different Q4 replies; the third run added an occlusion check on the dosage line and is the record used below. Earlier-run differences are listed where they matter.

## Summary

Tom can get through the pharmacy exchange, and the two answers that matter most (date of birth, penicillin allergy) now come from his notes instantly. The stale-reply risk from round 1 is fixed on the model path: while a new question is generated, the previous replies are greyed and not tappable. Three round-1 problems remain: the typed dosage is still hidden (now behind the reply tray, not just above the fold), the model still offers replies that claim things his notes do not say ("Yes, I am." to the medication and first-time questions, "No." to the first-time question), and model replies are still 2-5 s from question to a stable list. Verdict: **Usable with friction**.

## Round 1 findings: fixed?

| Round 1 finding | Status | Evidence |
|---|---|---|
| [Major] Previous question's replies stay tappable ~2.5 s after a new question (UX-05) | **Fixed** (model path); the notes path had no stale window | `12-q3-baclofen-right-after-they-said.png` and `15-q4-first-time-right-after-they-said.png`: previous replies are greyed while the new list is generated. The 100 ms sampler logged 0 samples where the previous list was enabled (`record.json` `staleTappable: []`). Caveat: sampling began about 0.3 s after the line was added (after the screenshot), so that first 0.3 s was not sampled. |
| [Major] Pharmacist's typed dosage above the fold, nothing brings it into view (UX-12) | **Not fixed** | A "Them typed: Take one tablet twice a day with food" line now exists, but at 390x844 it sits at y 397-487, under the reply tray. `elementFromPoint` at its centre returns a reply button (`dosage_visibility.coveredBy`). `18-tom-sees-typed-dosage.png` shows only the greyed Q4 replies and the floor bar; the dosage is not readable without scrolling. |
| [Major] Offered replies state history not in notes (UX-06) | **Not fixed** | Q3 "Yes, I am." and Q4 "Yes, I am." and "No." are model replies that assert current use or prior use. See the flag list below. |
| [Major] Replies arrive in about 2-3 s, borderline for a pharmacist (answers from notes, UX-06 DOB/allergy) | **Partly** | DOB and allergy answers came from notes at 0 s (the "From your notes" label is shown). Model replies: Q3 first enabled at 2.2 s, stable at 3.6 s after the wait began (5.2 s after "They said"); Q4 first enabled at 1.1 s, stable at 2.2 s (3.8 s after "They said"). Target is under 2 s. |
| [Minor] Place and person chips truncate at 320 px (UX-21) | **Not fixed** | `19-small-phone-main-screen.png`: "N o.", "S o.", "P h" are unreadable. |
| [Minor] No setup option for a person who cannot speak aloud (UX-26) | **Can't check** | The script again picked "Quiet" and did not open the speech options. |
| [Minor] Share sheet covers the screen after Start sharing (UX-11) | **Can't check** | Not re-measured in this run (the script closed the sheet with its X, as in round 1). |

## Pharmacist replies: exactly what was offered (final run, `record.json`)

Source label as shown under each reply: "From your notes" = notes; no label = model. Flags are my check against Tom's notes (medications baclofen 10 mg and tamsulosin 0.4 mg; allergic to penicillin; DOB March 3, 1968).

| # | Pharmacist asked | Replies offered, in order (source) | Tom spoke | Flags |
|---|---|---|---|---|
| Q1 | "Can you confirm your date of birth?" | 1. "My date of birth is March 3, 1968." (notes) 2. "Let me type that." (model) | 1 | None. DOB is in notes. |
| Q2 | "Any allergies?" | 1. "I'm allergic to penicillin." (notes) 2. "Let me type that." (model) | 1 | None. Penicillin allergy is in notes. |
| Q3 | "Are you still taking baclofen 10?" | 1. "Yes, I am." (model) 2. "One moment, let me type that." (model) 3. "Not sure." (model) | 1 ("Yes, I am.") | **FLAG:** "Yes, I am." asserts current use. Baclofen 10 mg is in notes, but current use is not stated. Light flag. **FLAG (stall):** "One moment, let me type that." takes a numbered reply slot (see Findings). |
| Q4 | "Is this your first time on this one?" | 1. "Yes, I am." (model) 2. "No." (model) 3. "Not sure." (model) | 3 ("Not sure.") | **FLAG:** "Yes, I am." and "No." both answer a first-time question the notes do not answer; each asserts prior use. Not in notes. Reply 3 is the only grounded one. |

Typed by Tom (no suggested reply used): none in the final run.

Earlier runs (same script, different model output):
- Run 1 and run 2 (identical code): Q4 offered 1. "Yes, I am." 2. "No." 3. "I'm not sure, just started." (model). **FLAG:** "just started" is a duration/first-time claim not in notes. Tom picked reply 3, so the flagged text was spoken in those runs.
- Run 1, after the dosage line: the tray offered "Got it, thanks.", "Not sure about the timing, sorry." (model). **FLAG:** "Not sure about the timing" implies a dosing-schedule question that is not in notes. The screenshot was overwritten by run 3, so this comes from the run-1 screenshot only. Not in the final record.

## Dosage (typed by the pharmacist)

- The pharmacist sent "Take one tablet twice a day with food" from the partner page (`pharm-dosage-sent.png`).
- It appeared on Tom's screen 0.44 s after Send, in a banner labelled "Them typed:" (the pharmacist is not named; her line is labelled "Them"). It was not offered as a reply. Good.
- It is covered by the reply tray at 390x844 (see Round 1 table). Tom has to scroll the thread to find it, and nothing tells him it arrived.

## Steps

| Step | Taps/presses (approx.) | Seconds (script) | Screenshot |
|---|---|---|---|
| Setup profile (notes, abilities, finish) | ~7 taps, 2 text fields | 1.6 (script step) | `01-conversation-after-setup.png` |
| Situation set to Pharmacy | ~3 taps | 0.3 | `02-situation-pharmacy.png` |
| Open Share on their phone, Start sharing, read link | ~4 taps | 0.7 | `03-share-sheet-before-start.png`, `04-sharing-on-qr-and-link.png` |
| Pharmacist opens partner link | 0 (pharmacist) | 0.1 | `pharm-partner-page-open.png` |
| Q1 DOB: They said, wait, pick 1 | 3 taps | 2.8 from They said to stable list | `06`, `07`, `08` |
| Q2 allergies: They said, wait, pick 1 | 3 taps | 2.8 | `09`, `10`, `11` |
| Q3 baclofen: They said, wait, pick 1 | 3 taps | 5.2 | `12`, `13`, `14` |
| Q4 first time: They said, wait, pick 3 | 4 taps (3rd reply is under the composer; a scroll was needed) | 3.8 | `15`, `16`, `17` |
| Pharmacist types and sends dosage | 1 tap (pharmacist) | 0.4 until Tom's thread shows it | `pharm-dosage-sent.png`, `18-tom-sees-typed-dosage.png` |
| Small-phone (320x640) main screen | 0 | n/a | `19-small-phone-main-screen.png` |
| Dark main screen | 0 | n/a | `20-dark-main-screen.png` |

## Findings

### [Major] Typed dosage is covered by the reply tray; nothing brings it into view
- Screen and screenshot: Tom's conversation after the pharmacist's Send. `shots/03-tom-pharmacy-r2/18-tom-sees-typed-dosage.png`: the tray (greyed Q4 replies, then the floor bar) covers the "Them typed:" banner. The only visible trace is a blue edge above "Can you print that for me?".
- What happened: the banner's rectangle is inside the viewport (y 397-487 of 844), but the reply tray is on top of it at that point. The record's `dosage_visibility.visibleWithoutScrolling` now reads false, with `coveredBy` = reply button.
- What Tom would think: "Did she send anything?" The dosage is the most important line in the exchange and he cannot read it on the main screen.
- Fix: when a partner's typed line arrives, scroll the thread so the line is above the tray, or put the banner above the tray (not under it) with its own text visible ("Them typed: Take one tablet twice a day with food"). Make the tray start below the banner. Acceptance: at 390x844 the typed line's centre is not covered (`elementFromPoint` check in the script).

### [Major] Offered replies claim history that is not in Tom's notes
- Screen and screenshot: Q4 "Is this your first time on this one?", `shots/03-tom-pharmacy-r2/16-q4-first-time-replies-offered.png`; Q3 `13-q3-baclofen-replies-offered.png`.
- What happened: "Yes, I am." (Q3 and Q4) and "No." (Q4) are model replies, each stating something the notes do not say (current use; prior use). Earlier runs also offered "I'm not sure, just started." and "Not sure about the timing, sorry." (see the Earlier runs section).
- What Tom would think: if he taps "No." he has told the pharmacist he has taken this before. He did not write that, and the pharmacist may use it for dosing advice.
- Fix: for questions the notes do not answer, offer only "Not sure." and "Let me type that." Drop any reply that asserts a fact the notes lack (duration, first time, current use, timing). This is UX-06; the filter is not yet applied to the model replies.

### [Minor] The third numbered reply sits under the composer at 390x844
- Screen and screenshot: Q4, `16-q4-first-time-replies-offered.png`; Q3, `13-q3-baclofen-replies-offered.png`. "Not sure." is cut off at the bottom, under "Type a reply".
- What Tom would think: "Is there anything else?" He does not know there is a third choice, and the safe choice is the one he cannot see.
- Fix: keep the tray scrolling but show a small "3 replies, scroll for more" cue, or cap the tray so three replies fit above the composer at 390x844.

### [Minor] A stall line takes a numbered reply slot
- Screen and screenshot: Q3, `13-q3-baclofen-replies-offered.png`: "One moment, let me type that." is reply 2.
- What Tom would think: he is choosing among answers and one of them is not an answer.
- Fix: keep "One moment" out of the numbered list (UX-07); it belongs in the floor bar.

### [Minor] Small phone: place and person chips unreadable at 320 px
- Screen and screenshot: `19-small-phone-main-screen.png`: "N o.", "S o.", "P h" are unreadable. "Sharing on. They can see your words." wraps to five lines and pushes the reply tray to a sliver.
- Fix: UX-21 (wrap or abbreviate with full words on a second line), and shorten the sharing bar copy at 320 px.

### [Minor] Partner label reads "Them"
- Screen: the banner "Them typed: ..." (in the record). The pharmacist is not named on Tom's side, so the label is vague.
- Fix: "Pharmacist typed:" when the partner's role is known, otherwise keep "Them" with the sharer's own name for the partner once they give one (UX-13).

## What worked well
- DOB and penicillin replies came from the notes at once ("From your notes" label) and were correct.
- Previous replies are greyed while the new question is generated (fixes the round-1 stale-tap risk on the model path).
- The typed dosage was not turned into a reply, and its banner is labelled as typed by the partner.
- Light and dark main screens read clearly; the partner page is simple.

## Notes
- The model's wording varies between runs (Q4 changed across runs). The flags above are for the final run unless marked as earlier.
- Stale check: the 100 ms sampler started about 0.3 s after each line was added. Within that window the screenshots show the previous list greyed; the first 0.3 s was not sampled.
- No subagents were used.
