# Walkthrough 05 round 2 — Maria, the physio, on the other phone (Partner view)

Story: `docs/ux/user-stories.md` section 5. Script: `docs/ux/walkthroughs/05-maria-partner-r2.mjs`.
Re-walk of `05-maria-partner.md` (round 1) on the current build. Two Playwright contexts at 390×844: Raj (his profile,
shares) and Maria (new context, no shared cookies or storage). Maria has never seen OnBeat. The run passed end to end.
Extra checks this round: a line Raj speaks while Off the record must not reach Maria; Maria's typed message must be
refused while sharing is paused.

## Summary

Maria can now tell who the page is for within a few seconds: the heading says "Raj is sharing this conversation with
you," and the pause and end states use plain words. Off-the-record speech never reached her page (checked on screen
and in the DOM 3 s after Raj spoke), and her message is refused with "Sharing is paused, so your message wasn't sent."
with the text kept in the box. Two things still hold her back: the "Your words" caption still reads from Raj's side,
and the "They are typing…" signal did not appear in this run (it did in round 1; not reproduced in two tries). Verdict:
**Usable with friction** (improved from round 1).

Not tested: the QR scan itself (no camera; Maria opened the link the QR encodes, copied from the "Link for their phone"
field). Live Maria page in dark mode was not captured (only the ended page in dark). Live page at 320×640 was captured.

## Steps

Taps/presses counted from the script's actions. Seconds from `shots/05-maria-partner-r2/steps.json`.

| Step | Taps/presses | Seconds | Screenshot |
|---|---|---|---|
| Raj: first-run setup (kit, not a user step) | ~8 | 2.3 | 01-raj-conversation-screen.png |
| Raj: More → Share on their phone → Start sharing | 3 | 1.0 | 02-raj-share-sheet-live.png |
| Maria: open the link and read the page | 0 (1 if she types the link) | 0.5 | m01-first-view.png |
| Raj: types a reply (not sent) | 1 (focus and type) | 0.8 | — |
| Maria: waits for "They are typing…" | 0 | 8.4 (timed out, not shown) | m02-typing-signal.png |
| Raj: speaks the line | 1 (Speak) | 1.0 | — |
| Maria: sees Raj's line under "What Raj says back" | 0 | 0.7 | m03-raj-line-arrives.png |
| Maria: live page at 320×640 | — | — | m04-live-small-phone.png |
| Maria: types "Show me where it hurts?" and sends | 2 (box, Send) | 0.5 | m05-maria-sent.png |
| Raj: sees her message | 0 | 1.2 | 03-raj-sees-maria-message.png |
| Raj: Where and who → Off the record on → Done | 3 | 0.7 | 04-raj-off-the-record-on.png |
| Maria: sees "Raj paused sharing" | 0 | 0.4 | m06-paused.png |
| Raj: speaks a line while Off the record | 1 (plus the sheet) | 3.1 | 05-raj-spoke-off-the-record.png |
| Maria: 3 s later, secret line checked on her page | 0 | 3.4 | m07-paused-after-raj-spoke.png |
| Maria: types "Can you check my leg while paused?" and presses Send | 2 | 3.4 | m08-maria-send-while-paused.png |
| Raj: her paused message did not arrive | 0 | 1.9 | 06-raj-after-maria-paused-send.png |
| Raj: Off the record off → Done | 3 | 0.4 | — |
| Raj: More → Sharing on their phone → Stop sharing | 3 | 0.9 | 07-raj-stopped.png |
| Maria: sees "This conversation has ended" | 0 | 0.4 | m09-ended.png |
| Maria: ended page, 320×640 | — | 0.4 | m10-ended-small-phone.png |
| Maria: ended page, dark | — | 0.4 | m11-ended-dark.png |

Checks written by the script:

- `secretOnMariaPage`: not present (Maria's page text, 3 s after Raj spoke the off-record line).
- `secretOnRajPage` and `secretSpoken`: the line was on Raj's page and spoken on his phone, so the leak check was not
  vacuous.
- `messageBoxWhilePaused`: box visible. `sentNoteWhilePaused`: no "Sent" note. `textStillInBoxAfterSend`: kept.
- `paused_msg_on_raj_page`: not on Raj's page.

## Round 1 findings — fixed?

| Round 1 finding | Severity | Status | Evidence |
|---|---|---|---|
| Page never says who is sharing or why | Major (M1) | **Fixed.** Heading "Raj is sharing this conversation with you." and "You can read what Raj says here, and type back below." appear above any captions. | m01-first-view.png |
| Labels speak from Raj's side ("you", "their replies"); bubbles on the wrong side | Major (M2) | **Partly.** "Their replies" is now "What Raj says back", and Raj's bubbles are on the left with Maria's on the right. But the captions block is still titled "Your words" with "What Raj's phone heard you say." From Maria's side, "your words" reads as hers. | m03-raj-line-arrives.png, m06-paused.png |
| Message box has no hint of who reads it | Minor | **Fixed.** "This shows on Raj's phone." under the box; "Sent to Raj." after sending. | m05-maria-sent.png |
| Pause and end pages: no reason, tips card still shown after end | Minor | **Fixed.** "Raj paused sharing. It starts again by itself." Tips card hidden on the ended page. | m06-paused.png, m09-ended.png |
| No trust line about the server | Minor | **Fixed.** Footer: "Your words, what you type and what Raj says pass through OnBeat's server while sharing is on. They are deleted when sharing stops." | m09-ended.png |

## New findings

### [Major] "They are typing…" did not appear for Maria
- Screen: Maria's live page, shots m02-typing-signal.png.
- What happened: Raj typed "Yes, it is stiff in the morning." without sending it. Maria's page showed nothing for 8.4 s.
  A second check (scratch script, not a walkthrough file) with real keystrokes and with `fill` also showed nothing, in
  10 and 6 samples. Round 1 saw the signal within about 0.4 s. I cannot tell from here whether this is a regression or
  a timing change in the test; I did not read the typing code path to decide.
- What she would think: "He is not writing anything." She would then wait or ask him, which is the thing the
  signal was meant to prevent.
- Fix: check the sender side (Raj's composer sends the typing state on keystroke or on input) and add a test with a
  real keystroke flow: Maria's page shows "They are typing…" within 1.5 s and drops it within about 5 s after the last
  keystroke. Until then, show a quiet "Raj is typing" line in the caption area.

### [Minor] Maria's box still accepts a message while sharing is paused
- Screen: m08-maria-send-while-paused.png.
- What happened: the box and Send stay active. Pressing Send shows "Sharing is paused, so your message wasn't sent."
  and keeps her text. The message is refused, not lost, but she only learns that after pressing Send.
- What she would think: "I typed it and it did not go. Did he see it?" That is the trust question the story asks us to
  avoid.
- Fix: while paused, show the box as read-only with the same reason ("Raj paused sharing. You can type again when he
  starts again.") and disable Send. Keep the typed text in the box.

### [Minor] Empty-state placeholders stay on the ended page
- Screen: m09-ended.png, m10-ended-small-phone.png, m11-ended-dark.png.
- What happened: after the conversation ends, the captions card still says "Your words appear here when you speak."
  and the replies area shows the bubbles with no heading for what was said. The placeholder reads as if more is coming.
- What she would think: "Is it still going?" The heading already says it has ended.
- Fix: on the ended page, drop the empty-state text from the captions card, or show "Nothing more will appear here."

### [Minor] Captions heading still reads as Maria's own words
- Screen: m01-first-view.png, m06-paused.png.
- What happened: "Your words" (the Round 1 M2 leftover above). See the "Partly" row.
- Fix: "Raj's words" with the subhead "What Raj's phone heard him say." Same change on the ended page.

## What worked well

- The sharing heading and the lines under it tell Maria what the page is for in the first screen, with no instructions from Raj.
- Off-record speech never reached her page. The check was not vacuous: the line was on Raj's page and spoken on his phone.
- Pause and end are plain: "Raj paused sharing. It starts again by itself." and "This conversation has ended. Thank you."
- Her refused message keeps her text and says why.
- Raj's line and her question are large and clear at 390 and 320 wide. Nothing overflows in the screenshots.
- The ended page drops the message box and the tips card, and the footer trust line is in place.
- Dark mode on the ended page keeps good contrast.

## Verdict

**Usable with friction.** Maria now understands the page and the pause and end states without help. The off-record
check passed and the paused send is refused. Still open: the captions heading reads from Raj's side (Partly), the
typing signal did not show in this run, and her box stays active while paused.

Report: `C:\Users\moham\Desktop\onbeat-wt\ux\docs\ux\walkthroughs\05-maria-partner-r2.md`
Shots: `C:\Users\moham\Desktop\onbeat-wt\ux\docs\ux\walkthroughs\shots\05-maria-partner-r2\`
Note: the shots folder also holds `*-failure.png` files and some `m0x-*` files from earlier attempts in this same run.
Use the files named above.
