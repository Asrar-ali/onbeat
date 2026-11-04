# Walkthrough 04-priya-first-use: Priya, first use at a family dinner

## Summary
Priya can get to talking in one pass: name only, four skips, then a tap on a reply. The first spoken reply came at 6.8 s from page load (scripted taps, so a real first-timer will be slower because they must read each screen). But the replies to her mum's yes/no question are useless ("One moment, let me type that.", "Not sure."), and the first one gets spoken as if it were her answer. "Ha!" is off-screen on first view, and on a 320x640 phone the Speak and Words controls sit below the fold.
**Verdict: Usable with friction.**

## Steps
Taps/presses count the real taps; "Seconds" is the step's measured duration by script (from steps.json). Scripted taps don't include reading time.

| Step | Taps/presses | Seconds | Screenshot |
|---|---|---|---|
| Page load to conversation screen (incl. 5 setup screens, Finish, energy Skip) | 7 (name + Next, Next, Skip, Next, Finish, energy Skip) | 3.4 from t0 | `shots/04-priya-first-use/01-setup-name-filled-about.png` … `04-conversation-ready.png` |
| "They said" + question "Are you in pain? Do you want soup?" | 2 (They said, Add) + typing | 0.1 | `shots/04-priya-first-use/05-they-said-added-waiting.png` |
| Wait for replies | 0 | 1.8 | `shots/04-priya-first-use/06-replies.png` |
| First spoken reply ("One moment, let me type that.") | 1 | 0.4 (6.8 s from t0) | `shots/04-priya-first-use/07-after-first-reply.png` |
| Tap "Ha!" | 1 (needs sideways scroll on first view) | 0.4 | `shots/04-priya-first-use/08-after-ha.png` |
| Tap "Wait, I have more." | 1 | 0.3 | `shots/04-priya-first-use/09-after-wait.png` |
| Type longer answer and Speak | 2 (tap box + Speak) + typing | 0.4 | `shots/04-priya-first-use/10-after-typed.png` |

Small-phone 320x640 (main screen): `shots/04-priya-small-phone-light/01-conversation-small-phone-light.png`
Dark mode (390x844): `shots/04-priya-phone-dark/01-conversation-phone-dark.png`

## Findings

### [Major] Replies to a yes/no question are stall lines, and the first one is spoken as her answer
Screen: conversation after "They said" (`shots/04-priya-first-use/06-replies.png`, `07-after-first-reply.png`).
What happened: for "Are you in pain? Do you want soup?" the replies were "1 One moment, let me type that." and "2 Not sure." Tapping 1 spoke "One moment, let me type that." to the room. Same result in the dark and 320 runs.
What she would think: "That isn't what I meant. Mum now thinks I'm stalling." She may stop and point.
Fix: for yes/no questions, put direct answers first ("Yes", "No", "Yes, soup please", "No pain"). Keep stall lines ("One moment…") out of the numbered reply list; they belong in the floor bar only.

### [Major] "Ha!" and "Wait, I have more." are not visible on first view
Screen: floor bar above "Type a reply" (`shots/04-priya-first-use/04-conversation-ready.png`, `07-after-first-reply.png`).
What happened: the floor bar shows "Please wait, I'm typing." and "Mm-hmm.", then a clipped third chip. "Ha!" needs a sideways swipe on a phone. The story's one-tap laugh is not one tap for someone who has not discovered the strip.
Fix: put "Ha!" first (or 2 chips per row with a wrap), and show the strip's overflow more clearly.

### [Major] On 320x640 the Speak and Words controls are below the fold
Screen: small-phone conversation (`shots/04-priya-small-phone-light/01-conversation-small-phone-light.png`).
What happened: the composer row is cut at the bottom edge, Speak runs to y 664 on a 640 screen, and Words starts at y 676. She has to scroll to find Speak.
Fix: pin the composer and Speak to the bottom of the viewport and let the reply list scroll above it. Cut the top notice to one line on small phones.

### [Minor] The first screen stacks an energy question and a notes notice above the replies
Screen: conversation right after setup (`shots/04-priya-first-use/04-conversation-ready.png`).
What happened: "How is your energy today?" with four buttons and a "You can add or change notes" card fill the top of the screen before any reply. She has to dismiss both before anything useful is visible. The story says she should never have to set anything up.
Fix: don't ask the energy question on the first session; show it after the first spoken reply, and collapse the notes notice by default.

### [Minor] Emergency is an unlabelled orange icon between the logo and the menu
Screen: top bar of the conversation (`shots/04-priya-first-use/04-conversation-ready.png`).
What happened: a 48 px orange alarm icon sits between the brand and the menu button with no text. A first-timer can't tell what it does, and it is next to the menu button. I did not press it.
Fix: give it a visible text label ("Emergency") or move it into the menu, and keep it away from the menu tap target.

### [Minor] Context chips are truncated on phone
Screen: top-left chips (`shots/04-priya-first-use/04-conversation-ready.png`).
What happened: "No place · Someone new" shows as "N… · Som…". The meaning is lost.
Fix: show the chip as an icon with a short word that fits, or give it a second line.

### [Minor] Dark mode: low-contrast number chips and the Ready pill
Screen: dark conversation (`shots/04-priya-phone-dark/01-conversation-phone-dark.png`).
What happened: the reply number chip is dark on a dark card and the "Ready" pill blends into the card. Readable but weaker than light mode.
Fix: raise contrast on the number chip and the status pill in dark mode.

## What worked well
- Only the name is required. "Skip" is on the abilities and voice steps, and the people/places step can be finished empty.
- No account, payment, or sign-in is asked for anywhere on the path.
- The conversation screen is reached in about 3.4 s (scripted); the first reply in about 6.8 s, well inside the ~60 s budget.
- Light and dark modes look consistent; the reply cards and the Speak button are large and clear on phone.

## Notes on the run
- The replies come from a local model and vary by run; this is one scripted run plus two variant runs.
- Scripts: `docs/ux/walkthroughs/04-priya-first-use.mjs` (main) and `docs/ux/walkthroughs/04-priya-first-use-variants.mjs` (small-phone and dark).
- Stale exploration screenshots were removed from the shots folder before the final run.
