# Fixed: notes, Ask, approval card, import, read-fill, scripts, phrases (area "notes")

Branch ux3-notes. Commits: 226ce68 (notes, import, phrases), 2badc83 (Ask and approval card), 0cf9816 (read a letter), 81068df (scripts). Short ids below: N = 226ce68, A = 2badc83, R = 0cf9816, S = 81068df.

Safety kept: the card still ticks only `source: "you"` lines; nothing is saved without the tick; a removed line is never in `kept`; new tests cover this (approval-card.test.tsx).

A new shared header `src/components/screen-header.tsx` puts the way out (Back or Close) top right, level with the title, for Notes, Ask, Read a letter and Scripts (V6-25, N-08, K-01, R-02, S-04).

## Notes (3-notes-ask.md)

| id | result |
|---|---|
| N-01 | fixed (N): "Close" top right beside the heading; bottom Done kept. Named Close, not Back, because the switch scanner's own "Back" choice must stay unique. |
| N-02 | fixed (N): no silent cut. maxLength removed; count turns bold in the last 20 and red past the limit with "N characters too long. Cut some words to add it."; Add stays off. |
| N-03 | fixed (N): name count appears when 12 or fewer characters are left. |
| N-04 | fixed (N): rows 3. |
| N-05 | fixed (N): confirm names the note; Keep (secondary, focused) and Delete (dangerButton) as an even pair on one row. |
| N-06 | fixed (N): Delete is dangerQuietButton on the far right, Edit on the left. |
| N-07 | fixed (N): polite status line ("Note added.", "Note saved.", "Note deleted.") in the group. |
| N-08 | fixed (N, A, R, S): one ScreenHeader on all four screens. |
| N-09 | fixed (N): "Replies use a few of your notes. Notes stay on this device." |

## Document import

| id | result |
|---|---|
| I-01 | fixed (N): focus to the file box on open, review heading on review, row Edit button after Done changing or Cancel. |
| I-02 | fixed (N): checkboxes 44x44 (measured). |
| I-03 | fixed (N): "2 notes kept. They are in your lists above." in the document group, focused. |
| I-04 | fixed (N): while a review is open the page Close and Done are hidden (review has its own Cancel). |
| I-05 | fixed (N): source said once above the list; rows only say "You changed this." when edited. |
| I-06 | fixed (N): review heading takes focus (scrolls into view). Kept in place rather than a separate screen. |
| I-07 | fixed in part (N): short label "Choose a document" plus a hint line for types and size. The native "No file chosen" text stays (browser-translated, and the control must stay a real input for switch scanning). |
| I-08 | fixed (N): offline says "This needs the internet." and disables the file box. |
| I-09 | fixed (N): spinner (not under reduced motion); Cancel ignores a late result. |
| I-10 | fixed (N): Edit uses the same style as the notes list. |

## Approval card, Ask, receipt

| id | result |
|---|---|
| A-01 | fixed (A): text gets the full column next to the 44 px box; "..." column removed, More is under the line; inner borders dropped at phone. Line text 251 px at 390, 181 px at 320 (was 165 and 90). |
| A-02 | fixed (A): focus to the line's More after Change, to Put back after Remove, to the receipt after Save, to the status line after Don't save. |
| A-03 | fixed (A): "No lines left. Nothing will be saved." and only Don't save. |
| A-04 | fixed (A): Remove keeps the line struck through with "Put back". |
| A-05 | fixed (A): More is a bordered button with the word. |
| A-06 | fixed (A): one short tag; a reason only when it says something particular. |
| A-07 | fixed (A): "Finish changing this line first." |
| A-08 | fixed (A): counter, rows 3. |
| A-09 | fixed (A): drawn checkbox with a 2 px ink edge, filled when ticked (checked in dark). |
| A-10 | partly (A) / handoff: copy now says "OnBeat" only. The date in the default script title comes from the agent tool (harness), not editable here. Handoff: `src/harness/tools/core.ts` default title without a date. |
| A-11 | fixed (A): body size, normal ink. |
| A-12 | fixed (A): reason lines ("Tick at least one line to save it."). |
| K-01 | fixed (A): Back never moves; New chat sits beside Send, same size. |
| K-02 | handoff: the top bar swaps Emergency for an icon when Stop shows. File `top-bar` (not mine): keep the word "Emergency" and put Stop beside it. stop-button.tsx already has the label and 48 px. |
| K-03 | fixed in part (A): receipt says "Saved the script ... " then the time on its own line. Handoff: a "See your scripts" button needs a navigation callback from `agent-host.tsx`/the screen that owns Scripts. |
| K-04 | fixed (A): "Not saved. Nothing changed." shown and focused; the stray "That didn't happen." is hidden after a Don't save. |
| K-05 | fixed in part (A): in-screen message is now the same words as the page banner and Send is off offline. Handoff: show only one banner on the Ask screen and reserve its space (shell file). |
| K-06 | fixed (A): answered approvals are filtered out before the list is drawn. |
| K-07 | fixed (A): "Try again" button after a failure. The "Nothing was sent" wording is harness text, left alone. |
| K-08 | fixed (A): Send full width at phone and 56 px; empty status line takes no space. |
| K-09 | fixed (A): the box is scrolled into view (nearest, no focus move) after a reply. |
| K-10 | fixed (A): "Done: tool_name." replies are hidden. |
| V6-18 | fixed (A): Ask Back 48, Send 56. |
| V6-25 | fixed (N, A, R, S): see header above. |

## Read a letter

| id | result |
|---|---|
| R-01 | fixed (R): one message in one voice and a "Try again" button; duplicate stop message dropped. |
| R-02 | fixed (R): header as Ask; Close asks "Close and lose your answers?" once fields or the copy are open. |
| R-03 | fixed (R): Done on the copy asks first (Keep it / Clear it). |
| R-04 | fixed (R): the copy's heading takes focus. |
| R-05 | fixed (R): sub-headings 24 px, bullets 20 px. |
| R-06 | fixed (R): the quoted note is cut to 70 characters. |
| R-07 | fixed (R): "Type an answer or leave it blank."; the back button is "Back" on every question. |
| R-08 | fixed (R): errors have an icon and a border. The offline sentence lives in `upload.ts`; left as is (already says check your connection). |
| R-09 | fixed (R): spinner and a Stop button while reading or working. |
| V6-03 | fixed (N, R): shared `fileInputClass` uses edge-strong, bg-raised, 48 px. |

## Scripts and phrases

| id | result |
|---|---|
| S-01 | fixed (S): error cleared on any edit. |
| S-02 | fixed (S): focus to the next step; "Step N removed. Undo". |
| S-03 | fixed (S): counter on its own line, no wrap; title up to 2 lines. |
| S-04 | fixed (S): Back top right; visible "Script saved." / "Script deleted.". |
| S-05 | fixed (S): title cut in the question; Keep first, Delete red. |
| S-06 | fixed (S): count shown when 15 or fewer are left. |
| S-07 | fixed (S): Back hidden at step 1; Stop script is the red outline style. |
| Q-01 | fixed (N): Save is off with "Type a phrase to save it." |
| Q-02 | fixed (N): a duplicate is checked against the list; any other failure says "Couldn't save the phrase. Try again." |
| Q-03 | fixed (N): Keep everywhere. |
| Q-04 | fixed (N): A to Z. |
| Q-05 | fixed (N): count shown. |
| Q-06 | fixed (N): "For: everyone", option "Everyone". |
| X-01 | fixed (N, S): confirm = Keep + Delete (red), same on notes, phrases, scripts. |
| X-02 | handoff: `ui.ts` disabled style (opacity 60) is a shared file. Each disabled button here now has a reason line next to it. |
| V6-05 | fixed (N, S): danger styles on notes, phrases, scripts (emergency-editor and profile-setup are not mine). |
| FR-19 | fixed (N): "Type a name to continue." / "Type some words to continue." |

## Handoffs

- top-bar: keep the "Emergency" word while Stop shows (K-02).
- Shell offline banner: one banner on Ask, reserve its space (K-05).
- Navigation callback so the receipt can offer "See your scripts" (K-03).
- `src/harness/tools/core.ts`: no date in the default script title (A-10).
- `ui.ts`: stronger disabled style (X-02).

## Checks

- tsc: 0 errors. vitest (whole suite, last full run before final fixes had 8 failures that were all updated for new copy; the touched files were rerun: 354 and 30 tests pass).
- Screenshots read: `docs/ux/walkthroughs/shots/ux3-notes-{phone,small-phone}-{light,dark}/` (notes top, add person too long, delete confirm, phrase form, import, Ask empty, card, card with More, removed line, after save, Read start, script error, step removed, scripts list, delete confirm, runner). Measured: no control under 44 px on any of these screens, no sideways scroll, no page errors.
- Not verified: Ask after "Don't save" in the browser (covered by unit tests only); the visit sheet and suggested notes were not changed.
