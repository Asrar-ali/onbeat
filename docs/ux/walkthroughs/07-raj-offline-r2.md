# Walkthrough 07 (round 2): Raj, bad day, no network

Script: `docs/ux/walkthroughs/07-raj-offline-r2.mjs`. Phone 390x844, plus 320x640 and dark on the main screen. Shots: `docs/ux/walkthroughs/shots/07-raj-offline-r2/`.
Setup: Raj profile online, script "Tell Maria I am tired" (2 steps), quick phrase "tired", 15 s wait, reload (service worker controlling page: true). Lazy screens (Scripts, Ask) were opened once online to warm their chunks. Then `context.setOffline(true)` and reload. Run in a browser tab, not an installed app, same as round 1.
Not clicked: "Call 911" (a tel: link). Not followed.

## Summary
- Raj can do the story offline: the app reopens, the saved script runs both steps, and the Emergency check opens and closes.
- Round-1 fixes that landed: the offline notice on the main screen, Ask OnBeat now says "You're offline" and no longer sticks on a spinner, Stop is now "Stop speaking" with a labelled "Close emergency card", and "Check your emergency message" exists in Settings with plain copy.
- Still open: the Emergency message is spoken as soon as the card opens, before Raj presses anything. This is the main trust problem for a check he only wanted to run.
- Verdict: **Usable with friction.** The network-dependent part now fails in plain words. The emergency check is usable, but it speaks without being asked.

## Steps

Taps are presses from the script's own counter (helper presses like opening Settings are counted as one each). Seconds are the script's timings, not a human's.

| Step | Taps | Seconds | Screenshot |
|---|---|---|---|
| Online: save script "Tell Maria I am tired" | 8 | 0.4 | 02-online-script-saved.png |
| Online: add quick phrase "tired" | 3 | 0.1 | 03-online-quick-phrase-added.png |
| Online: wait ~15 s for cache, warm lazy screens, reload | 0 | 24.7 | 04-online-after-cache.png |
| Offline: reload app, conversation shows | 0 | 0.1 | 05-offline-app-opened.png |
| Offline: open Scripts (Raj menu, Scripts) | 2 | 0.3 | 06-offline-scripts-list.png |
| Offline: Run script | 1 | 0.0 | 07-offline-script-step-1.png |
| Offline: Say it (step 1, spoken "I am tired.") | 1 | 0.0 | 08-offline-script-step-2.png |
| Offline: Say it (step 2, spoken "I need to rest now.") | 1 | 0.0 | 09-offline-script-finished.png |
| Offline: open Emergency (speaks "I need help...") | 1 | 0.8 | 10-offline-emergency-card.png |
| Offline: Stop speaking | 1 | 0.6 | 11-offline-after-stop-speaking.png |
| Offline: Close emergency card | 1 | 0.5 | 12-offline-emergency-closed.png |
| Offline: open Ask OnBeat (Raj menu, Ask OnBeat) | 2 | 4.3 | 13-offline-ask-onbeat.png |
| Offline: Settings, Check your emergency message | 2 | 1.4 | 14-offline-settings-emergency-check.png |

Story path offline (open to script done): 5 presses. Emergency check and close: 3 presses. Whole run including online setup: 23 counted presses.

Other screens: 15 (after settings check closed), 16 (offline main 320x640), 17 (offline main dark).

## Round 1 findings: fixed?

| Round-1 finding | Status | Evidence |
|---|---|---|
| [Major] Ask OnBeat offline gives a generic error and a stuck heading | **Fixed** | 13-offline-ask-onbeat.png: "You're offline. Ask OnBeat needs the internet. Your scripts, words and Emergency still work." with Back. No spinner. |
| [Major] Emergency speaks aloud as soon as it opens | **Not fixed** | 10-offline-emergency-card.png. The spoken list gained "I need help. I can't speak well. Please call for help." after the card opened, with no further press. Settings check (14) speaks once and says so in its copy. |
| [Major] Stop does not close the Emergency card | **Fixed** (by relabel) | 10 and 11: the first button is now "Stop speaking", "Close" is a labelled button beside it, and "Close emergency card" is on the X. Stop stops speech and leaves the card open, as intended. |
| [Major] Nothing on the main screen says the device is offline | **Fixed** | 05-offline-app-opened.png: "No internet. Scripts, words and Emergency still work." under the top bar. |
| [Minor] Floor bar truncates place and person | **Partly** | At 390 wide: "No place set" and "Someone new" now wrap in full (05). At 320 wide (16): "No pl..." and "Som eo..." still truncate. |
| [Minor] "Call 911" is a direct tel: link with no confirm | **Not fixed** | Not clicked. The card still shows "Call 911" as the bottom button with no confirm line. |

## New findings

### [Major] Emergency message is spoken on open, before any press
- Screen: Emergency card, `shots/07-raj-offline-r2/10-offline-emergency-card.png`. (Same as round 1; kept as Major because it is still there.)
- What happened: opening the card with the Emergency pill spoke "I need help. I can't speak well. Please call for help." The script heard it within 0.8 s with no further press.
- What Raj would think: he opened the card to check the message and the phone spoke a call for help in front of his wife. He would stop trusting the button.
- Fix: do not speak on open. Make "Say it" (or "Speak") the primary action and show the Settings-style line "Says it out loud once. It does not call anyone." on the card too.

### [Minor] Floor lines are below the fold at 320 x 640, offline
- Screen: `shots/07-raj-offline-r2/16-offline-main-small-phone-320x640.png`.
- What happened: the replies area and the floor lines sit under the composer; "Please wait, I'm typing." and the other floor lines are cut off at the bottom edge and need a scroll to reach.
- What Raj would think: the quick lines he might want ("Mm-hmm.", "Ha!") are cut off when he has the least energy.
- Fix: make the floor bar wrap to two rows at 320, or move it above the composer, and keep the composer padded from the bottom edge.

### [Minor] Floor bar chips still truncate at 320 wide
- Screen: `shots/07-raj-offline-r2/16-offline-main-small-phone-320x640.png` ("No pl..." / "Som eo...").
- Fix: as the round-1 fix: two lines with no truncation, or "No place" and the person's name in full.

### [Minor] Emergency "Stop speaking" is not confirmed on screen
- Screen: `shots/07-raj-offline-r2/11-offline-after-stop-speaking.png`.
- What happened: after Stop speaking the card stays open with the same text and buttons. Nothing says the speech has stopped. Speech is stubbed in this kit, so I could not hear it.
- Fix: after Stop, show "Stopped." for a moment, or change "Stop speaking" to "Say it again" so the state is visible.

### Can't check
- Installed-app offline: this run used a browser tab, as in round 1. The story says "installed", so the installed PWA still needs a real-device check.
- Real speech: speech is stubbed, so Stop and the emergency speech were checked by their state on screen and the spoken log only.

## What worked well
- The app reopened offline with the service worker controlling the page, and the saved script ran in three presses, with both lines spoken.
- The offline notice reads plainly and names what still works: "No internet. Scripts, words and Emergency still work."
- Ask OnBeat now fails with a plain sentence and a Back button, not a stuck spinner.
- "Check your emergency message" in Settings works offline and says it "does not open the card or call anyone".
- Dark mode on the main screen keeps the chips and offline notice readable.
- The Close button on the Emergency card is labelled and easy to find at 390 wide.

## Verdict
**Usable with friction.** Counts: Blocker 0, Major 1 (carried from round 1, still open), Minor 3 (one carried and partly fixed, two new).
Top 3 findings: (1) Emergency speaks on open. (2) Floor lines cut off at 320 wide, offline. (3) Stop speaking gives no visible confirmation.
