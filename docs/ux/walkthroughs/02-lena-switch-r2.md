# Walkthrough 02, round 2: Lena, spinal cord injury (C5), one head switch

Tablet 820x1180, light mode. Script: `docs/ux/walkthroughs/02-lena-switch-r2.mjs`. Round 1: `02-lena-switch.md`.
Setup was done by pointer (as a supporter would). After scanning was on, every action was a switch press made through
the kit's `scanSelect` or `keyStep`, counted. Waiting for the highlight is time, not a press. Scan mode auto for Stories
A and C (as the story asks); step mode was used only for the paperwork attempt, because the auto route was blocked.
Lena's counted presses are in the table. Probe presses are listed separately.

## Summary

Lena can have a conversation and raise the emergency alarm, and she can now stop speech and close the emergency card
by switch. She still cannot do the paperwork. The profile menu (the "Menu" group on the switch bar, top right) holds
"Read a letter or form" and "Settings", and the switch never gets into it in auto scan. In step scan the menu did not
open with the Select press in the last run. So the form upload, the summary and the three approvals were not reached.
**Verdict: Not usable.** Story A works with friction (about 6 s wait for her reply). Story C works (4 presses). Story B is blocked at the menu.

## Steps

Presses = switch presses (auto: one key press per scanSelect; step: Next and Select presses). Seconds = whole step,
including waiting for the highlight. Screenshots are in `docs/ux/walkthroughs/shots/`.

| # | Step | Presses | Seconds | Screenshot |
|---|------|---------|---------|------------|
| 1 | Setup by supporter (pointer, not counted): name, about, abilities (switch, hands not steady, typing slow), scan auto | 0 | 2.0 | 02-lena-switch-r2/01-conversation-after-setup.png |
| 2 | Friend asks "Want to watch the game tonight?" (typed by tester) | 0 | 0.4 | 02-lena-switch-r2/02-friend-asks.png |
| 3 | Replies appear: "Sure, love football." / "I'm a big fan." | 0 | 2.3 | 02-lena-switch-r2/03-replies-ready.png |
| 4 | Reply 1 by switch: Replies group, then reply 1 | 2 | 6.5 | 02-lena-switch-r2/04-reply-selected.png |
| 5 | Floor line "Wait, I have more.": Floor lines group, then line | 2 | 6.1 | 02-lena-switch-r2/05-floor-line-said.png |
| 6 | Stop the voice mid-sentence (speech lengthened to 8 s in the test page): Floor lines, line, then Stop | 3 | 7.0 | 02-lena-switch-r2/06-speaking-stop-check.png, 07-after-stop.png |
| 7 | Open the profile menu: Menu group | 1 | 4.5 | 02-lena-switch-r2/08-menu-group-lit.png |
| 8 | Reach the profile menu items and "Read a letter or form" in auto scan (20 s watch, no press) | 0 (not reached) | 20.4 (gave up) | 02-lena-switch-r2/09-menu-auto-trace.png |
| 9 | Emergency by switch, first press | 1 | 4.4 | 02-lena-switch-r2-emergency/02-emergency-first-press.png |
| 10 | Emergency, confirm (second press): "Press again to call for help" | 1 | 1.2 | 02-lena-switch-r2-emergency/03-emergency-card.png |
| 11 | Stop speaking on the card | 1 | 0.8 | 02-lena-switch-r2-emergency/04-emergency-stopped.png |
| 12 | Close the card | 1 | 0.8 | 02-lena-switch-r2-emergency/05-emergency-closed.png |
| 13 | Step scan, fresh profile: Menu group, then profile button | 3 (Menu) | 40.8 (gave up on profile button) | 02-lena-switch-r2-paperwork/02-error-b-step-open-the-profi.png |
| 14 | Step scan: reach "Read a letter or form" | 0 (not reached) | 40.5 (gave up) | 02-lena-switch-r2-paperwork/03-error-b-step-reach-and-sele.png |
| 15 | Upload the form (pointer only: the test set the file; a switch cannot pick a file) | 0 | 15.4 (failed) | none (menu not open) |
| 16 | Plain-language summary | not reached | 120 (failed) | none |
| 17 | "Fill in the form with me", then three "Use this answer" | not reached | 40 each (failed) | 02-lena-switch-r2-paperwork/06 to 09 |

Totals: Story A 7 presses (reply 2, floor line 2, floor line to start the long speech 2, Stop 1). Story C 4 presses
(Emergency 2, Stop speaking 1, Close 1). Story B 0 presses completed. The 1 auto press on Menu (step 7) and the 3 step
presses on Menu (step 13) did not open the menu. Probe presses (not counted): one Space press in step scan with the
Menu control focused, see Findings.

## Round 1 findings: fixed?

| Round 1 finding | Status | Evidence |
|---|---|---|
| B1 Profile menu sheet cannot be used by switch | **Not fixed** | In auto, after Menu is selected the highlight cycles "Menu > Where and who > Listen > New conversation" for 20 s and never reaches the menu items (09-menu-auto-trace.png). In step scan, Select on Menu left the menu closed (paperwork/02-error-b-step-open-the-profi.png). |
| B2 Emergency card Stop/Close not reachable | **Fixed** | Card starts on "Stop speaking", then "Close" (03-emergency-card.png). Stop speaking 1 press, Close 1 press (steps 11, 12). |
| M3 Emergency fires on one auto press | **Fixed** | First press shows "Press again to call for help" and speaks nothing (run log: spoken list empty after first press). Second press opens the card and speaks. |
| M4 Replies scanned last; 6-7 s wait | **Not fixed** | Scan cycle starts "Floor lines > Type a reply > Menu > Emergency > Replies". Replies still come last; the reply took 6.5 s (step 4). |
| M5 Stop during speech could not be tested | **Fixed (testable now)** | Speech lengthened in the test page: Stop appeared on the bar and in the scan while speaking (06-speaking-stop-check.png). Pressed, speech stopped (07-after-stop.png). |
| Minor: scan labels ("Quick lines", "Lena") | **Partly fixed** | "Floor lines" now used. The profile button is labelled "Menu", not the person's name. "Listen", "Where and who" and "New conversation" are now in the scan. |
| Minor: upload by switch | **Not fixed (can't check)** | Menu not reached, so the file picker could not be tried by switch. |

## Findings

### [Blocker] The profile menu still cannot be used by switch, so the paperwork is out of reach
- Screen: top bar profile menu (the round "Menu" button on the right, which holds "Read a letter or form", "Settings" and "Your notes"). Screenshots: 02-lena-switch-r2/08-menu-group-lit.png, 09-menu-auto-trace.png; 02-lena-switch-r2-paperwork/02-error-b-step-open-the-profi.png.
- What happened: in auto scan, the highlight lands on "Menu" and a press on it does not bring the menu's items into the scan. The highlight then goes "Where and who > Listen > New conversation" and back, without reaching the menu. In step scan the Menu press left the menu closed and the highlight on the same button; the form was never reached.
- What Lena would think: "The menu does nothing for me. I can't get to the form or to Settings." She would stop at this point, since upload and fill are all behind it.
- Fix: when the menu is opened, make its items (or its Close) the scan's targets, starting with the first item, and make the open state visible on the switch bar ("Menu open. Next, Select."). Add a switch test: open the menu, select "Read a letter or form", select "Settings", close it. This is still the round 1 blocker.

### [Major] Step scan: the switch key on the focused Menu control moves the highlight; it does not open or close the menu
- Screen: top-right Menu control. Screenshot: 02-lena-switch-r2-paperwork/02-error-b-step-open-the-profi.png.
- What happened (probe, not counted): with the Menu control focused and the menu closed, one Space press moved the highlight on ("Where and who", then "Emergency"), and the menu stayed closed. With the menu open (focus on its Close), Space moved the highlight into "Where and who" and the menu stayed open. The kit's comment says Space on a focused Menu button clicks it and closes the menu. That did not happen in this build, so the question "does the switch key close the menu instead of moving the scan" gets **no** from this run: Space moves the scan, and the menu was not closed.
- What Lena would think: "I pressed the switch and the menu didn't open or close. The highlight just moved on." It is safe (nothing is spoken or sent), but it does not let her open or leave the menu.
- Fix: decide the rule and make it visible. Either Space on the focused Menu control opens or closes it (as the kit comment assumes), or the switch bar says "Select to open menu" when the Menu control is lit. Keep Space = next for everything else.

### [Major] "Call 911" sits on the emergency card within the switch scan
- Screen: emergency card, 02-lena-switch-r2-emergency/03-emergency-card.png. Order on the card: "Stop speaking", "Close", "Say it again", "Call 911".
- What happened: the card's scan reaches "Call 911" after "Say it again". I did not trace the scan past "Close" in this run, so I cannot say it is reached in auto scan. The card is on screen with the scan's Select bar at the bottom.
- What Lena would think: "If I press at the wrong moment, is it calling 911?" A real call is far more serious than a spoken line, so the risk is high.
- Fix: keep "Call 911" out of the auto cycle, or require a second confirm press that is separate from Select (for example "Press again to call 911" as with Emergency). Check the trace past "Close" in a test.

### [Major] Replies still come last in the scan; the reply waits about 6.5 s
- Screen: conversation, all turns. Screenshots 03-replies-ready.png, 04-reply-selected.png.
- What happened: the cycle from the start is "Floor lines > Type a reply > Menu > Emergency > Replies", so Replies is last. Step 4 took 6.5 s to say reply 1. Lena's friend has moved on by then.
- What Lena would think: "By the time I get to my answer, the talk has moved on." Every turn costs her 6+ seconds.
- Fix: put "Replies" first (the question is about the reply), keep Emergency at the end, and offer the "Replies" group as the first stop after a new line. Round 1 asked for this; it is not done.

### [Minor] Top-bar groups are now in the cycle without a clear name
- Screen: top bar, 09-menu-auto-trace.png. The bar says "Where and who: No place set, Someone new", "Listen" and "New conversation".
- What Lena would think: "What is 'Where and who'? I don't want to change it." These add steps to every cycle.
- Fix: keep place/person and Listen out of the default cycle, or give them plain labels ("Set place and person", "Listen").

## What worked well
- The emergency flow is now safe: one press does not speak; the second press does. The card starts on "Stop speaking" and "Close" is next.
- Stop during speech is in the scan and on the bar, and it stops the voice (verified with 8 s speech).
- Replies, floor lines and the emergency card are big and easy to pick out at tablet size.
- The switch bar always says where the highlight is ("Replies", "Floor lines", "Menu", "Emergency"), so Lena always knows where she is.

## Notes on method
- Tablet 820x1180, light mode only. Small-phone and dark mode not run (not asked).
- Replies come from the local model; wording varies between runs ("Sure, sounds good." in round 1, "Sure, love football." here).
- Speech is stubbed by the kit (about 30 ms). For Stop only, the test page's speak was lengthened to 8 s; the kit itself was not edited.
- The form file (the text PDF `fixtures/ontario-disability-support-application.pdf`) was set with `setInputFiles`, as the supporter would; a switch user cannot do this. It was not reached in this run anyway.
- Three sessions: (1) auto scan, Story A and the menu attempt; (2) auto scan, new profile, Story C; (3) step scan, new profile, the menu and paperwork attempt. The Space-key check came from two earlier diagnostic runs (menu closed and menu open); those probe scripts were deleted, and the final script does not repeat it.
- Round 1 probe files were removed. The -r2 run data is in `shots/02-lena-switch-r2/run.json`, `shots/02-lena-switch-r2-emergency/steps.json` and `shots/02-lena-switch-r2-paperwork/steps.json`.

## Round 2 verdict
**Not usable.** Conversation (Story A) and emergency (Story C) work with friction. Paperwork (Story B) cannot be reached by switch: the profile menu is still blocked (round 1 blocker, not fixed). Counts: 1 Blocker, 3 Major, 1 Minor.
