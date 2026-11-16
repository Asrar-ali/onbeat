# Fixed: a11y (partner, summary, switch scan) - branch ux3-a11y

Commits: e7ca5eb (switch scan), 8d64c24 (share, partner page, summary), plus the follow-up commit with the Flip dialog and bar fixes.

## Switch scanning (audit 5, section A)
| id | status | note |
|---|---|---|
| S1 | fixed (CSS side) | globals.css: the label of a lit radio/checkbox wears the highlight (`label:has(> input[data-scan])`); the invisible input gets no outline. settings-panel.tsx untouched. Verified with screenshot: "High contrast" radio lit. |
| S2 | fixed | regions.ts labelOf: radios/checkboxes use their label; radios add the group name ("Theme: Dark"). Unit test added. |
| S3 | fixed | new scroll-clear.ts: the lit item scrolls in its own scroller, then the page, until clear of the fixed bar. "Delete this profile" is visible when lit (shot v-Mi16). |
| S4 | fixed | a lit group scrolls its first member into view clear of the bar (Quick phrases visible at 390 and 320). |
| S5 | fixed | status is line-clamp-2; Top bar status lists 2 names then "and N more"; bar stays 90 px in every state measured. At 320 px the bar buttons get smaller min widths so the status has room. |
| S6, S7 | handoff | conversation-screen/tray: at 320x640 with the bar on the tray still only has 298/516 px; at 390x844 the Words button (y 768-840) sits under the bar (top 754) because the conversation column does not use `.h-dvh`/`--scan-bar-h`. Needs `padding-bottom: var(--scan-bar-h)` or `height: calc(100dvh - var(--scan-bar-h))` on that column. |
| S8 | fixed | the scan effect blurs a focused control that is not the lit one (text boxes in use and the bar excepted). |
| S9 | fixed | "Floor lines" -> "Quick phrases"; composer group -> "Words". Tests updated. |
| S10 | fixed (already true in code) | SCAN_GROUPS already starts with replies and ends with emergency; the audit probe ran before replies existed. No order change. |
| S11 | handoff | tray layout shifting while a group is lit is the tray's (conversation-screen) matter. |
| S12 | handoff | keywords-composer.tsx:260: one scan group per word category. |
| S13 | handoff | settings-panel.tsx: group per section. |
| S14 | fixed | "Back" outlines the whole group (dashed), so something visible is lit. |
| S15 | handoff | thread.tsx: Newest arrow in its own group or clear of bubbles. |
| S16 | skipped | input lives in profile-menu.tsx; the bar already says "Import a profile". |
| S17 | skipped | no change asked. |

## Share sheet and bar (B)
P1 fixed (focus goes to the "Sharing is on" line; verified: focus after start = that P), P2 fixed (role=status), P3 fixed (two short lines; privacy and extra notes behind "How your words are kept" / "More about sharing"), P4 fixed (message on its own row below 480 px, Pause/Stop share the next row), P5 fixed (Stop asks "Stop sharing? They will need a new code to come back." with Yes, stop / Keep sharing, in bar and sheet; Stop sits 24 px from Pause), P7 fixed (visible failure text, shown in screenshot), P8 fixed (room code label size, bold), P9 fixed (QR 10rem when viewport height <= 700). P6 handoff: conversation-screen.tsx:1081-1082, rename "Show to partner" to "Show big text" and add a one-line caption.

## Partner page (C)
V1 fixed (list headed "The conversation"; typed messages keep right alignment with sr-only "You wrote:"), V2 fixed (aria-live on caption), V3 fixed (empty status collapses), V4 fixed ("You can close this page."), V5 fixed (visible duplicate label is sr-only).

## Summary (D)
C1 fixed (Done gives focus back to the opener, else the menu button), C2 fixed differently: the font (Atkinson Hyperlegible) draws a slashed zero by design and no feature switch removes it, so the summary's numbers use the system font; C3 fixed in the component ("Printed on" date, optional `profileName` prop; handoff: conversation-screen.tsx:1341 should pass `profileName`), C4 fixed (Print/CSV directly under the intro, two-column rows, shorter date), C5 fixed ("Typical time to reply"), C6 fixed (48 px, measured), C7 fixed (visible saved line), C8 fixed (Loading...).

## Show to partner (Flip) dialog - now reviewed
Found a real bug: in development (React StrictMode) the effect cleanup closed the dialog and its close event called onBack, so the dialog never stayed open (this is what the audit saw). Fixed with a closedByScreen flag. Also: the fitted font size could be left at the last probe size (long line ran off the screen) - the answer is now written to the element and the fit re-runs when fonts load; focus returns to the opener or the menu button after Back/Escape. Screens checked at 390: empty, long line (75 px), flipped, typing.

## Extra: switch interfaces that send arrow keys
use-scanning.tsx: in step mode ArrowRight and ArrowDown now move on like Space, except when the target is a text box, select, slider, radio, tab, listbox, menu item, spinbutton or combobox (arrow keys stay theirs). ArrowLeft/ArrowUp are not mapped: the scanner has no "previous" step. Two unit tests added (input.test.tsx). HANDOFF input-settings.tsx:9: change the hint to "Space or the right or down arrow moves the highlight. Enter chooses."
Tab-only spot check (Playwright, 390x844): main screen 11 stops, Settings 10, Emergency 4; all named and visible (only the Next dev overlay portal is not), nothing traps focus (Settings and Emergency dialogs keep focus inside and cycle). Controls are real buttons/inputs, so Android Switch Access and iOS Switch Control reach them.

## Not mine
K1, K2 (200% font / zoom of the home screen): conversation-screen and top bar fixers.

## Screenshots checked (docs/ux/walkthroughs/shots/)
audit-5-scanradio-phone-light/v-r4.png, audit-5-scanmenu-phone-light/v-Mi16.png, audit-5-scangroups-phone-light/v-g4.png, audit-5-scangroups-small-phone-dark/v-g2.png and v-g4.png (+ phone-dark g1-g7), audit-5-share-phone-light v-1, v-2; audit-5-share-small-phone-dark v-2, v-5; audit-5-share-phone-dark v-4; audit-5-partner-phone-light/p-3-sent.png; audit-5-summary-small-phone-dark/02-2-data.png and print.png; audit-5-flip-phone-light v-2-line, v-4-typing-flipped.
