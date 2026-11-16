# Fixed: settings area (branch ux3-settings)

Commits: A = dca37d0 (Settings panel), B = 580efbe (emergency), C = 89bcd54 (profile and More menus), D = e3fcf46 (feedback).

## Design of the Settings fix
Settings is now a list of 8 folded parts (Look, Voice, How you choose things, Emergency card, Replies and keys, Abilities, Privacy and data, About OnBeat). A part's controls are in the page only while it is open, so closed parts are not tabbed or scanned. Look starts open; which parts are open is remembered for the page's life (module state, nothing stored). Height with Look open: 1,293 px (was 10,046); every part open: 6,555 px. A sticky Done button (clear of the Select bar and the home bar) closes it from anywhere.

## Findings
| id | status | what |
|---|---|---|
| S-01 | fixed (A) | `<details>` gone; each part's content is its own flex column with gap. |
| S-02 | fixed (A) | no closed 108 px box; closed part is a 56 px heading row. |
| S-03 | fixed (A), handoff for header | folded parts + sticky Done at the bottom (always reachable). Header stays in the scroll area: see handoff 1. |
| S-04 | partly fixed (A), handoff | the long list is behind a "Show what leaves this device" button with a plain line above; Settings no longer opens onto a wall. Vendor names are still in the list copy (privacy-copy.ts, not mine): handoff 3. |
| S-05 | fixed (A) | "How you choose things" only for switch or dwell. |
| S-06 | fixed (A) | every part heading is one style (text-section, 22 px); inner sub-headings (Your numbers, Research, What leaves) are smaller by design. |
| S-07 | fixed for input-settings (A); handoff for your-numbers.tsx and what-leaves-device.tsx | hints use `hint` (18 px). |
| S-08 | partly fixed (A), handoff | sticky Done has safe-area bottom padding. Top padding needs globals.css: handoff 2. |
| S-09 | fixed (A) | Caption size goes to 2 x 2 below 360 px, more side room. |
| S-10 | fixed (A) | one sentence about where the voice is made. |
| S-11 | fixed (A) | voice name and Change on one row (name truncates); list is "Other voices"; "Made from a real person's voice" instead of "cloned". |
| S-12 | fixed (A) | shortcuts only with a fine pointer (`pointer-fine:`). |
| S-13 | fixed (A) | open parts remembered; "Fewer, simpler replies" moved into Look (top part); Research row of the profile menu opens Privacy and data first. |
| S-14 | handoff | ability-setup.tsx (not mine): show nothing selected until chosen, or label "Not set". |
| S-15 | fixed (A) | short-label choices (Theme, Caption size) are segmented; choices with a hint per option (Tone, scan mode, abilities) stay as radio lists. Rule applied, not mixed. |
| S-16 | handoff | sheet.tsx: add swipe-down or drop the handle. |
| S-17 | handoff | sheet.tsx: focus the dialog heading (tabIndex -1) on open. |
| S-18 | n/a | no issue. |
| E-01 | fixed (B) | Call 911 is sticky at the bottom of the card; measured fully in view at 30 px root (y 708 to 828 of 844). |
| E-02 | fixed (B) | 2-column grid: Stop speaking / Say it again, Close full width below (DOM and scan order unchanged). |
| E-03 | fixed (B) | message under the contact's row, red with icon, `aria-invalid`, `aria-describedby`, focus moves to the phone field. |
| E-04 | fixed (B) | "Not saved yet." beside Save while there are edits (nothing is saved without the tick). |
| E-05 | fixed (B) | a bordered card per contact; Remove is a text button; "Removed X. Undo" for 6 s. |
| E-06 | fixed (B) | "You can add up to 5." |
| E-07 | fixed (B) | "Saved. The empty message was replaced with the standard one." |
| E-08 | fixed (B) | status is text-note bold; Name/Phone labels use fieldLabel. |
| E-09 | fixed (B) | Say it is always beside Check; the check button shows pressed. |
| E-10 | fixed (B) | confirm window 8 s with a shrinking bar (static under reduced motion). |
| P-01 | handoff | tried the name beside the burger (truncated): it pushed the top bar to two rows at 390 and 320 (the one-row bar e2e caught it), so the name stays sr-only. conversation-screen.tsx (not mine) should show the active profile name visibly, e.g. under the logo, plus the visible switch/delete notice. |
| P-02 | other fixer | not mine. |
| P-03 | fixed (C) | "Delete this profile" is a dangerQuietButton row of its own; confirm has Keep (primary, first, focused) then dangerButton; text says "This cannot be undone." No undo added. |
| P-04 | fixed (C) | groups: Help me (with Try a demo), Talk, Settings (Settings, Research), Profiles (switch, new, rename, export, import). |
| P-05 | fixed (C) | `active:bg-ground` on rows and More menu rows. |
| P-06 | fixed (C) | step title says Rename profile / Delete profile / New conversation; steps keep a 16 rem minimum height. phone.spec.ts locates that sheet by dialog[open] since its name changes. |
| P-07 | fixed (C) | caption under the row name. |
| P-08 | fixed (C) | Export and Import have their caption in the row. |
| P-09 | fixed (C) | icons in em. |
| P-10 | handoff | profile-setup.tsx:162-164: make Privacy, Safety, Terms links min-h-12 list rows. |
| M-01 | n/a | no issue. |
| M-02 | fixed (C) | desktop More menu uses the grouped-row style. |
| F-01 | fixed (D) | "Sending..." label, `aria-disabled` keeps focus. |
| F-02 | fixed (D) | focus and `aria-invalid` on the box. |
| F-03 | fixed (D) | notices have an icon and a border; error in danger colour. |
| F-04 | handoff | site-footer.tsx:48-50: footer links min-h-12; move out of running text. |
| F-05 | fixed (D) | shorter copy. |
| B-01 to B-03 | other fixer | not mine. |
| V6-05 | fixed (B, C) | emergency and profile delete use danger styles (note and phrase delete are other files). |
| V6-21 | fixed (A) | see S-15. |
| S1 (a11y) | fixed (A) | labels and segments draw the scan highlight via `has-[input[data-scan=item]]` (SCAN_LIT in settings-sections.ts); also on the other Settings radios and checkboxes. Needs no globals.css change. |
| S13 (a11y) | fixed (A) | scan stops are the 8 part headings plus only the open part's controls. A real group level for dialogs would need regions.ts (handoff 4). |

## Verification
tsc: 0 errors. vitest (components, settings, emergency, profile, feedback, conversation-screen, input menu-scan, research): 338 pass; full run earlier: only the 5 pre-existing tokens.test failures (handoff 5). Targeted e2e (ux2-u2, profiles, input, switch-sheets, elevenlabs-voice, learning, measurement, phone, ux, ux3-p2, site): all pass after updating specs to unfold Settings parts (openMore waits for the lazy panel, clicks by script so the sticky Done bar never blocks it). Dev server on 3340 stopped.

## Handoffs
0. src/components/conversation-screen.tsx: P-01 visible profile name (see table).
1. src/components/sheet.tsx: make the header row `sticky top-0 z-10 bg-surface` (the Settings sheet's title and X then stay put); drag handle (S-16); focus the title on open (S-17).
2. src/app/globals.css `.sheet-right`: add `padding-top: env(safe-area-inset-top)` and `padding-bottom: env(safe-area-inset-bottom)` (S-08).
3. src/components/privacy-copy.ts: plain, vendor-free versions of leavesDeviceItems for Settings (S-04); your-numbers.tsx and what-leaves-device.tsx: hints `text-label` to `text-note` (S-07).
4. src/components/ability-setup.tsx: S-14. src/components/profile-setup.tsx: P-10. src/components/site-footer.tsx: F-04.
5. src/styles/tokens.ts: `tokens.test.ts` fails (5 tests) because commit 01757bf added danger tokens to globals.css but not to tokens.ts. Not caused by this branch.
6. vitest.setup.ts (shared): now calls `rememberSettingsSections(ALL_SETTINGS_SECTIONS)` before each test so existing tests that open the Settings drawer still find every control. Settings tests for the folding set their own state.
7. tests/e2e/helpers.ts `openMore` now unfolds every Settings part. Other branches that use it are unaffected.

## Screenshots checked (docs/ux/walkthroughs/shots/ux3-settings-<size>-<scheme>/)
phone and small-phone, light and dark: settings-closed, settings-all-top, settings-all-mid, settings-all-bottom, settings-emergency-open, emergency, emergency-big (root font 30 px), menu, menu-delete. Read in full: phone-light settings-closed, settings-all-mid, emergency-big, menu, menu-delete; small-phone-dark settings-emergency-open. Not read one by one: the remaining dark and small-phone PNGs (numbers measured instead: no horizontal overflow, Done 48 px tall and in view, Call 911 in view).
