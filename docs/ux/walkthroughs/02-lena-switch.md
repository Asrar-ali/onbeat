# Walkthrough 02: Lena, spinal cord injury (C5), one head switch

Tablet 820x1180, light mode. Script: `docs/ux/walkthroughs/02-lena-switch.mjs`. Scan mode auto, speed 1.5 s (the app default).
Setup was done by pointer (as a supporter would); every action after that was a switch press on the "Select" bar, counted.
Time spent waiting for the highlight to travel is seconds, not presses.

## Summary

Lena could have a conversation: she answered her friend with a reply in 2 presses and said a floor line in 2 presses.
She could not do the paperwork or open Settings. The profile menu sheet (which holds "Read a letter or form", "Settings",
"Your notes", "Share on their phone", "New conversation") is outlined in the scan, but the switch never highlights anything
inside it, so the highlight stays on the screen behind. The emergency card's Stop and Close are also not reached by the switch.
Emergency itself works in one press.
**Verdict: Not usable.** Conversation works with friction; paperwork, Settings and dismissing the emergency card are blocked.

## Steps

Presses = switch presses on Select. Seconds = from the start of the step to the end (includes waiting for the highlight).

| # | Step | Presses | Seconds | Screenshot |
|---|------|---------|---------|------------|
| 1 | Setup by supporter (pointer, not counted): name, abilities (switch, hands unsteady, typing slow), scan auto | 0 (pointer) | 1.0 | shots/02-lena-switch/01-conversation-after-setup.png |
| 2 | Friend asks "Want to watch the game tonight?" (typed by tester, not Lena) | 0 | 0.4 | shots/02-lena-switch/02-friend-asks.png |
| 3 | Replies appear: "Sure, sounds good." / "I'm not sure yet." | 0 | 2.2 | shots/02-lena-switch/03-replies-ready.png |
| 4 | Reply 1 by switch: Replies group, then reply 1 | 2 | 7.1 | shots/02-lena-switch/04-reply-selected.png |
| 5 | Floor line "Wait, I have more.": Quick lines group, then line | 2 | 7.7 | shots/02-lena-switch/05-floor-line-said.png |
| 6 | Stop her voice mid-sentence | not testable | 1.9 | shots/02-lena-switch/06-stop-check.png |
| 7 | Open the profile menu: Menu region, then the profile button | 2 | 4.4 | shots/02-lena-switch/07-menu-open.png |
| 8 | Reach "Read a letter or form" from the menu | 0 (not reached) | 20.4 (gave up) | shots/02-lena-switch/08-read-by-switch-check.png |
| 9 | Reach "Settings" from the menu | 0 (not reached) | 15.4 (gave up) | shots/02-lena-switch/09-settings-by-switch-check.png |
| 10 | Emergency: one press on the siren | 1 | 3.8 | shots/02-lena-switch/10-emergency-card.png |
| 11 | Reach Stop or Close on the emergency card | 0 (not reached) | 15.4 (gave up) | shots/02-lena-switch/11-emergency-stop-check.png |

Totals: 7 switch presses for the parts that could be done. Story B's upload, summary and the three approvals were not run:
the menu they start from could not be reached by switch (see finding 1).

## Findings

### [Blocker] Profile menu sheet cannot be used by switch
- Screen: profile menu sheet (opened from the top-right menu button). Screenshot: shots/02-lena-switch/07-menu-open.png and 08-read-by-switch-check.png.
- What happened: after the switch opened the menu, the sheet's items were drawn with the dashed scan outline, but the highlight never went onto them. It kept cycling the screen behind the sheet ("Replies > Emergency > Quick lines > Type a reply > Menu") for 20 s. "Read a letter or form", "Settings" (and "Your notes", "Share on their phone", "New conversation") were never reached. There is no reachable way to close the sheet either.
- What Lena would think: "The menu opened and now my switch does nothing useful. I can't get to the form or to settings." She would stop using it in the middle of a task.
- Fix: when a sheet (dialog) is open, make the scan layout the sheet's own controls only, and start the highlight on its first control (for example its Close button). Check that the sheet registers its controls with the scan before the scan's layout is built, and add a test with a switch on the profile menu sheet.

### [Blocker] Emergency card cannot be closed or stopped by switch
- Screen: Emergency sheet, shots/02-lena-switch/10-emergency-card.png and 11-emergency-stop-check.png.
- What happened: one press on Emergency spoke "I need help. I can't speak well. Please call for help." and opened the card. The card has "Say it again", "Stop", "Call 911" and a close X. The switch never reached Stop or Close in 15 s; it stayed on the page behind.
- What Lena would think: "I pressed help and now I can't stop it or close the card. Is it still speaking? Is anyone coming?" The story asks for Stop and Emergency in 2 presses or fewer; here Stop is not reachable at all.
- Fix: same as the blocker above: with the card open, the switch highlight must move to the card's Stop and Close controls first. Make "Stop" the first control in the card.

### [Major] Emergency sits in the scan cycle and fires on one press with no confirmation
- Screen: main conversation screen, top-left siren, shots/02-lena-switch/01-conversation-after-setup.png (dashed ring on the siren).
- What happened: the siren is the first item in the scan cycle. A Select press while the highlight passes it sends the emergency message and opens the card. In this run the highlight passed it several times, and a press at the wrong moment would have spoken "I need help. I can't speak well. Please call for help." to the room.
- What Lena would think: "I didn't mean to call for help. Everyone heard it." That is a trust problem, not just a wrong button.
- Fix: keep Emergency reachable but not in the auto cycle's first positions. Either require a second press (confirm: "Emergency. Press again to say it.") or take it out of auto scanning and give it its own press pattern (for example two quick presses). Keep the one-press path only for step scanning mode, where the person moves to it on purpose.

### [Major] Scanning is too slow to reach the replies
- Screen: main conversation screen, all turns. Times above: Replies group 6.0-7.1 s, Quick lines 2.2 s, floor line 4.4 s, Menu 3.3 s.
- What happened: the scan order is Emergency, Quick lines, Type a reply, Menu, Replies. The reply is the last group, so Lena waits about 6-7 s for her answer on every turn at the default 1.5 s speed. The friend's question is already on screen when she has to start.
- What Lena would think: "By the time I get to my answer, the conversation has moved on." Her speed is the sole way she talks; each turn costs her 7+ s before she speaks.
- Fix: put the replies first in the scan order (the question is about the reply), keep Emergency and Stop at the end or behind a confirm, and let the switch skip a whole group ("Replies" first, then in-group choices). Offer a faster default for switch users once they have set a speed. Tell the scan order in the profile setup so the user can pick it.

### [Major] Stop during speech could not be tested
- Screen: conversation, after a reply. shots/02-lena-switch/06-stop-check.png.
- What happened: the test kit's speech stub ends after about 30 ms, so the Stop control never showed on the bar during the window (statuses: "Replies > Emergency"). I could not confirm that Stop appears and works while a line is speaking, which the story needs ("she needs to stop the voice mid-sentence").
- What Lena would think: unknown from this run. This is a gap in the test, not a confirmed defect. The emergency card's Stop not being reached (blocker above) is a confirmed problem.
- Fix: rerun with real speech (or a longer stub) to check Stop on the bar. Make sure Stop appears in the scan cycle while anything is speaking, not only on the bar.

### [Minor] Scan labels are group names a person may not understand
- Screen: switch bar at the bottom, shots/02-lena-switch/04-reply-selected.png and 07-menu-open.png.
- What happened: the bar says "Replies", "Emergency", "Quick lines", "Type a reply", "Menu". Opening the menu, the bar then says "Lena" for the profile button, and "Menu" for the region.
- What Lena would think: "Quick lines? Is that the floor lines? Why does the menu button say my name?"
- Fix: use the story's words: "Floor lines" (the copy in the app's Wait line is "Wait, I have more."), "Profile and menu" for the profile button, and say what the button does, not whose name is on it.

### [Minor] Upload could not be done by switch
- Screen: Read a letter or form, not reached. The file was set by the tester with setInputFiles, which a switch user cannot do.
- Fix: once the menu is reachable, check that the file picker can be opened from the switch bar (the picker is a native control, so an in-app "Choose a file" button that the scan can reach is the usual fix).

## What worked well
- The switch bar is big (the Select button is about 140x100 px at tablet size), and it always names where the highlight is.
- The first reply took 2 presses and the speech ran straight away: "Sure, sounds good." was said once and nothing extra was spoken.
- The floor line "Wait, I have more." is in the scan and speaks in 2 presses.
- Emergency is one press, and the message is clear and short: "I need help. I can't speak well. Please call for help."
- The reply, floor and emergency screens are plain and legible at tablet size; the replies are large and easy to pick out.

## Notes on method
- Tablet preset (820x1180) only, as the task asked. Small-phone and dark mode were not run.
- Replies come from the local model; the first run gave "Sure, love games." and later runs gave "Sure, sounds good." Wording varies.
- Speech is stubbed in the kit (ends in about 30 ms), so Stop during speech could not be judged.
- The rest of Story B (upload, plain-language summary, three approvals) was not run because the menu could not be reached by switch.
- Scratch probe files used to find the menu problem were deleted; the final run is in shots/02-lena-switch/run.json.
