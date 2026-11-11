# Walkthrough round 2: 01-raj-physio-r2 (Raj, stroke, aphasia, left hand, physio visit)

Story: docs/ux/user-stories.md section 1 (Story A: morning draft at home; Story B: the visit with Maria). Phone 390x844, light mode; small-phone 320x640 for the main screen. Script: docs/ux/walkthroughs/01-raj-physio-r2.mjs. Screenshots: docs/ux/walkthroughs/shots/01-raj-physio-r2/ (final run) and shots/01-raj-physio-r2-small/. Dark mode not run. Maria's partner page not opened.

Note on runs: the Ask draft is model output and varied between runs (6 runs, 1 to 5 drafted lines each). The final run is described below; earlier runs are cited where they show something different.

## Summary
- Story A: the draft still comes out with lines Raj did not say ("Night pain", "tonight", "Need more time", and in one run five invented lines such as "I'm tired. Can we take a break?"). The round-1 fix holds in every run: every OnBeat line arrives unticked, tagged "Added by OnBeat", and Save stays disabled until he ticks. Nothing invented was saved or spoken. But when no drafted line is Raj's own words, he has nothing to keep.
- Story B: sharing starts, the sheet closes with "Done, back to talking", and the status bar shows "Sharing on. Maria can see your words." Words works: chips, picking, typing a word, Make sentences, and speaking. A "Did you mean?" question opened on a normal tap in 4 of 6 runs.
- Verdict: **Usable with friction.** Story B is usable. Story A saves only what Raj ticks, but the draft often does not contain his words, so he can finish the morning step only some of the time.

## Steps (final run; times from steps.json; the model replied fast in this run, so times are not typical)

| Step | Taps/presses | Seconds | Screenshot |
|---|---|---|---|
| Setup via kit (name, about, abilities, Maria, place) | ~12 (daughter, 5 min) | 2 (automated) | 01-setup-done.png |
| A: open Ask OnBeat (More) | 2 | 1 | 01-setup-done.png |
| A: type and send | 2 | <1 | (typed in test) |
| A: draft card appears | 0 | 2 here; 60-240 s in some round-1 runs | 02-a-draft-card.png |
| A: tick "Arm worse", Save on this phone | 2 | <1 | 03-a-after-approve.png |
| B: Back, energy check-in "Low" | 2 + 1 | 1 | 04-b-conversation-with-context.png |
| B: Where and who: Place, Talking with, Situation, Done | 5 | 1 | 05-b-context-set.png |
| B: More > Share on their phone > Start sharing | 3 | 1 | 06-b-sharing-started.png |
| B: Done, back to talking | 1 | 1 | 07-b-back-to-talking.png |
| B: Maria asks "How's the arm been this week?" | 3 | 1 | 08-b-replies-to-arm-question.png |
| B: Scripts > Run Physio tomorrow > Say it (step 1) | 4 | 1 | 09-b-script-step-1.png |
| B: Maria interrupts "Does it hurt at night or just feel stiff?" | 3 | 1 | 10-b-maria-interrupts.png |
| B: Words open, pick night, stiff; type "not pain", Add | 5 | 1 | 11, 12-b-words-picked.png |
| B: press Words again (panel hid), press again (back) | 2 | <1 | 13-b-words-after-toggle.png |
| B: Make sentences, tap "Not pain." | 2 | 1 | 14-b-sentences.png, 15-b-spoken.png |
| Small phone 320x640: conversation with composer and Speak | - | - | shots/01-raj-physio-r2-small/01-small-phone-conversation.png |

Spoken in the final run: "Arm worse" (script step 1, Raj tapped Say it) and "Not pain." (Words sentence, Raj tapped it).

## Round 1 findings: fixed?

| Round 1 finding | Status | Evidence |
|---|---|---|
| [Blocker] Ask writes things Raj did not say, and offers to send them | **Partly** | Lines are now unticked and tagged ("Added by OnBeat. It says \"pain\". You didn't say that."), and Save is disabled until a tick (02-a-draft-card.png, 0 lines ticked). Nothing invented was saved or spoken in any run. The drafts still invent content (see New findings 1), and the chat no longer offers to share or add to the calendar in the runs I saw. "I'm Raj. I had a stroke." was not added as a script line. |
| [Major] Ask gives no reply and no sign of progress | **Fixed (mostly)** | "OnBeat is working on it..." with a Cancel button shows after Send (03 in an earlier run, shots/01-raj-physio-r2 run 3). No timeout message seen (not reached). |
| [Major] Save card is long, small, and saves unread lines | **Partly** | Each line has Edit and Remove, the count "0 lines ticked. This saves on this phone only." is clear, and "Save on this phone" replaces "Do it". Text is still small for Raj. |
| [Major] "Start sharing" leaves the share sheet open | **Fixed** | "Done, back to talking" is at the top of the sheet; after it, a bar reads "Sharing on. Maria can see your words." with Pause and Stop (06, 07). |
| [Major] Words chips hidden when Words is pressed again | **Not fixed** | Pressing Words again hides the panel (shot 13 run 5: "still showing: false"). Picks are kept and the panel reopens with them. It is still a toggle with no hint. |

## New findings

### [Blocker] The draft is often not what Raj said, so he cannot keep a usable line
- Screen: Ask OnBeat draft card (02-a-draft-card.png, final run; other runs in the same session).
- What happened: final run gave "Physio tomorrow" (Raj's word, tagged "It changes what you said"), "Arm worse tonight" (tagged "It says 'tonight'. You didn't say that."), and "Need more time" (from his About text). Another run gave "Night pain" and "Arm worse". The worst run gave five lines, none his: "I'm tired. Can we take a break?", "Can we slow down, please?", "I need to stop for today.", "Talking takes a lot of energy for me.", "Can we finish this another time?". In that run he could save nothing. The draft also ignores "physio" and "night" in several runs.
- What Raj would think: "That's not what I said. Which of these is mine?" He has to read and edit five lines with aphasia and fatigue, and the morning step stops.
- Note: I rate this Blocker because Story A cannot be completed from his typed words on some runs. It is not a trust Blocker, since nothing invented gets saved (the tick gate holds).
- Fix: build drafts only from his typed words, with the tag "You said this" when a line is his, and show the typed words as the default first line. Do not add lines that state symptoms, time since last visit, feelings or tiredness. If the draft has no line from his words, say "I could not make a draft from these words. Type a line you want to say." and keep the typed text.
- Acceptance: with the model stubbed to return "I'm tired..." for "physio tomorrow arm worse night", no line appears that the gate cannot trace to the typed words, and the card offers Raj's own words as an editable line.

### [Major] "Did you mean ...?" opens on a normal tap near the moving reply list
- Screen: partner line "They said" / Add in the conversation tray (shots did-you-mean-appeared, 4 runs of 6).
- What happened: a tap on Add opened "Did you mean 'Add' or 'Can you write the exercises down?'". A tap on They said opened "Did you mean 'They said' or 'It's been okay.'?". The reply list moves while replies arrive, so the Add or They said button sits next to a reply.
- What Raj would think: "Why is it asking me about a reply? I pressed Add." The question also covers the thread and needs another tap.
- Fix: freeze the reply list while the tray's own buttons are used, and never raise "Did you mean" for taps on buttons inside the tray (Add, They said, Speak, Words).
- Acceptance: e2e with two replies arriving during an Add tap: no question, and the line is added.

### [Major] "Make sentences" changes Raj's words
- Screen: Words sentence list (14-b-sentences.png): "It feels stiff." and "Not pain.".
- What happened: Raj picked "night", "stiff", "not pain". The first sentence drops "night" and adds "feels". A person tapping it would say something he did not pick.
- Fix: a sentence may use only the picked words plus small joining words; otherwise show only the picked words as one line, "night, stiff, not pain". Show a line "Says: night, stiff, not pain" above the sentences.
- Acceptance: unit test: a sentence containing a word that is not picked and not a joining word is dropped.

### [Minor] Stall line among the numbered replies
- Screen: 10-b-maria-interrupts.png: "Please give me a moment." is the first numbered reply, under "Thinking...". Same as round 1.
- Fix: keep stall lines in the quick-reaction row only.

### [Minor] Words chips show raw note text and a duplicate name
- Screen: 11-b-words-open.png. The chip list has "Maria: my physio" (raw note text), "Words" (same name as the toggle), and about 25 chips that scroll inside the tray.
- Fix: show the person's name only ("Maria") and drop "Words" from the chip list.

### [Minor] Small phone: helper text under the reply collides with "Type a reply"
- Screen: shots/01-raj-physio-r2-small/01-small-phone-conversation.png at 320x640. "Replies show up here when someone talks to you, or as you type." runs into the "Type a reply" label.
- Fix: reserve a line of height for the helper text, or let it wrap above the label.

### [Minor] Script runner ended after one tap
- Screen: 09-b-script-step-1.png. After Say it on step 1, the card shows "That's all of it." with Done and Start again. The saved script had 2 steps, and only one line was spoken. I did not confirm whether step 2 was skipped or the card counts differently.
- Fix: show "Step 2 of 2" before the end card, and check that the count matches the saved steps.

## Not checked
- Back to my script: the script had already finished when Maria's second line came in, so the runner did not pause. This path is not tested in the final run.
- Maria's partner page, and what she sees of Raj's words.
- Dark mode.
- Study join: not in the home page HTML (curl check); not checked in the menu.
- Story A timeout (no 45 s limit seen, since replies came back in seconds this run).

## What worked well
- The tick gate: Save is disabled with "0 lines ticked", and each OnBeat line carries a plain tag ("You didn't say that.").
- Setup: short steps, large radio choices.
- Sharing: "Done, back to talking" and the status bar with Pause and Stop.
- Words: the picker opens for a reader of key words, picks stay selected, typed words can be added, Make sentences returns sentences, and a tap speaks.
- Energy check-in Low, and Place, Talking with and Situation are set in one sheet.

## Harness notes (not app findings)
- Partner lines are entered with DOM clicks, because mouse taps on They said and Add kept hitting the moving reply list and opened "Did you mean". A real thumb would meet the same problem (finding above).
- The "Where and who" selects have no labels on the phone; they were set by position.
- Story A draft lines vary between runs; the script ticks only lines made of Raj's typed words, so the ticked line changes from run to run.

## Verdict
**Usable with friction.** Story B works with Words and sharing. Story A is safe (nothing unticked is saved) but unreliable: the draft often does not contain Raj's words, so he may have nothing to keep. The Blocker above decides whether Story A is usable on a given day.

Counts of new findings: 1 Blocker, 2 Major, 4 Minor. Round-1 items still open: Words toggle (Major, not fixed); draft content (Blocker, partly fixed). Report: docs/ux/walkthroughs/01-raj-physio-r2.md
