# Fixed: sys (visual system) - 2026-11-14

All fixes are in the commits on branch ux3-sys (see `git log --oneline`). Status words: fixed, partial (my files done, rest handed off), handoff, skipped.

| id | status | note |
|---|---|---|
| V6-01 | partial + handoff | Token side: `ui.ts` fields and buttons all use `edge-strong`. Handoff: `reaction-bar.tsx:20`, `reply-list.tsx:156`, `context-bar.tsx:35`, `ask/ask-screen.tsx:30`, `they-said.tsx:83` replace `border-edge` with `border-edge-strong` on tappable controls. |
| V6-02 | fixed | Dark `--edge` 0.08 -> 0.18 alpha (hairlines about 1.8:1). |
| V6-03 | handoff | `document-import.tsx:176`: use `file:border-edge-strong file:bg-raised file:text-body file:font-bold file:min-h-12`. |
| V6-04 | handoff | `they-said.tsx:80,83`: Add = `primaryButton`, Cancel = `secondaryButton` (from ui.ts, now with `press`). |
| V6-05 | handoff | `dangerButton`, `dangerQuietButton` and `--danger` exist; callers (`quick-phrases-editor.tsx:142`, `notes-editor.tsx:91-102`, `emergency-editor.tsx:135`, `profile-setup.tsx:53`) must use them. |
| V6-06 | fixed | Comment in globals.css: amber is a fill only, with an ink border or ink text. |
| V6-07 | fixed | One `disabled` style in ui.ts: dashed edge-strong border, flat tinted fill, muted text, no opacity, no shadow. |
| V6-08 | fixed | `scrollbar-gutter: stable` removed (and the sheet override that undid it). |
| V6-09 | partial + handoff | Brand is `font-bold text-section sm:text-title`. Handoff: remove `font-semibold`, `font-medium`, `font-extrabold` and the odd 16 px/20 px line-heights in other components. |
| V6-10 | partial + handoff | `fieldLabel` is 18/26 bold; new `groupLabel` (20 px bold) exported. Handoff: `ability-setup.tsx` and other group legends use `groupLabel`. |
| V6-11 | handoff | `context-bar.tsx:179`: floor the text at `text-label`, drop the 0.875rem rule. |
| V6-12 | partial + handoff | `--radius-bubble: 1.25rem` token added. Handoff: `tray.tsx:74` use `text-note`; `thread.tsx:253` and `partner-view.tsx:223-224` use `rounded-bubble`. |
| V6-13 | fixed | Brand weight 700. |
| V6-14 | partial + handoff | `inlineLinkTarget` exported from ui.ts (44 px tap area, 18 px text). Handoff: first-run footer and site links use it. |
| V6-15 | handoff | `reaction-bar.tsx:14,20`: `max-sm:min-h-11` (44) instead of `min-h-10`. |
| V6-16 | fixed | `--radius-control` 14 -> 12 (control 12, card 16, sheet 24, pill). |
| V6-17, V6-18 | partial + handoff | Shape, height and edge rules written at the top of ui.ts; `primaryButtonLarge` and `secondaryButtonLarge` (56 px) added. Handoff: Ask Back/Send 48/56, Listen as a rectangle. |
| V6-19 | handoff | `they-said.tsx:70-84`: stack the input over Add/Cancel at `max-sm`. |
| V6-20 | partial + handoff | `accent-color: var(--ink)` on html; text fields use `border-edge-strong`. Handoff: `context-bar.tsx:35` selects `appearance-none` plus CaretDown. |
| V6-21, V6-22 | handoff | `settings-panel.tsx:112,120` one pattern for one-of-N; `profile-setup.tsx` and `ability-setup.tsx`: Next first, then a Back/Skip row. |
| V6-23 | handoff | Landscape layout is in `tray.tsx` and `conversation-screen.tsx`. |
| V6-24 | partial + handoff | Whole brand mark steps aside in `top-bar.tsx`. Handoff: keep Emergency in the header slot in `profile-setup.tsx`. |
| V6-25 | handoff | Back/Close placement in `ask-screen.tsx` and `read-fill-screen.tsx`. |
| V6-26 | fixed | Drag handle removed from `sheet.tsx` (also S-16). Handoff: add an X to the Emergency sheet (`emergency-card.tsx`). |
| V6-27 | partial + handoff | Sheet X icon 24 px bold. Others: `context-bar.tsx:102,107`, `tray.tsx:75`, `reply-list.tsx`. |
| V6-28 | fixed | Brand dot hides with the word (Stop showing, or 320 px with labelled Emergency). Also C-07. |
| V6-29 | handoff | `tray.tsx:72`: `behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"`. |
| V6-30 | partial + handoff | `.press` class (150 ms, 0.98 scale on press) is on every ui.ts button and the sheet X. Handoff: `emergency-card.tsx:14`, `they-said.tsx`, `listen-control.tsx:78`, `document-import.tsx` add `press`. |
| V6-31 | partial + handoff | `.pulse-slow` (2 s, off under reduced motion) is on the cue light while thinking. Handoff: add it to the dashed rows in `reply-list.tsx:112-119`. |
| V6-32 | fixed | Sheets enter with a 160 ms fade and 8 px rise. |
| V6-33 | fixed | `viewportFit: "cover"`; body side padding, top bar top padding, sheet head and body safe-area padding. Not verified on a real notched device. |
| V6-34 | fixed / skipped | `appleWebApp` metadata, `icon.svg` linked, manifest splash and theme colour dark (`#101826`). Icon artwork not redrawn (design change). |
| V6-35 | partial + handoff | `src/lib/use-document-title.ts` created. Handoff: call `useDocumentTitle("Ask OnBeat")` in `ask-screen.tsx`, `useDocumentTitle("Read a letter or form")` in `read-fill-screen.tsx`, and one for Settings. |
| V6-36 | handoff | `tray.tsx`: two columns from 768 px, or cap the width. |
| V6-37, V6-38, V6-39 | handoff | Reply-card identity (`reply-list.tsx`), Emergency colour (`emergency-card.tsx`; `dangerButton` is available), empty-state copy. The root error screen's emergency button now uses the danger fill. |
| S-03 | fixed | Sheet title row is sticky (`.sheet-head`); verified by scrolling Settings at 320 and 390. |
| S-08 | fixed | `.sheet-right` has bottom safe-area padding; its head has top safe-area padding. |
| S-16 | fixed | See V6-26. |
| S-17 | fixed | Focus starts on the sheet title (no ring) when the browser would have put it on the X; a field with autofocus keeps it. |
| E-01 | handoff | `emergency-card.tsx`: Call 911 first or sticky; clamp the message size. |
| B-01 | fixed | Root error screen sits in its own `p-4 sm:p-6` wrapper and drops the negative margins. |
| B-02 | fixed | Logo line, a "Reload" label, and a short cause line when a screen's code failed to load. No Settings link (Settings needs the app that crashed). |
| B-03 | fixed | The emergency pair is its own bordered card headed "In an emergency" with a red button; Try again/Reload is the only ink button. |
| FR-04 | partial + handoff | Disabled style is no longer an opacity wash. Reason placement is in `profile-setup.tsx`. |
| FR-08 | handoff | `profile-setup.tsx:242`: use a heading as big as the field label. |
| FR-31 | partial + handoff | `aria-invalid:border-danger` on text fields and areas. Handoff: error icon in `access-gate.tsx`. |
| FR-43 | fixed | One description (`src/lib/app-description.ts`) for the layout meta and the manifest, matching the About page. |
| FR-28, FR-30 | handoff | `privacy-sheet.tsx` sticky action bar (the sticky header helps, the action bar is theirs). |
| C-05 | partial + handoff | Mark hides with its dot. Handoff: `conversation-screen.tsx:1053` keep Emergency labelled while Stop shows. |
| C-16 | partial | Idle label is now "Replies appear here" (phone label stays "Waiting"). The thinking wordings are asserted by tests in other areas: skipped. |
| C-18 | handoff | Same as V6-01. |
| C-36 | skipped | Cosmetic, tied to C-01. |
| S1, S3, S6, S7, S8 (switch scan) | handoff | The scan highlight and `scroll-padding-bottom: var(--scan-bar-h)` rules are in the scan block of globals.css, owned by the switch fixer. I did not touch it. |

## Other changes
- `src/styles/tokens.ts`: added `danger` and `onDanger`, so `tokens.test.ts` (failing on these already-existing css tokens) passes again.
- Tests updated: manifest (dark splash), ui (field border), error-boundary (Reload label), sheet (no handle, sticky head, focus on title).

## Screenshots checked (docs/ux/walkthroughs/shots, git-ignored)
sys-{phone,small-phone}-{light,dark}: 01-first-run, 02-main, 03-replies (the mock agent gave no suggestions: "Suggestions paused" state), 04-emergency. sys2-phone-light and sys2-small-phone-dark: privacy sheet, settings top and scrolled (sticky header at y=1, focus on the title). No horizontal overflow at 390 or 320.
Not captured: partner page, the root error screen in a browser (unit tests cover it), high-contrast theme, replies with real cards.
