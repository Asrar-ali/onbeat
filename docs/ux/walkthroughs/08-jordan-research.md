# Walkthrough 08: Jordan, research assistant (story 08-jordan-research)

## Summary
Jordan could do the study join, consent, export and leave with Raj, using the app at 390x844 and 320x640. The flow works and the study file holds no words. Verdict: **Usable with friction**. The consent text cannot go live as it is: it shows placeholder text for the researcher contact and the ethics number, so Raj cannot ask anyone a question. The consent is also one long scroll, and two of its claims do not match the app (what "stays on this device", and the "list of lines you said").

## Steps
Taps and seconds come from the script run (Playwright), not from a timed human. Seconds for replies are model time. Setup timing is not meaningful because fields are filled instantly.

| Step | Presses (approx.) | Seconds | Screenshot |
|---|---|---|---|
| Set up Raj's profile (name, about, 3 abilities, 1 person, 1 place, Finish, skip energy) | about 11 | 0.7 (script) | 01-conversation-after-setup.png |
| Two lines before joining: "They said" + Add, wait for replies, pick reply 1, type and Speak | 5 | 7.6 (incl. model) | 02-replies-before-joining.png, 03-after-two-lines-spoken.png |
| Open Settings (profile menu, Settings) | 2, plus scrolling past Theme, Caption size, Voice, Your numbers | 0.3 | 04-settings-top.png |
| Join a study: "Join a study", type LU-STROKE-01, Continue | 2 + typing | 0.1 | 05-join-a-study-code-step.png |
| Read consent (7 sections, about 45 lines, scrolled) and press I agree | 1 + scrolling (about 4 screens) | 0.05 (reading time not counted) | 06-consent-text-top.png, 07-consent-text-bottom.png |
| Joined: "Keep my timing stats" is checked after joining (verified on small phone) | 0 | - | 08-joined.png, 08-jordan-research-checks/02-small-phone-joined.png |
| Two more lines after joining (They said, pick, typed and Speak) | 5 | 20.3 (incl. model) | 09-after-more-lines.png |
| Save study file ("Saved. Nothing was sent.") | 1 after scrolling to Research study | 0.7 | 10-study-file-saved.png |
| Leave the study, then "Leave and delete my stats" | 2 | 0.1 | 11-leave-two-choices.png, 12-left-the-study.png |

Study file: `docs/ux/walkthroughs/shots/08-jordan-research/study-file.json` (1007 bytes). It holds the code, the join time, the consent version, 6 timing events (modes "accepted" and "typed", no words), 1 capacity change, the ability profile, and an empty `ledger`. None of the four lines spoken or typed appear in it (checked by string search).

Small-phone check (320x640): `shots/08-jordan-research-checks/01-small-phone-conversation.png`, `02-small-phone-joined.png`.

## Findings

### [Blocker] Consent shows placeholder contact and ethics text
- Screen: Settings, Research study, consent text. Shot 07-consent-text-bottom.png.
- What happened: the text reads "[Researcher name and email]" under "Who to contact", and "REB number: [to be added]" under "Ethics approval". Raj can agree, but he cannot reach anyone. The code comment says this is a DRAFT.
- What Raj would think: "Who do I call? Is this real?" With aphasia he cannot work out the bracketed text, and it looks unfinished.
- Fix: do not show the study join until the lab supplies the contact and REB number. Until then, hide the study entry behind a build flag or show a line "The research team will give you a contact before you join" with a way to ask the researcher in person.

### [Major] Consent is one long scroll with no chunking
- Screen: Settings, Research study, consent. Shots 06 and 07.
- What happened: about 45 lines in 7 headed sections, then "Your study code is LU-STROKE-01", then I agree, No thanks, Back. Back and No thanks sit under all the text, so going back means scrolling 4 screens.
- What Raj would think: he would give up reading after the second heading, especially on a tired afternoon. Going back to change the code is hard to find.
- Fix: show one section per screen with "Next" and a progress line ("1 of 7"), a "Read it aloud" option if speech is on, and Back and No thanks at the top and bottom of every screen. Keep I agree only on the last screen.

### [Major] "Everything stays on this device" contradicts "What leaves this device"
- Screen: consent, section "Who gets it" (shot 06 and 07). Also "What leaves this device" just below it in Settings (shot 12).
- What happened: the consent says "OnBeat sends nothing by itself. Everything stays on this device." The settings text right below says replies send recent lines to the AI service, and speech sends each spoken line to the voice service.
- What Raj would think: he would believe the conversation never leaves the phone, and be surprised later. This is a trust problem.
- Fix: rewrite to "The study file stays on this device until you save it. Your conversation is still sent to make replies. See What leaves this device." Keep the two statements consistent.

### [Major] Consent promises a list of lines you said, but the file has none
- Screen: consent, section "What is collected" ("It keeps a list of lines you said ... with the time ... typed or picked"). Export: study-file.json.
- What happened: after two lines picked or typed in the conversation (plus two more after joining), the file has `"ledger": []`. The ledger is written only by Words (keyword composer) and script runs. Replies and typed speech are only in `events` (type and mode, no words).
- What Raj would think: the file does not match what he agreed to. The export screen does not show "0 lines" clearly, so he would not know.
- Fix: either write conversation lines to the ledger (no words, time and how made), or change the consent to "It keeps the time of each line and whether you typed or picked it." Make the export count match.

### [Minor] Words a person with aphasia would stumble on
- Consent: "lines" (used for what was said), "timing stats", "ability choices", "It keeps when the screen becomes simpler or fuller", "Research Ethics Board", "study code", "Nothing more is tagged" (Leave screen).
- Fix: "what you said" instead of "lines"; "how long things take" instead of "timing stats"; "the choices you made" instead of "ability choices"; drop "simpler or fuller" or say "when the screen gets more or fewer choices". Use "Stop" wording on Leave.

### [Minor] Research study is hard to find
- Screen: Settings. Shot 04 shows Theme, Caption size, Voice, Your numbers; Research study is further down, below "Your numbers" and under the voice text.
- What Raj would think: he would not scroll that far, and Jordan has to find it for him.
- Fix: put "Join a research study" as its own entry at the top of Settings or on the profile menu, with a one-line label.

### [Minor] No question before I agree
- Screen: consent end (shot 07). The heading says "Please read this before you decide." Then the buttons "I agree", "No thanks", "Back".
- Fix: add one short question above the buttons, "Do you want to join the study?", and keep the buttons short.

### [Minor] Place and person chips are cut to a letter on phones
- Screen: conversation header, 390 and 320 wide (shots 03, 09, small-phone 01). Shows "N..." and "S." or "Som...".
- What Raj would think: he cannot read which place or person is set, which matters for his context.
- Fix: let the chips wrap to two lines, or show the full words under the chips.

## What worked well
- The consent sentences are mostly short, one idea per line, and easy to scan.
- "I agree" is a separate press, nothing is joined before it, and "No thanks" and "Back" are there.
- The study code is shown back to him on the consent screen.
- Joining turns on timing stats, and the checkbox shows checked after joining (verified).
- The file has no words: none of the four spoken or typed lines appear in it, and it holds only timing, the code, and the ability profile.
- "Saved. Nothing was sent." is clear and reassuring.
- Leaving takes two presses, and "Stay in the study" is an easy way out.
