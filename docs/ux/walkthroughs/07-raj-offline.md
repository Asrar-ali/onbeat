# Walkthrough 07: Raj, bad day, no network

Script: `docs/ux/walkthroughs/07-raj-offline.mjs`. Phone 390x844, plus 320x640 and dark checks on the main screen.
Online setup: Raj profile, script "Tell Maria I am tired" (2 steps), quick phrase "tired", then about 10 s wait for the service worker (it was controlling the page after the reload). Offline: `context.setOffline(true)`, then reload. Note: the story says "installed", so this ran in a browser tab, not an installed app.

## Summary
- The app opens offline and the saved script runs fully offline: both steps were spoken. The Emergency card opens offline and "Call 911" is present.
- Problems: Emergency speaks aloud as soon as it opens; Stop does not close the card; Ask OnBeat offline shows "Something went wrong" and a stuck "Opening Ask OnBeat..." heading; nothing on the main screen says the device is offline.
- Verdict: **Usable with friction.** Raj can tell Maria he is tired offline. The Emergency check works but is hard to cancel cleanly, and the network-dependent feature fails in the wrong way.

## Steps
Taps are presses from the script's own counter. Seconds are the script's timings, not a human's. Setup (`setupProfile`) is not counted.

| Step | Taps | Seconds | Screenshot |
|---|---|---|---|
| Online: save script "Tell Maria I am tired" | 8 | 0.4 | 02-online-script-saved.png |
| Online: add quick phrase "tired" | 3 | 0.1 | 03-online-quick-phrase-added.png |
| Online: wait for service worker cache (10 s + reload) | 0 | 13.1 | 04-online-after-cache.png |
| Offline: reload app, conversation shows | 0 | 0.1 | 05-offline-app-opened.png |
| Offline: open Scripts (Raj menu, Scripts) | 2 | 0.3 | 06-offline-scripts-list.png |
| Offline: Run script | 1 | 0.0 | 07-offline-script-step-1.png |
| Offline: Say it (step 1, spoken "I am tired.") | 1 | 0.0 | 07-offline-script-step-1.png |
| Offline: Say it (step 2, spoken "I need to rest now.") | 1 | 0.0 | 08-offline-script-step-2.png |
| Offline: open Emergency (speaks "I need help...") | 1 | 0.0 | 10-offline-emergency-card.png |
| Offline: press Stop | 1 | 0.5 | 11-offline-after-stop.png |
| Offline: close with X ("Close emergency card") | 1 | 0.6 | 12-offline-emergency-closed.png |
| Offline: Ask OnBeat (via Raj menu) | 2 | 4.3 | 13-offline-ask-onbeat.png |

Story path (offline, open to script done): 5 taps. Emergency check and cancel: 3 taps. Whole run including online setup: 21 taps.

Other screens checked: 16 offline main at 320x640 (`14-offline-main-small-phone-320x640.png`), 15 offline main dark (`15-offline-main-dark.png`).

## Findings

### [Major] Ask OnBeat offline gives a generic error and a stuck heading
- Screen: Ask OnBeat, `shots/07-raj-offline/13-offline-ask-onbeat.png`.
- What happened: after 4 s the screen shows "Something went wrong. Your conversation is safe." with "Try again", and under it a large "Opening Ask OnBeat..." that never changes. The app never says that the network is down.
- What Raj would think: "Is it broken? Did I break it?" He may keep pressing Try again, or give up and point.
- Fix: when offline, show "You're offline. Ask OnBeat needs internet. Your scripts and words still work." Use no spinner. Hide or dim the Ask entry while offline.

### [Major] Emergency speaks aloud as soon as it opens
- Screen: Emergency card, `shots/07-raj-offline/10-offline-emergency-card.png`.
- What happened: opening the card spoke "I need help. I can't speak well. Please call for help." with no extra press. Raj only wanted to check that it works.
- What Raj would think: he is trying a check and the phone says "please call for help" out loud, in front of his wife. The worst case is a surprise call-for-help.
- Fix: do not speak on open. Show "Say it" as the primary action, with a line such as "Check only: tap Say it to hear it." Add a clear "Test" mode if a check is wanted.

### [Major] Stop does not close the Emergency card
- Screen: `shots/07-raj-offline/11-offline-after-stop.png`.
- What happened: pressing "Stop" left the card open. The only way out was the small X at top right, labelled "Close emergency card" in the accessibility tree. I did not check whether Stop silences speech.
- What Raj would think: "Stop" next to "Say it again" reads as stop the emergency, so he may be unsure whether he has cancelled.
- Fix: rename "Stop" to "Stop speaking" (if that is what it does), or make "Close" a visible labelled button ("Cancel, close this") beside Say it again.

### [Major] Nothing on the main screen says the device is offline
- Screen: `shots/07-raj-offline/05-offline-app-opened.png`.
- What happened: the conversation opened with no offline notice. The Replies panel says "Waiting" indefinitely, and the "Listen" control's captions download needs a network, which the app does not explain offline.
- Fix: a short line near the top: "No internet. Scripts, words and Emergency still work." Show it while `navigator.onLine` is false.

### [Minor] The floor bar truncates place and person
- Screen: `shots/07-raj-offline/05-offline-app-opened.png` (390 wide) and `14-offline-main-small-phone-320x640.png` (320 wide).
- What happened: "No place" and "Someone new" show as "N... · Som..." (and "N · S." at 320).
- What Raj would think: he cannot tell whom he is talking to, which matters on a bad day.
- Fix: allow two lines, or shorten to "Home" / "Maria" when set, and use an icon for the rest.

### [Minor] "Call 911" is a direct tel: link with no confirm
- Screen: Emergency card. "Call 911" is an `<a href="tel:911">`. I read the href only and did not follow it, as required.
- Fix (optional): a confirm line before the tel link, "This calls 911", so a tap is not a surprise.

## What worked well
- The app opened offline on the first reload, with the service worker in control.
- The saved script ran offline in three presses, one step at a time, with "1 of 2" and "2 of 2" shown.
- Scripts and the profile menu worked offline.
- Dark mode and the 320-wide main screen remain readable; the "Mm-hmm." row scrolls at the edge.
