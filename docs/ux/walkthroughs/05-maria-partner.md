# Walkthrough 05 — Maria, the physio, on the other phone (Partner view)

Story: `docs/ux/user-stories.md` section 5. Script: `docs/ux/walkthroughs/05-maria-partner.mjs`.
Two Playwright contexts at 390×844: Raj (his profile, shares) and Maria (new context, no shared cookies or storage).
Maria was judged as someone who has never seen OnBeat. The run passed end to end.

## Summary

Maria could follow the page, but only partly on her own. The page reaches the right states: Raj's words arrive in about
0.4 s, "They are typing…" shows, her message sends and shows "Sent.", "Sharing is paused" and "This conversation has
ended" both appear, and nothing asks her to install or sign up. But her first screen never says who is sharing or what
the page is for, and the labels use Raj's point of view ("What the app heard **you** say", "**Their** replies"), so she
must guess who "you" and "they" are. Verdict: **Usable with friction**.

Not tested: the QR code scan itself (no camera in the harness; Maria opened the same link that the QR code encodes,
copied from the "Link for their phone" field). Also not verified: whether her send is refused while paused, and that
Raj's off-the-record lines never reach her page (Raj did not speak while paused).

## Steps

Taps/presses are counted from the script's actions. Seconds are from `steps.json`.

| Step | Taps/presses | Seconds | Screenshot |
|---|---|---|---|
| Raj: first-run setup (kit, not timed as a user step) | ~8 | 1.3 | shots/05-maria-partner/01-raj-conversation-screen.png |
| Raj: More → Share on their phone → Start sharing | 3 | 0.9 | shots/05-maria-partner/02-raj-share-sheet-live.png |
| Maria: open the link (scan in real life) and read the page | 0 (1 if she types the link) | 0.5 | shots/05-maria-partner/m01-first-view.png |
| Raj: starts typing a reply | 1 (focus and type) | 0.8 | — |
| Maria: sees "They are typing…" | 0 | 0.4 | shots/05-maria-partner/m02-typing-signal.png |
| Raj: speaks the line | 1 (Speak, with the kit's retry) | 4.4 | — |
| Maria: sees Raj's line in "Their replies" | 0 | 0.4 | shots/05-maria-partner/m03-raj-line-arrives.png |
| Maria: types "Show me where it hurts?" and sends | 2 (box, Send) | 0.4 | shots/05-maria-partner/m04-maria-sent.png |
| Raj: sees her message | 0 | 1.1 | shots/05-maria-partner/03-raj-sees-maria-message.png |
| Raj: Where and who → Off the record on → Done | 3 | 0.7 | shots/05-maria-partner/04-raj-off-the-record-on.png |
| Maria: sees "Sharing is paused" | 0 | 0.4 | shots/05-maria-partner/m05-paused.png |
| Raj: Off the record off (same path, uncheck) | 3 | 0.3 | — |
| Raj: More → Sharing on their phone → Stop sharing | 3 | 0.9 | shots/05-maria-partner/05-raj-stopped.png |
| Maria: sees "This conversation has ended" | 0 | 0.3 | shots/05-maria-partner/m06-ended.png |
| Maria: ended page, small phone 320×640 | — | 0.4 | shots/05-maria-partner/m07-ended-small-phone.png |
| Maria: ended page, dark mode | — | 0.4 | shots/05-maria-partner/m08-ended-dark.png |

Note: the live Maria screens at 320×640 and in dark mode were not captured, only the ended screen. The ended screen was
checked at both sizes; the live screen was checked only at 390 wide.

## Findings

### [Major] Maria's first screen does not say who is sharing or why
- Screen: first view of the partner page, shots/05-maria-partner/m01-first-view.png
- What happened: the page shows "OnBeat" in small grey text, the heading "Live conversation", and then empty captions
  and replies. Raj's name appears nowhere. Nothing says Raj is sharing this conversation with her, or that her phone
  shows what he says.
- What she would think: "Live conversation with whom? What am I supposed to do?" She would have to ask Raj, which is
  the thing the story says she should not need.
- Fix: add one line under the heading from the sharer's chosen name, e.g. "Raj is sharing this conversation with you.
  You can see what he says, and type to him below." Show it before any captions. The partner name is already in the
  profile, so the room needs to carry it.

### [Major] Labels speak from Raj's side, so "you" and "their" point at the wrong person
- Screen: first view and live view, shots/05-maria-partner/m01-first-view.png, m03-raj-line-arrives.png
- What happened: "Captions — What the app heard you say." and "Their replies" with the placeholder "Their replies
  appear here." From Maria's side, "you" reads as herself and "their" as someone else, yet the captions are Raj's
  speech and the bubbles are his replies. The dark bubbles also sit on the right, as if they were her own messages.
- What she would think: "Did the app hear me? Whose replies are these?" That is a real risk for a person whose
  working memory is tired by a long visit.
- Fix: say whose words these are. "Raj's words (captions)" with "What Raj said, as the app heard it." and "What Raj
  said" in place of "Their replies". Place Raj's bubbles on the left and her own message on the right, or label them.

### [Minor] The message box has no hint of who reads it or what happens next
- Screen: m01-first-view.png and m04-maria-sent.png
- What happened: "Type it to me" → "Your message" → an empty box → "Send". Nothing says Raj will see it on his phone,
  or that it may take a moment. The "Sent." note appears next to Send and then stays.
- What she would think: "Did it go to him? Will he see it now?" The "Sent." note answers the first question but not
  the second.
- Fix: a short hint under the box: "Raj sees this on his phone." Keep "Sent." and make it say "Sent to Raj."

### [Minor] Pause and end pages leave noise on screen
- Screens: m05-paused.png (paused) and m06-ended.png (ended)
- What happened: "Sharing is paused" appears as a bold heading with no reason and no note about what happens to what she
  types. When the conversation has ended, the "Tips for talking with them" card is still shown below the lines, but it
  is for talking while the conversation is live.
- What she would think: "Paused? Will it come back? Should I keep talking?" and, on the ended page, "Why am I being
  given tips now?"
- Fix: paused text, e.g. "Raj has paused sharing for now. It will start again by itself." Hide the tips card once the
  conversation has ended, and show only "This conversation has ended. Thank you." above the lines.

### [Minor] Trust: she is not told the lines go through OnBeat's server
- Screen: all partner screens
- What happened: Raj's share sheet says captions and lines pass through OnBeat's server and are deleted when sharing
  stops. Maria's page never says it. The person on the other end should not be left guessing.
- Fix: one line in the page footer: "What you type and what Raj says is passed through OnBeat's server while he is
  sharing. It is deleted when he stops."

## What worked well

- Her page connects in about half a second; Raj's words, "They are typing…", her message's "Sent." and the state
  changes all show within about 0.4 s. No spinner, nothing to install, no sign-up.
- Raj's line is large and easy to read at 390 and 320 wide. Nothing visibly overflows in the screenshots.
- The ended page drops the message box, so she cannot type into a closed conversation.
- "Sharing is on. They see captions and your lines." and "Off the record pauses sharing." on Raj's side say what
  Maria will and will not see, in plain words.
- Dark mode on the ended screen: contrast is good and the bubble stays readable.

## Verdict

Usable with friction. Maria can do everything the story asks for without help from Raj, but she first has to work out
who the page is for and whose words each label means. Fix the two Majors and the page holds up.

Report: `C:\Users\moham\Desktop\onbeat-wt\ux\docs\ux\walkthroughs\05-maria-partner.md`
Shots: `C:\Users\moham\Desktop\onbeat-wt\ux\docs\ux\walkthroughs\shots\05-maria-partner\`
