# Fixed: wave 2 (every handoff from the six area reports) - branch ux3-wave2

Status words: fixed (this wave), already done (found in the code, nothing to change), skipped (with why).
Commits: b14aa78, 6c6f312, 8abf541, 6b6db7d, 2c112e7, a6d9848, d0e42ea, 94b78f4 (see `git log`).

## Priorities
| item | status | note |
|---|---|---|
| conversation-fit "text at 200% on a phone" | already done | passes on the production build (all 19 conversation-fit tests pass); fixed earlier by 32c4079 / 6181909 (type row and caret padding in px). |
| K-02, K1/K2, C-05 (Emergency word while Stop shows) | fixed b14aa78 | emergency-card.tsx: the word now stays beside Stop on every phone width; only under 24rem (320 px) is it the siren alone (its name is still read). |
| C-07 lone dot at 320 | already done | top-bar.tsx hides the whole mark (dot and word) while Stop shows or Emergency is labelled at 320. |
| S6, S7 tray leaves room for the Select bar | already done | the conversation column uses `.h-dvh`, which `html[data-scan-bar]` shrinks by `--scan-bar-h`. Measured at 390x844 and 320x640 with the bar on: tray ends at the bar's top (844-90 and 640-90), Speak and Words are above it. |
| S11 tray shift while a group is lit | already done (loop) + fixed 94b78f4 | the cue loop was removed earlier. New: the suggestion row above the type box keeps its height while the box has text, so Speak no longer moves up when the box loses focus on a click (a mouse click on Speak at 1440 px wide did nothing: mouse up landed on the thread). Found by the listening e2e. |
| S12 word categories as scan groups | fixed b14aa78 | scan.ts: items can carry `part`; each part is its own group named for the category ("Feelings", ...), after the other Words choices. keywords-composer.tsx sets `data-scan-part`. Unit tests added. |
| S15 Newest arrow own group | fixed b14aa78 | thread.tsx: `data-scan-part="Newest"`. |
| C-15, C-34 sound notices | fixed 6c6f312 | sound-notices.tsx uses the exported `DismissButton` (new `scan` prop makes it a switch choice), sits under the top bar (`--header-h`), the "could not play" notice goes by itself after 10 s. |

## Handoff lists
| id | status | note |
|---|---|---|
| P-01 visible profile name | skipped | the name beside the burger made the bar two rows at 390 and 320 (settings fixer measured it); the name stays in the menu sheet title and the button's name. The switch/delete notice is already done ("Deleted X. Now using Y."). |
| Summary `profileName` | fixed 6c6f312 | conversation-screen passes it; the printed page says "Name. Printed on ...". |
| Input-settings hint | fixed 6c6f312 | "Space or the right or down arrow moves the highlight. Enter chooses." |
| S-04 vendor-free Settings copy | fixed 6c6f312 | privacy-copy.ts `plainLeavesDeviceItems` (same rows, no company names); the privacy page keeps the full names. Test added. |
| S-07 text sizes | fixed | what-leaves-device.tsx and your-numbers.tsx hints are `text-note`. |
| S-08 safe area | already done | `.sheet-right .sheet-head` and `.sheet-right` already use the safe-area insets. |
| S-16, S-17 sheet | already done | drag handle removed; header is sticky; the title takes focus on open. |
| ui.ts disabled / fieldLabel | already done | dashed flat disabled look, `fieldLabel` is `text-note`. |
| S-13 settings scan groups | skipped | the 8 part headings are the scan stops (settings fixer); a real group level needs a dialog sub-group, not worth the risk. |
| S-14, P-10, F-04 | already done / see note | ability-setup shows nothing preselected, footer links are `min-h-12`; the unused `SiteFooter` is deleted (6b6db7d). |
| FR-14 switch intro | fixed 8abf541 | one-time notice on the conversation screen the first time scanning is on ("Switch scanning is on. ..."), goes by itself after 20 s or with its X. |
| FR-16, FR-17, FR-18 voice picker | fixed 8abf541 | the "may not match" note shows only after Play a sample and says why; legend is "Voice type"; accent, style and speed are folded behind a summary and a Change button. Unit and e2e specs updated. |
| FR-20 | fixed 8abf541 | one person or one place added in setup is chosen on the first screen. |
| FR-25 | fixed 8abf541 | after a reload, "The demo ended. Nothing in it was saved." |
| FR-26 | fixed 8abf541 | the second hint in the empty tray is removed (the thread says what to do). |
| FR-27 | fixed 8abf541 | with nothing picked, "Where and who" at every width; names show once picked. |
| FR-42 | fixed 8abf541 | bad link: the message is a heading, a "Go to OnBeat" button, no privacy paragraph. |
| FR-43 | fixed 8abf541 | `APP_DESCRIPTION` is the About sentence and the About page uses it too (manifest and layout already shared it). |
| V6-35 titles | fixed 6b6db7d | `useDocumentTitle` for Ask and Read a letter (Settings is a sheet over the page, not a page). |
| V6-12 bubble radius | fixed 8abf541 | `rounded-bubble` in thread and partner view. |
| V6-09 weights | fixed 2c112e7 | semibold and extrabold became bold everywhere; medium stays for muted notes. |
| V6-01 | fixed 2c112e7 (Ask starters); rest already done | other tappables already use `edge-strong`. |
| V6-03, V6-04, V6-05, V6-11, V6-14, V6-15, V6-29 and the other V6 handoffs | already done / not re-checked | spot-checked by grep: file input style, danger buttons, no 0.875rem rule, reaction `min-h-12`, reduced-motion scroll are in the code. Not re-verified one by one on screen. |
| A-10 default script title | fixed 6b6db7d | core.ts: "My script", no date (a dated model title is still replaced). Tests updated. |
| K-05 offline banner | fixed 6b6db7d | the shell's offline notice is not drawn on the Ask screen (it has its own status line). Reserving space: skipped. |
| K-03 "See your scripts" button | skipped | needs a navigation callback through agent-host; not worth the risk here. |
| kit.mjs `setupProfile` | fixed | accepts "Skip abilities". |
| C-16 cue wording | fixed 6c6f312 | "Getting replies..." in the cue and the list; tests updated. |
| X-02 disabled style | already done | ui.ts. |
| tokens.test (handoff 5) | already done | passes in the full run. |

## Extra
- Voice (coordinator request): the backup voice (Kokoro) now starts loading as soon as the wake call at app start is refused or fails (router.ts, a6d9848), unless the data saver is on or the device voice is chosen; a line failing still starts it as before. Router, path and e2e specs updated, plus a data-saver-after-refusal e2e. Timing before/after (tap to speaking, 503 server): not measured here.
- Tray: on a short tablet (sm to lg, tight) the tray is capped at 48% of the height so the thread keeps its newest line whole (ux.spec).
- One flaky vitest (ask-prep-sheet, dynamic import under load) got a 60 s timeout.

## Not verified
- Visual check of the new voice picker, Where and who chip and the notices was done through unit and e2e tests and the measured scan-bar layout, not a screenshot of each.
- Switch scanning with a real switch; real device keyboard.
