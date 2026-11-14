# Fixed: first run and public pages (area: setup, branch ux3-setup)

SHAs are in the commit list at the end (`git log ux3-setup`); rows name the commit group.

| id | status | what |
|---|---|---|
| FR-01 | fixed (setup) | Privacy, Safety, Terms (and About) are `SiteLinks`, 48 px rows, not words in a sentence. |
| FR-02 | fixed (setup) | "Start talking now" is a quiet text link with one line of hint; gone on the last step (Finish does the same). Kept the label (not "Skip setup") so it does not clash with the "Skip" buttons of the steps. |
| FR-03 | fixed (setup) | Finish with a typed-but-not-added person or place asks: "Add, then finish" / "Finish without adding". |
| FR-04 | fixed (setup), part handoff | The reason sits under the name field (described by it). The washed-out disabled look is `ui.ts` (handoff). |
| FR-05 | fixed (setup) | "Restore from an export" button opens the picker; the file input is hidden but keeps its label. |
| FR-06 | fixed (setup) | "40 letters at most." shows when the name hits the limit. |
| FR-07 | fixed (setup) | One short hint line; the example is the placeholder. |
| FR-08 | fixed (setup) | "Or start from a document" uses the field-label style. |
| FR-09 | fixed (setup) | Covered by FR-02. |
| FR-10 | fixed (setup) | Setup starts with no answer ticked. Unanswered questions use the defaults; if none was answered nothing is saved. `AbilityFields` takes a partial profile (Settings still passes a full one). Copy: "Pick the answers that fit you. You can leave any blank." |
| FR-11 | fixed (setup) | First screen's button says "Skip abilities" (it skips both screens); the second says "Skip". |
| FR-12 | fixed (setup) | New `StepActions`: main button first and full width on phones, Back/Skip/Cancel in a row below, on every step. |
| FR-13 | fixed (setup) | Kept the radio names (tests and Settings use them). Added a one-line explanation under "A switch" and "Hovering or looking (dwell)". |
| FR-14 | fixed in part (setup), handoff | Picking a switch shows "With a switch, OnBeat lights one choice at a time...". The one-time card on the conversation screen is `conversation-screen.tsx` (handoff). |
| FR-15 | fixed (setup) | "This stays in this browser." removed from the ability screens. |
| FR-16, FR-17, FR-18 | handoff | `voice-picker.tsx`: show the "may not match" note only after Play a sample, with its reason; rename legend "Voice" to "Voice type"; fold accent/style/speed behind a "Change" summary. |
| FR-19 | fixed (setup), handoff | A hint above each form ("Type a name, then press Add person."). The disabled look is `ui.ts`. |
| FR-20 | fixed in part (setup), handoff | The intro now says "Where and who". Preselecting the first person added is in `conversation-screen.tsx` (handoff). |
| FR-21 | fixed (setup) | People and places forms open one at a time from "Add a person" / "Add a place". |
| FR-22 | fixed (setup) | Suggested-notes sentence removed from setup. |
| FR-23 | not mine | Another fixer. |
| FR-24 | fixed (setup) | Back is a secondary button at the top of the demo picker. |
| FR-25 | skipped | Optional "Demo ended" notice needs state in `conversation-screen.tsx`. |
| FR-26 | handoff | `thread.tsx:218`: keep one hint at a time. |
| FR-27 | handoff | `context-bar.tsx:29,33`: one label ("Where and who") at all widths. Setup copy already uses it. |
| FR-28 | fixed (sheet) | "Save and listen" and "Listen without these" are in a sticky footer. Measured: Save button bottom 767 of 844 (phone), 563 of 640 (320 px). Full sentences are under "More detail". |
| FR-29 | fixed (sheet) | One short sentence per choice and for replies (new `*_SHORT` constants in `privacy-copy.ts`; Settings keeps the long ones). |
| FR-30 | fixed (sheet) | "Listen without these" button; the intro says the X closes without listening. |
| FR-31 | fixed (gate) | Error icon, danger colour, red border on `aria-invalid`. |
| FR-32 | fixed (gate) | Continue is full width. |
| FR-33 | skipped | Unconfirmed in the audit. |
| FR-34 | fixed (pages) | "Back to the app" is a 48 px link on its own line. |
| FR-35 | fixed (pages) | `inlineLink` is `inline-block py-2`; the textwith911.ca link is on its own line. Measured: no link under 44 px on the four pages and the 404, light and dark. |
| FR-36 | fixed (pages) | Contact section on Privacy and Terms only when `NEXT_PUBLIC_CONTACT_EMAIL` is a valid address. Placeholder removed. |
| FR-37 | fixed (pages) | One line under the title: "Draft. Not yet checked by a lawyer." |
| FR-38 | fixed (pages) | "On this page" list on Privacy and "Back to top" at the end. |
| FR-39 | fixed (pages) | About button reads "Open OnBeat". |
| FR-40 | fixed (pages) | Footer link of the current page has `aria-current="page"` and a bar. Also added "Send feedback" to the footer. |
| FR-41 | fixed (pages) | New `src/app/not-found.tsx`. |
| FR-42 | handoff | `partner-view.tsx`: make the bad-link message an h2, add a "Go to OnBeat" button, drop the privacy paragraph on the error state. |
| FR-43 | handoff, part fixed | About metadata now: "OnBeat helps people whose disability changes how they talk, type or use a screen to say what they mean." Use the same sentence in `app/manifest.ts:12` and `app/layout.tsx:17`. |
| V6-22 | fixed (setup) | Same as FR-12. |
| V6-14 | fixed (setup) | First-run links are 48 px tall (FR-01). |
| V6-10 | fixed (setup) | Ability group legends are 20 px bold. `fieldLabel` size is `ui.ts` (handoff: `text-note`). |
| V6-01 | fixed (setup) | Pack phrase chips, demo cards and the added-people rows use `border-edge-strong`. |
| V6-09 | fixed (setup) | `font-semibold` removed in `pack-picker.tsx`. |
| V6-07, V6-03 | handoff | `ui.ts` disabled look; `document-import.tsx` file button. |
| V6-25 | skipped | Back stays at the foot of each step with the other step buttons. |

## Handoffs

- `src/components/ui.ts`: disabled primary: no `opacity-60`, use `bg-edge-strong/30 text-muted border-dashed` (FR-04, FR-19, V6-07); `fieldLabel` to `text-note` (V6-10).
- `src/components/site-footer.tsx`: `SiteFooter` is no longer used (SitePage has its own footer). Delete it; `SiteLinks` and `PageLink` stay.
- `docs/ux/walkthroughs/kit.mjs`: `setupProfile` presses "Skip" exactly; the first ability screen now says "Skip abilities".
- `docs/LAUNCH-CHECKLIST.md`, `docs/DEPLOY.md`: mention the draft banner text and that the Contact section is hidden until the env var is set.
- `tests`: other specs that click "Add person" must first click "Add a person" (updated: profiles, ux-wp2, ux-wp6, conversation-screen.test).

## Screenshots checked

`docs/ux/walkthroughs/shots/fixed-setup-{phone,small-phone}-{light,dark}/` (welcome, name limit, about, abilities 1 and 2, switch note, people typed, unadded alert), `fixed-pages-{light,dark}/` (about, privacy, terms, safety, 404), `fixed-sheet-phone-light/sheet.png`, `fixed-sheet-small-phone-dark/sheet.png`. Read in full: small-phone dark welcome and switch screens, light 404, small-phone dark sheet. The others were checked by measurement only (no overflow, no tap target under 44 px). Access gate: not screenshotted (the gate needs ACCESS_CODE); covered by unit tests.

## Tests

tsc 0 errors. vitest src/components and src/app: all pass (one conversation-screen test timed out once under load and passed alone). e2e 98 passed: site, profiles, ux-wp2, ux-wp6, ux2-u2, conversation-layout, input, switch-sheets, listening.
