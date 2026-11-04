# Walkthrough: 01-raj-physio (Raj, stroke, aphasia, left hand, physio visit)

Story: docs/ux/user-stories.md section 1 (Story A: morning draft at home; Story B: the visit with Maria). Phone 390x844, light mode. Script: docs/ux/walkthroughs/01-raj-physio.mjs. Screenshots: docs/ux/walkthroughs/shots/01-raj-physio/ (latest full run = run3, numbered 01-10; earlier runs left files with other numbers and may be overwritten). Small-phone (320x640) and dark mode were not run.

## Summary
- Story A: Ask OnBeat turned "physio tomorrow arm worse night" into a visit sheet and script with content Raj never said (invented "arm pain", "worse since last visit", "I had a stroke" as a line to Maria, a calendar hand-off, "Will share your notes"). It also sometimes produced no reply at all for 4 minutes with no visible progress.
- Story B: setup, context (Place, Talking with, Situation), energy check-in, starting the partner view, Maria's two questions and reply suggestions all worked. The sharing sheet stays open and covers the screen, and the Words panel could not be used cleanly in this run.
- Verdict: **Not usable.** The trust problems (invented facts, unrequested sharing, medical disclosure in an outgoing script) decide it, not the layout.

## Steps (run3, latest full run; times from steps.json, taps are approximate)

| Step | Taps/presses | Seconds | Screenshot |
|---|---|---|---|
| Setup via kit (name, about, abilities, Maria, place) | ~12 (daughter, 5 min per story) | 1 (automated, not a real measure) | 01-setup-done.png |
| A: open Ask OnBeat (More menu) | 2 | 1 | 01-setup-done.png |
| A: type request and send | 2 | <1 | (typed in test) |
| A: wait for draft | 0 | 2-4 when it arrives; 240 s with no reply in another run | 02-a-draft-arrived.png |
| A: review draft, answer "no" | 2 | 60 (reply took >60 s in some runs) | (see findings) |
| B: Back, energy check-in "Low" | 2 | 3 | 03-b-context-set.png |
| B: set Place, Talking with, Situation, Done | 5 (Where and who, 3 selects, Done) | 0.3 | 03-b-context-set.png |
| B: More > Share on their phone > Start sharing | 3 | 2 | 04-b-sharing-started.png |
| B: close share sheet (Escape) | 1 | 0.8 | 05-b-share-sheet-closed.png |
| B: Maria asks "How's the arm been this week?" | 3 (They said, Add) | <1 | 06-b-maria-asks.png |
| B: reply suggestions appear | 0 | 15-20 | 07-b-replies-to-arm-question.png |
| B: Maria interrupts "Does it hurt at night or just feel stiff?" | 3 | <1 | 08-b-maria-interrupts.png |
| B: open Words, pick night / stiff / not pain | 1 (and see Finding 5) | 2 | 09-b-words-picked.png |
| B: Make sentences, Speak my words | not completed | - | 10-b-spoken.png |

## Findings

### [Blocker] Ask OnBeat writes things Raj did not say, and offers to send them
- Screen: Ask OnBeat, visit sheet and reply (02-a-draft-arrived.png). Raj typed "physio tomorrow arm worse night".
- What happened, across runs: "Arm pain worse at night" (Raj said "arm worse", not pain); "Your arm is worse since last visit" (no prior visit was mentioned); "Any changes in my exercises?" and "Any new pain or symptoms?" (questions he did not ask); "I'm feeling more tired lately" offered as a line; "Let's hand this over to your calendar for tomorrow"; "Will share your notes for the physio session" after Raj only typed "no, that is enough". The script the app proposed to save had "I'm Raj. I had a stroke." as its first line, which Raj never picked.
- What Raj would think: "I didn't say that. Is it going to Maria? Did I just agree to share my stroke?" He cannot check it quickly with aphasia and fatigue, and a wrong sentence spoken to his physio is a real harm.
- Fix: Only draft from the typed words, never add pain, time-since-last-visit, questions, or medical history. Show each drafted line with its source or mark it "added by OnBeat - remove?" Never state a sharing or calendar action in the reply unless Raj has tapped a control for it. Keep the "Do it / Don't" confirmation for saving and for any sending, and state exactly what goes to Maria (as the share screen does).

### [Major] Ask OnBeat sometimes gives no reply and no sign of progress
- Screen: Ask OnBeat after Send (blank field, Send greyed, no text) in one run; later "OnBeat is working on it." appears only after the answer is already on screen.
- What happened: no draft after 240 s in one run; in others "OnBeat couldn't finish that. Nothing was sent." appeared, with the text box cleared.
- What Raj would think: "Did it hear me? Should I press it again?" Pressing again risks a second draft and a confusing second card.
- Fix: Show a visible "Working on your visit sheet..." line with a Cancel control from the moment of Send, a timeout message in plain words ("It took too long. Try again or type fewer words.") and keep the typed text in the box when it fails.

### [Major] The save step is a confirmation card with a lot of text, and it saves a script Raj has not read in full
- Screen: "Needs your OK" card (seen in one run): "Save the script 'Physio Script' (4 lines) ... Exactly what will go out ... Do it / Don't".
- What happened: the card is the only save point in Story A; there was no separate "review, then save as script" step. The script's lines are long sentences in small text.
- Fix: Read the lines aloud or one per row with large text; allow editing a line or deleting it before "Do it"; say "Save on this phone" rather than "saves what is saved on this device".

### [Major] "Start sharing" leaves the share sheet open over the screen
- Screen: Share on their phone sheet after "Start sharing" (04-b-sharing-started.png). The QR code, "Copy link" and "Room code 58TZYG" cover the lower half; the conversation is hidden behind it.
- What happened: the room is on, but the sheet does not close. "They said" is covered, so the next step is blocked until Escape is pressed (which Raj would not know to do). The sheet also says "They can also type a message to you" without saying where that message appears.
- What Raj would think: "Is it working? Do I close this? How do I get back to talking?"
- Fix: After starting, show a one-line status ("Maria can see your words") at the top and close the sheet to the conversation, with a large Done button. Keep the QR on a separate screen.

### [Major] Words chips are hidden when the Words button is pressed again
- Screen: the Words panel was already open with chips "hurt / night / feel / stiff" (08-b-maria-interrupts.png). Pressing Words hid them (09-b-words-picked.png).
- What happened: Raj could not select "night", "stiff" and "not pain" as the story requires; Make sentences and Speak my words were never reached in this run. (The chip names used in my script may also differ from the on-screen labels; the screenshot shows the chips as lowercase words.)
- What Raj would think: "I pressed the word button and everything vanished."
- Fix: Words should open to show chips and stay open until a sentence is spoken; pressing Words again should not close a panel the person just used. Confirm chip labels against the story's words.

### [Minor] Top bar context chips are truncated
- Screen: 05-b-share-sheet-closed.png or 03-b-context-set.png. The chips read "P... · M... · P" and "N... · Som...".
- What Raj would think: "Which place and who is it?" The place and person are the most important context for Maria.
- Fix: Give the chips full names on a second line, or show "Physio clinic · Maria" as a wrapped row.

### [Minor] Reply suggestions can be meta-messages
- Screen: 07-b-replies-to-arm-question.png and 08-b-maria-interrupts.png. Replies include "One moment, let me type that." and "Please wait, I'm typing."
- Fix: Keep meta-messages (waiting, typing) in the quick-reaction row only, not among numbered replies, so the person's two big choices are answers to Maria.

## What worked well
- The setup flow reads in short steps with large radio choices; "Left hand only" and "Slowly" are clear.
- Maria's line came through as a conversation line and the reply suggestions ("It's been okay.", "Not sure yet.") were short and on-topic when they appeared.
- The share sheet says in plain words what passes through the server, that it is deleted when sharing stops or after 2 hours, and that it is never logged.
- Energy check-in "Low" and the Place / Talking with / Situation controls are reachable from the conversation screen in two taps.

## Test-harness notes (not app findings)
- kit.mjs setContext does not find the phone's "Where and who" sheet as a dialog role, so the selects were set directly in the script.
- kit.mjs energyCheckIn works; waitForReplies worked once the sharing sheet was closed.
