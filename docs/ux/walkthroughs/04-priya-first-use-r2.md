# Walkthrough 04-priya-first-use-r2: Priya, first use at a family dinner (round 2)

## Summary
Priya can talk within about a minute from a cold start. Setup is five taps after typing her name, with no energy question, no account, and no abilities forced on her. A scripted first-timer path spoke the first line at 7.8 s on a 390x844 phone and 9.1 s on a 320x640 phone; a real first-timer will add reading time. "Ha!" is now on the first screen without a swipe, and Speak is on screen at 320x640. But the replies to mum's yes/no question are still a stall line ("One moment, let me type that."), and mum's question itself is hidden under the "You can add or change notes" card, so Priya cannot see what she is answering.
**Verdict: Usable with friction.** (Round 1: Usable with friction.)

## Steps
Taps/presses count real taps; typing is not counted. "Seconds" is the scripted time from T0, where T0 is taken before `start()` (includes browser launch of about 0.3 s). Scripted taps do not include reading time. Replies come from a local model and vary by run.

| Step | Taps/presses | Seconds (390x844 / 320x640) | Screenshot (phone run; small-phone run in `shots/04-priya-first-use-r2-small/`) |
|---|---|---|---|
| Page loaded, name typed, Next | 1 | 0.4 / 0.3 | `shots/04-priya-first-use-r2/01-setup-after-name.png` |
| Skip "about you", abilities ("How do you use your phone"), voice, people and places, Finish | 4 (Next, Skip, Next, Finish) | 4.2 total / 4.2 total | `02-setup-screen-1.png` to `05-setup-screen-4.png` |
| Conversation screen reached (no energy question) | 0 | 4.2 | `06-conversation-ready.png` |
| "They said" + "Are you in pain? Do you want soup?" | 2 (They said, Add) | 0.8 / 0.8 | `07-they-said-waiting.png` |
| Wait for replies | 0 | 2.0 / 7.5 (model) | `08-replies.png` |
| Pick reply 1 ("One moment, let me type that.") | 1 | 7.8 / 9.1 from T0 | `09-after-first-reply.png` |
| Tap "Ha!" | 1 (no swipe needed) | 8.9 / 10.1 | `10-after-ha.png` |
| Tap "Wait, I have more." | 1 | 13.8 / 15.0 | `11-after-wait.png` |
| Tap box, type a longer answer, Speak | 2 (box, Speak) | 13.8 / 15.0 | `12-after-typed.png` |

Layout checks from the DOM (both runs):
- 390x844: Ha! at y 530–574 and Speak at y 668–724, both on screen. Emergency at y 12–60. No horizontal scroll.
- 320x640: Ha! at y 538–582 and Speak at y 568–624, both on screen. Words button is cut at the bottom edge in the screenshot. No horizontal scroll (document width 305).

## Round 1 findings — fixed?

| Round 1 finding | Status | Evidence |
|---|---|---|
| [Major] Yes/no question gets stall lines, and the first one is spoken as her answer | **Not fixed.** Replies were again only "1 One moment, let me type that." and it was spoken as her answer. No direct "Yes" or "No" was offered. | `08-replies.png`, `09-after-first-reply.png`; 320 run `shots/04-priya-first-use-r2-small/08-replies.png` |
| [Major] "Ha!" and "Wait, I have more." not visible on first view | **Fixed.** "Ha!" is the third chip on the first row at 390 and reachable without a swipe. At 320 it is on the second row, fully visible. | `06-conversation-ready.png`; `shots/04-priya-first-use-r2-small/12-after-typed.png` |
| [Major] On 320x640 Speak and Words are below the fold | **Partly fixed.** Speak is now on screen (y 568–624 of 640). Words is still cut at the bottom edge. | `shots/04-priya-first-use-r2-small/12-after-typed.png` |
| [Minor] Energy question and notes notice stack above the replies | **Partly fixed.** The energy question no longer appears on the first session. The notes notice still fills the top third at 390 and about a quarter of the screen at 320. | `06-conversation-ready.png` |
| [Minor] Emergency is an unlabelled orange icon | **Partly fixed.** At 390 it now reads "Emergency". At 320 the label is gone and only the bell shows. | `06-conversation-ready.png`; `shots/04-priya-first-use-r2-small/06-conversation-ready.png` |
| [Minor] Context chips truncated ("N… · Som…") | **Partly fixed.** At 390 the chips wrap ("No place set", "Someone new"). At 320 they are still cut ("No pl…", "Som eo…"). | `06-conversation-ready.png`; `shots/04-priya-first-use-r2-small/06-conversation-ready.png` |
| [Minor] Dark mode: low-contrast number chip and Ready pill | **Can't check this round.** The round-2 script runs light mode only. | (round-1 shot `shots/04-priya-phone-dark/01-conversation-phone-dark.png`) |

## Findings

### [Major] Mum's question is hidden under the notes notice
Screen: conversation right after "They said" (`shots/04-priya-first-use-r2/07-they-said-waiting.png`, 390x844).
What happened: the question "Are you in pain? Do you want soup?" is in the thread, but the "You can add or change notes any time from your profile menu" card covers it. The DOM puts the question at y 227–293 and the notice card at y 165–280. The screenshot shows only the notice and "Thinking…" with no question visible. Priya would be picking answers to a question she cannot read on screen.
What she would think: "What did Mum ask? I can't see it." She would have to scroll, or she would give up and point.
Fix: take the notes notice out of the thread's space on the first session (show it after the first spoken line, or as a one-line strip above the Floor bar that does not cover the thread). The thread should scroll so the newest line sits above the reply tray and is never under a card. Acceptance: at 390x844 and 320x640, after "They said", the partner line is visible without scrolling and not under any card.

### [Major] Still: the yes/no question gets a stall line as the only reply (carried from round 1, not fixed)
Screen: `shots/04-priya-first-use-r2/08-replies.png` and `09-after-first-reply.png`.
What happened: the model returned one reply, "One moment, let me type that.", for the yes/no question. Tapping it spoke that line to the family. This was the same in the 320 run.
What she would think: "That's not an answer. Mum thinks I'm stalling."
Fix: as in round 1. For yes/no questions, offer direct answers first ("Yes", "No", "Yes, soup please"). Keep stall lines out of the numbered replies and in the floor bar only. Also: never return a single reply; if the model gives fewer than two real answers, add "Yes", "No" and "Not sure." from a fixed list.

### [Minor] At 320x640 the Emergency label disappears and the context chips are cut again
Screen: `shots/04-priya-first-use-r2-small/06-conversation-ready.png` and `08-replies.png`.
What happened: at 390 "Emergency" has a label; at 320 it is only the orange bell. The chips read "No pl… / Som eo…" at 320.
What she would think: "What is that orange bell? And what place is set?" The meaning is lost on the smallest phone.
Fix: at 320 keep the "Emergency" text, even if the brand word is dropped. Let the chips wrap to two lines at every width instead of cutting them.

### [Minor] At 320x640 Words is cut at the bottom edge
Screen: `shots/04-priya-first-use-r2-small/12-after-typed.png`.
What happened: Speak is now visible, but the Words button sits at the bottom edge and is partly cut off. She would need to scroll for it.
Fix: give the composer a fixed bottom area with safe-area padding so Words and Speak are both visible; let the reply list scroll above.

### [Minor] Composer placeholder cut off
Screen: `06-conversation-ready.png` (390) and the 320 shot.
What happened: "Type or pick…" shows as "Type or pick" at 390 and "Type or" at 320. It does not say what the box is for.
Fix: a shorter placeholder that fits, such as "Type to say it", or put the label above the box as "Type a reply" (already there) and drop the placeholder.

### [Minor] "Ready when you are" text is cut under the reply tray
Screen: `shots/04-priya-first-use-r2/06-conversation-ready.png`.
What happened: the line "Press Listen and their words will show up here in large text. You can" is cut off by the reply tray. The sentence is unfinished on screen.
Fix: move the empty-state text up, or make the tray start below it on first session.

## What worked well
- Only the name is required. Setup is five taps after the name, with no energy question on the first session, and every skippable step has a Skip.
- No account, payment, or sign-in is asked for on the path.
- "Ha!" is on the first screen without a swipe, at both sizes. Speak is on screen at 320x640.
- The replies changed after Priya's typed line and gave usable answers to the question: "Thanks, I'll have soup.", "I appreciate the offer.", "Not sure." (`12-after-typed.png`). Replies vary by run, so this is one sample.
- Chips at 390 no longer truncate; the Emergency button now says what it is at 390.

## Notes on the run
- Script: `docs/ux/walkthroughs/04-priya-first-use-r2.mjs` (run `phone` or `small-phone` as the argument). It clicks through first-run by hand, screen by screen, without `setupProfile`.
- Shots: `docs/ux/walkthroughs/shots/04-priya-first-use-r2/` (390x844) and `docs/ux/walkthroughs/shots/04-priya-first-use-r2-small/` (320x640).
- The question's position came from a one-off DOM check on the phone (same first-run path, then "They said"); its results are quoted in the first finding. The check script lives in the session scratchpad, not in the repo.
- Dark mode was not re-run this round.
- The replies came from a shared local model. The first sample gave one reply; a rerun may give different wording.
