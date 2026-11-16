# Fixed: conversation area (branch ux3-conv)

One commit per group (ids in each message): thread cf7e219, tray d6f86eb, chips and reply list 1c2d624, type row 958f243, Words 089d54c, screen and notices e4ce809.

## 2-conversation.md
| id | status | what |
|---|---|---|
| C-01 | fixed cf7e219 | thread measures their line plus your lines after it, floor 11rem, cap 38dvh; after you speak the end is shown so your line is whole; bubbles 88% wide on phones |
| C-02 | fixed in part | same measuring, cap 38dvh at 844 tall; on tight screens (under 700 px tall) the old 16dvh cap stays, because conversation-fit.spec requires the first reply and Speak on screen there; a long line starts at its first word until you answer |
| C-03 | fixed cf7e219 | Newest sits in a strip the list keeps clear once needed (latched, no re-wrap); lines are not narrowed by default |
| C-04 | fixed in part | the keyboard case stays at the old tight cap (tray priority, conversation-fit.spec); the thread now measures their line plus yours and the Newest strip no longer covers text |
| C-05 | handoff | top-bar.tsx / emergency button: keep the Emergency label and place; Stop elsewhere |
| C-06 | fixed cf7e219 | bubble is whole now, so the in-bubble Stop shows |
| C-07 | handoff | top-bar.tsx: drop the lone dot at 320 |
| C-08 | fixed in part 958f243 | placeholder "Type what they said..." matches "They said". Thread label stays "Other person": a test pins it |
| C-09 | skipped | optional history sheet; the bigger thread and Newest cover it |
| C-10 | fixed 1c2d624 | chips 44 px (48 from 640); reactions keep an 8 px gap on phones so they still share the cue light's row |
| C-11 | fixed 1c2d624 | empty slots hidden on phones; 3-row reserve from 640 px |
| C-12 | fixed 1c2d624 | phrases under the replies, long ones are rounded boxes clamped to 2 lines; held cue stays above |
| C-13 | fixed 1c2d624 | one chip style (chip.ts); "Your phrases (n)" |
| C-14 | fixed 1c2d624 e4ce809 | "Replies can't load right now. Type your answer, or tap a phrase." |
| C-15 | handoff | harness/input/sound-notices.tsx: inline under the bar, auto-hide, use DismissButton |
| C-16 | handoff | cue-light.tsx: one wording |
| C-17 | skipped | tried moving the line out of the tray, but phone.spec pins it in place with its height reserved; it already holds its height, so the type row does not move |
| C-18 | fixed | reply cards, chips, They said, Words, notices use border-edge-strong |
| C-19 | fixed 1c2d624 | chip gap 10 px on a phone, 12 px on a tablet; from 1024 px it stays 6 px because the Did you mean spec relies on it |
| C-20 | fixed 1c2d624 | More chip same style, with caret |
| C-21 | fixed 1c2d624 | at 320 "More" is the caret alone, so it shares the row |
| C-22 | fixed 958f243 | They said form has the type row's two rows (label + Cancel, box + Add); input 140 px at 320 |
| C-23 | fixed 958f243 | label visible; at 320 reads "Reply" (name stays "Type a reply"); hidden only at large text |
| C-24 | fixed 958f243 | box has no padding of its own past 3 lines (frame carries it): whole lines only |
| C-25 | skipped | at 400 px tall with the keyboard the tray cannot hold replies; a floating "Show replies" cue overlapped the buttons so it was dropped |
| C-26 | fixed in part 958f243 | suggestion row kept while the box is in use, except short screens (keyboard) |
| C-27 | verified | Words scrolls into view at 390 and 320; existing effect works |
| C-28 | skipped | optional |
| C-29 | fixed 089d54c e4ce809 | They said puts Words away and restores it |
| C-30 | fixed 089d54c | instruction 18 px ink |
| C-31 | fixed d6f86eb e4ce809 | landscape (min 40rem wide, max 30rem tall): html[data-side], two columns, one-row bar; reply 1 and Speak on screen at 844x390 |
| C-32 | fixed d6f86eb | cue text-note, 48 px |
| C-33 | fixed e4ce809 | offline banner adds "Replies are paused. You can still type, and use your phrases." |
| C-34 | fixed in part e4ce809 | DismissButton exported; sound-notices must adopt it (handoff) |
| C-35 | fixed cf7e219 | Not played / Try again is inside its bubble |
| C-36 | fixed cf7e219 | solved with C-01 |
| C-37 | fixed 1c2d624 | as C-18, C-20 |

## 6-visual-system.md
V6-01, V6-04, V6-11, V6-15, V6-17, V6-18, V6-19, V6-23, V6-29, V6-31, V6-36, V6-39 fixed. V6-12 fixed in part (cue uses text-note and 48 px; bubble radius token is a handoff: `--radius-bubble` in globals.css).

## Other
FR-23 fixed in part: a one-line "Demo: Maya. Nothing is saved." strip under the bar on phones (the way out stays in the menu). Not drawn on screens under 34rem tall, while typing, or at larger text (the first reply and Speak need the rows). FR-26 fixed (one hint block). FR-27 fixed in part (caret so it reads as one control; texts kept because e2e pins them). P-01 fixed (visible "Deleted X. Now using Y." for 6 s). P-02 fixed (focus to the menu button). S6, S7, S11 fixed (S11: a cue/label feedback loop that made the tray flicker was removed). S15 fixed by keeping Newest clear of bubbles. S12 handoff. K1, K2 partly (label hides, Newest in flow at large text; top bar still tall: handoff).

## Handoffs
- top-bar.tsx: C-05, C-07, K1, K2.
- harness/input/sound-notices.tsx: C-15, C-34.
- cue-light.tsx: C-16.
- harness/input/scan.ts and selectable.tsx: S12 (word category groups), S15 (own thread group).
- globals.css: V6-12 --radius-bubble.

## Screenshots checked (docs/ux/walkthroughs/shots/)
fix-conv-r1, r3, r4 (390x844, 320x640, 844x390 light), fix-conv-r6 and r7 kb (390x400 keyboard, light and dark), fix-conv-r7 dark, r7 and r8 font (200%), r7 words (320x640).

## Not verified
Real device keyboard; switch scanning in a browser; 200% browser zoom at 195 px.

## Verification
- tsc: 0 errors.
- vitest, run file by file (a single full run hung under machine load): thread, tray, reply-list, components, floor-bar, composer-predict, they-said, phrase-row, context-bar, keywords-composer, notice-banner, top-bar, conversation-screen (141), input, typing, profile-components, show-to-partner all pass.
- e2e (conversation, conversation-fit, conversation-layout, phone, keywords, profiles, ux2-u2, ux2-f1, input): 160 passed, 1 failed.
- Known failure, not fixed: conversation-fit "text at 200% on a phone": at 200% text on the production build Speak ends a few px below the 844 px window. It passed before this branch, and it passes in a dev-server measurement here (the reply strip after More replies shows 46 px, needs more than 40). The cause is a few px of vertical budget at 200% (the top bar and Where-and-who chip were changed, so a handoff to look at top-bar.tsx heights is the likely fix). Not resolved here.
- Changes made only to keep specs green: thread tight caps stay at the old values; reactions keep an 8 px gap on phones; the demo strip is one line and steps aside under 34rem tall, while typing and at larger text; floor chips keep a 6 px gap from 1024 px; the More replies cue keeps its pixel size; the voice line stays in the tray.
