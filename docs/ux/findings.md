# OnBeat UX findings and fix plan

Date: 2026-11-04. Build: harness @ 357a3b4 (worktree `ux`). Evidence tags: R0n = walkthrough report n. "Test artifact" = 8 testers shared one slow local model.

## 1. Verdicts

| Persona | Verdict | Reason |
|---|---|---|
| 01 Raj, physio prep | **Not usable** | Ask wrote symptoms, questions, "I had a stroke" and a sharing offer he never said. |
| 02 Lena, head switch | **Not usable** | Switch can't reach the menu, Settings, or the emergency card's Stop/Close; replies scanned last. |
| 03 Tom, pharmacy | Usable with friction | Old replies stay tappable ~2.5 s after a new question; some replies assert history not in notes. |
| 04 Priya, first use | Usable with friction | Yes/no gets only stall lines; composer below the fold at 320 px. |
| 05 Maria, partner | Usable with friction | Page never says who is sharing; labels use the sharer's point of view. |
| 06 Ana, supporter | **Not usable** | All suggested notes pre-ticked; one Save keeps notes Raj never chose. |
| 07 Raj, offline | Usable with friction | Scripts run offline; Ask shows a stuck "Opening Ask OnBeat..."; no offline notice. |
| 08 Jordan, research | Usable with friction | Consent has placeholder contact and REB, contradicts itself, ledger holds none of the promised lines. |

Counts after dedupe: 4 Blockers, 17 Majors, 19 Minors (40 findings).
Design-review shots: `docs/ux/walkthroughs/shots/design-review/<phone|desktop>-<light|dark>/`, script `docs/ux/walkthroughs/design-review.mjs`. Notes and Scripts did not capture on phone (reviewed on desktop only).

## 2. Findings (priority order)

### Blockers

**UX-01 Ask invents facts and offers to share or save them** (Raj-1). R01 F1, shot `01-raj-physio/02-a-draft-arrived.png`.
- Code: confirmed. The no-invention rule is prompt text only (`src/harness/agent/prompt.ts:13`). The physio skill itself prompts for pain, falls and "what changed" lines (`src/harness/skills/physio-appointment.md` steps 3, 5). `checkSpoken` (`src/harness/tools/core.ts:26`) checks spoken lines only, not drafts or chat text.
- Fix: rewrite the skills to ask with choices and write only from the person's words. Server-check every sentence in `script_prepare`, `visit_prepare` and `notes_propose` against notes and user turns; reject unsupported ones. Tag each draft line "You said this" or "Added by OnBeat" (added lines un-ticked by default). Replace chat text that mentions share, send or calendar when no approval is pending with "Nothing is shared or sent." Never auto-add "I'm Raj. I had a stroke." as a script line.
- Acceptance: unit test of the gate rejecting an unsupported sentence; e2e with a mock model returning "arm pain" for "arm worse night": line shows tagged and un-ticked and the saved script lacks it; eval of 20 runs of the Raj prompt with zero untagged added facts.

**UX-02 Suggested notes pre-ticked** (Ana, Raj-1). R06, shots `06-ana-supporter/03`, `04`.
- Code: confirmed at `src/components/document-import.tsx:28` (`kept: ...map(() => true)`).
- Fix: start all unticked; button "Keep 0 notes" (disabled) until one is ticked. Copy: "Nothing is kept until you tick it." Per-note "From <file>, <date>. OnBeat wrote this." and an Edit button. Same default for the "Suggested notes" menu entry (`suggested-notes.tsx`, `profile-setup.tsx:212`).
- Acceptance: component test: zero checked and Keep disabled; ticking two sends exactly those two; update e2e 06.

**UX-03 Consent ships with placeholder contact and REB** (Jordan). R08, shot `08-jordan-research/07`.
- Code: confirmed at `src/harness/research/consent.ts:15-16, 84, 89`.
- Fix: add `study-config.ts` reading `NEXT_PUBLIC_STUDY_CONTACT` and `NEXT_PUBLIC_STUDY_REB` (add to `.env.example`); build `CONSENT_SECTIONS` from them; if either is missing, do not render "Join a study" at all; `CONSENT_VERSION` includes a hash of the config.
- Acceptance: env unset: no "Join a study" and no "[" in consent text; env set: both values appear.

**UX-04 Switch can't reach the menu sheet, Settings, or the emergency card's Stop/Close** (Lena). R02 B1, B2, shots `02-lena-switch/07`, `08`, `10`, `11`.
- Code: could not confirm the cause by reading. `use-scanning.tsx:139-154, 267-269` and `sheet.tsx:41` (`showModal`) are written to scan only the open dialog. Likely cause: controls inside sheets (menu rows, `emergency-card.tsx:74-90`) are plain buttons, not registered `Selectable`s. Reproduce first.
- Fix: register every control inside a `Sheet`; start the highlight on the first control (emergency card: "Stop speaking", then "Close"); long Select or Escape closes the dialog.
- Acceptance: new `tests/e2e/switch-sheets.spec.ts` on tablet, scan auto: a switch opens the menu and selects Settings, and opens Emergency and reaches Stop and Close, each in 3 presses or fewer.

### Majors

**UX-05 Stale replies stay tappable while new ones generate** (Tom, Priya). R03 M1, shot `03-tom-pharmacy/09`, kit finding.
- Code: confirmed. Reducer holds the old list on purpose (`src/lib/conversation/reducer.ts:164-168`; `use-suggestions.ts:180-195`), status shows "Ready".
- Fix: on a new partner or typed line mark replies stale: dimmed, non-interactive, status "Thinking about replies...", same height. "Ready" only when `repliesAskedAt` matches the current line.
- Acceptance: reducer test; `aria-disabled` test; e2e with 3 s delayed mock: a tap speaks nothing.

**UX-06 Replies assert facts not in notes** (Tom, Priya, Raj-1). R03 M3, R01.
- Code: partly confirmed. `guardAgainst` (`use-suggestions.ts:191`) checks only the line being answered.
- Fix: drop any reply containing a number, date, drug, duration, "first time", "still on it", "for a while" unless in notes or the person's own lines; if nothing grounded remains offer "Not sure." and "Let me type that."; answer DOB, allergy, medication locally from notes without the model.
- Acceptance: filter unit tests on Tom's notes; DOB answer under 200 ms with the model stubbed to hang.

**UX-07 Yes/no gets stall lines; stall lines in numbered replies** (Priya, Raj-1). R04 M1, R01.
- Code: partly confirmed (`reply-list.tsx`, `use-suggestions.ts:308`).
- Fix: remove "One moment/Please wait" from numbered replies (they live in the floor bar). For Are/Do/Is/Can/Did/Have/Will/Would questions order: Yes, No, then a grounded detail or "Not sure."
- Acceptance: unit test for "Are you in pain? Do you want soup?"; mock-model stall text still yields Yes/No.

**UX-08 Ask has no progress and no clean timeout** (Raj-1). R01 M1. Test artifact in part: the 240 s wait is partly load from the shared model.
- Code: status text exists (`ask-screen.tsx:119`); no client timeout or cancel found; failure clears typed text.
- Fix: "OnBeat is working on it..." plus a large Cancel from Send; after 45 s abort with "This is taking too long. Try again, or type fewer words."; restore typed text; `maxDuration` in `app/api/agent`.
- Acceptance: fake-timer test for abort and restored text; e2e with a never-answering mock.

**UX-09 Save-script card is long, small, not editable** (Raj-1). R01 M2. Code: not read in detail.
- Fix: one line per row at reply size with Edit/Remove; "Save on this phone" and "Don't save".
- Acceptance: component test; removing a row changes the payload.

**UX-10 Emergency fires on one auto-scan press; replies scanned last** (Lena). R02 M3, M4.
- Code: confirmed for Emergency: `emergency-card.tsx:26-28, 52-53`. Group order is in `scan.ts`, not read in full.
- Fix: scan order Replies, Floor lines, Type, Menu, Emergency last. In auto mode Emergency needs a second press within 3 s; step mode keeps one press. Keep Stop in the cycle whenever anything speaks.
- Acceptance: `buildLayout` order test; auto-mode single press speaks nothing, second press speaks.

**UX-11 Share sheet stays open after Start sharing** (Raj-1, Tom). R01 M3; code confirmed at `partner-share.tsx:136`.
- Fix: "Done, back to talking" at the top of the sheet; persistent bar "Sharing on. Maria can see your words. [Pause] [Stop]"; explain where their typed message appears.
- Acceptance: e2e at 390x844: Done visible without scrolling and the bar appears.

**UX-12 Partner's typed line above the fold** (Tom). R03 M2. Code: no scroll or announce logic in `thread.tsx`.
- Fix: pinned banner "<Name> typed: <text>" with "Got it", scroll into view, announce.
- Acceptance: two-context e2e: banner visible within 1.5 s.

**UX-13 Partner page doesn't say who shares; sharer's point of view** (Maria). R05 M1, M2; confirmed at `partner-view.tsx:154-176, 231`.
- Fix: heading "Raj is sharing this conversation with you."; captions "What Raj said (as the app heard it)"; replies "What Raj says back"; Raj's bubbles left, partner's right; hint "Raj sees this on his phone."; "Sent to Raj."; footer on server passage; paused "Raj paused sharing. It starts again by itself."; ended "This conversation has ended. Thank you." with tips card hidden.
- Acceptance: string tests per state with and without a name; screenshots at 390 and 320.

**UX-14 Consent says "Everything stays on this device"** (Jordan). R08 M2.
- Fix: "The study file stays on this phone until you save it and give it to the team. Your conversation is still sent to make replies and to speak." Build from `privacy-copy.ts` constants.
- Acceptance: old phrase gone; service names match `privacy-copy`.

**UX-15 Consent is one 45-line scroll** (Jordan). R08 M1.
- Fix: one section per screen with Next and "2 of 7"; Back and "No thanks" top and bottom of every screen; "Read it aloud"; "I agree" only on the last screen after "Do you want to join the study?".
- Acceptance: e2e: 7 screens, "I agree" only on the last.

**UX-16 Ledger doesn't record picked or typed lines** (Jordan; carried). R08 M3.
- Code: confirmed. Ledger writes only from `keywords-composer.tsx` and `scripts/script-runner.tsx` (`src/harness/ledger/ledger.ts:54`).
- Fix: append `{time, mode, source}` for every spoken line; words only if "Keep my words" is on; export shows "12 lines, no words". Or edit the consent sentence; do one and test they agree.
- Acceptance: after 2 picked and 2 typed lines `ledger.length === 4` and no text.

**UX-17 Offline: Ask fails badly; no offline notice** (Raj-7). R07 M1, M4.
- Code: confirmed in part. `ask-screen.tsx:15` has offline text, but Ask is a lazy `dynamic()` import (`conversation-screen.tsx:108-111`) so offline the chunk fails.
- Fix: offline, the Ask entry opens a small sheet without loading the chunk; the service worker precaches Ask chunks; banner "No internet. Scripts, words and Emergency still work."; `opening-ask.tsx` falls back to Back after 5 s.
- Acceptance: e2e with `setOffline(true)`: no spinner, no "Something went wrong".

**UX-18 Composer below the fold at 320 px; "Ha!" off-screen** (Priya, Ana). R04 M2, M3.
- Fix: sticky composer with safe-area padding; floor bar wraps to two rows (Ha!, Mm-hmm., Wait I have more, Please wait I'm typing, Going back); keep "Speak" label at 320.
- Acceptance: at 320x640 and 390x844 Speak fully visible; floor lines visible without horizontal scroll.

**UX-19 Document notes in the person's voice with no source; medicine notes lose dose** (Ana). R06 M1, M2.
- Fix: source line and Edit per draft; medicine drafts in third person with date ("On 23 Sep 2026 the discharge list said: aspirin 81 mg once a day... Check with the pharmacist."); reject medicine notes lacking dose or frequency tokens; convert relative dates; show "N items not suggested".
- Acceptance: route validator unit test.

**UX-20 First tap after "+ They said" is lost; replies shift ~20 px when the speaking line appears** (motor/dwell users; kit finding, carried).
- Code: not confirmed at one line. `reply-list.tsx:11-19` reserves room for replies but not the speaking line.
- Fix: blur and close the They-said input on Add; fixed-height status row in the tray; apply `use-stable-targets`; debounce layout changes after the keyboard closes.
- Acceptance: first click after Add speaks; reply 1 `boundingBox().y` unchanged (within 1 px) before and after speech starts.

**UX-33 Reply cards use ~45% of the width** (all). Shots `phone-light/09`, `desktop-light/09`.
- Fix: full-width cards, min-height 64 px phone and 72 px desktop, 22 px text, 12 px gaps.
- Acceptance: longest default reply fits in 2 lines at 390.

### Minors

- UX-21 Chips truncated ("N... / Som..."): R01, R03, R04, R07, R08. Confirmed at `context-bar.tsx:27, 143-155`. Wrap to two lines, no truncate; "No place set" instead of "N...".
- UX-22 Emergency speaks on open; Stop doesn't close. Speak-on-press is deliberate (`emergency-card.tsx:52-53`); keep it. Rename Stop to "Stop speaking", make it first, add a labelled Close, add "Check your emergency message" in Settings; optional "This calls 911" line.
- UX-23 Listen popup wrong breakpoint at 1024-1151 px (carried, not re-verified). One shared breakpoint constant; visual check at 1024, 1100, 1151, 1152.
- UX-24 Words button closes an open panel (R01; likely test artifact; toggle by design, `keywords-composer.tsx:43-52`). Add `aria-pressed`; keep panel open after a chip pick.
- UX-25 Energy question and notes notice stack on first screen. Energy after first spoken line; notes notice one line, auto-hiding.
- UX-26 No "I can't use my voice" option (Tom). Relabel "I don't use speech" as "I can't use my voice (I type or pick)". Default is `speech: "none"` (`harness/ability/profile.ts:7`) and shows ticked on first run; confirm intended.
- UX-27 Dark mode: number chip and Ready pill low contrast. Chip 3:1 against card, digit 7:1; 1 px border on pill.
- UX-28 Scan labels: "Replies / Floor lines / Type a reply / Menu and profile / Emergency"; "Menu" instead of the person's name.
- UX-29 Partner page trust line and quiet states: strings in UX-13; screenshot test of ended page at 320 and dark.
- UX-30 Study hard to find; consent words hard: own profile-menu row (only if UX-03 config present); "what you said" for "lines", "how long things take" for "timing stats"; banned-words lint.
- UX-31 Post-import: "Imported Raj's profile." and no energy prompt.
- UX-32 Meta-messages only in the floor bar; covered by UX-07 test; keep mock fixture in eval.
- UX-34 Desktop leaves right half empty and thread hidden behind tray (`desktop-light/09`): two columns at 1024 px+ (60% thread, 40% tray, tray max 520 px).
- UX-35 Profile menu (`phone-light/16`) is 10 flat mixed items: group Help me / Talk / Settings; icon on every row; 56 px rows; voice summary as right-aligned caption.
- UX-36 Surfaces differ (energy card, notice, tray): tokens page, card (16 px radius, 1 px border), sheet (24 px top radius); spacing scale 4/8/12/16/24/32.
- UX-37 Ask starters (`phone-light/14`) inset 38 px vs 16 px: 16 px inset, 20 px icon, 56 px height.
- UX-38 Settings (`phone-light/11`): Theme and Caption size as 4-segment controls, hairline dividers, one sheet style, remove grey strip.
- UX-39 Partner and site pages bare: partner wordmark, captions card, full-width 56 px Send; site pages 65-character measure, h1 32 px, h2 22 px with 32 px top margin; privacy page is 1 MB at full page, check size.
- UX-40 Siren unlabelled on first session: "Emergency" pill for first 3 sessions, 16 px from Menu, targets 48 px+.
- Setup step 3 has seven questions on one screen (2185 px tall): split in two.

## 3. Work packages

Merge WP1-WP5 in parallel, then WP6 last. `conversation-screen.tsx` is owned by WP2 only.

- WP1 Ask, notes and document trust (UX-01, 02, 08, 09, 19, Ask half of 17, UX-37). Files: `src/harness/agent/*`, `harness/skills/*.md`, `harness/tools/*`, `harness/policy/*`, `harness/client/agent-client.ts`, `components/ask/*`, `components/document-import.tsx`, `components/suggested-notes.tsx`, `app/api/agent/*`, `app/api/notes-from-document/*`, `eval/*`.
- WP2 Conversation reliability and replies (UX-05, 06, 07, 12, 18, 20, 24, 32, 33 and 34 layout, offline banner of 17, ledger call sites of 16). Files: `lib/conversation/*`, `lib/suggest/*`, `app/api/suggest/*`, `components/conversation-screen.tsx`, `reply-list.tsx`, `tray.tsx`, `they-said.tsx`, `thread.tsx`, `floor-bar.tsx`, `composer.tsx`, `reaction-bar.tsx`, `announcer.tsx`, `keywords-composer.tsx`. Consumes `recordSpokenLine()` from WP4.
- WP3 Switch, dwell and emergency access (UX-04, 10, 22, 28). Files: `harness/input/*`, `components/sheet.tsx`, `emergency-card.tsx`, `emergency-editor.tsx`, `harness/emergency/*`, `tests/e2e/switch-sheets.spec.ts`.
- WP4 Partner, sharing, study and ledger (UX-03, 11, 13, 14, 15, 16, 29, 30). Files: `partner-view.tsx`, `partner-share.tsx`, `app/p/[code]/*`, `app/api/partner/*`, `harness/partner/*`, `harness/research/*` (new `study-config.ts`), `components/research/*`, `harness/ledger/*`, `privacy-copy.ts`, `what-leaves-device.tsx`, `privacy-sheet.tsx`, `.env.example`.
- WP5 Setup, offline and first-run (UX-17 service worker half, 25, 26, 31, setup step split). Files: `profile-setup.tsx`, `ability-setup.tsx`, `energy-check-in.tsx`, `profile-picker.tsx`, `notice-banner.tsx`, `harness/ability/*`, `public/sw.js`, `lib/offline/*`, `sw-register.tsx`, `error-boundary.tsx`, `lib/settings.ts`.
- WP6 Visual polish (UX-21, 23, 27, 33 tokens, 35, 36, 38, 39, 40). Files: `app/globals.css`, `styles/*`, `components/ui.ts`, `context-bar.tsx`, `top-bar.tsx`, `more-menu.tsx`, `profile-menu.tsx`, `settings-panel.tsx`, `settings-drawer.tsx`, `listen-control.tsx`, `site-page.tsx`, `site-footer.tsx`, `app/about, privacy, safety, terms pages`, `app/layout.tsx`. Changes to `conversation-screen.tsx`, `reply-list.tsx`, `floor-bar.tsx` go to WP2 after it merges.

## 4. Visual review summary

- Works: calm high-contrast palette with one amber accent, large type, clear speaking state with Stop, plain-word setup.
- Weak: reply cards don't use the width, desktop wastes half the screen, inconsistent surfaces and sheets, bare partner page, low-contrast dark chips. All mapped to packages above.
- Trust risks: truncated chips, bracketed placeholders in consent, an unfinished-looking partner page.

## 5. Launch gates that are not code

1. Lab supplies researcher contact and REB number (`NEXT_PUBLIC_STUDY_CONTACT`, `NEXT_PUBLIC_STUDY_REB`; study join hidden until both set); REB approves the consent wording.
2. Legal review of About, Privacy, Terms, Safety; make the draft banner (`site-page.tsx:9`) controlled by `NEXT_PUBLIC_LEGAL_REVIEWED`.
3. Clinical review of the Emergency text, the skills and the safety page.
4. Name the AI and voice providers in `privacy-copy.ts`; confirm data-processing terms and the 2-hour room deletion.
5. Capacity: 2 s reply target, a hosted model instead of the shared local one, per-address session caps that will not block a clinic's shared network.
6. Real-device checks: real speech and Stop during speech, installed-PWA offline, QR scan with a camera, a real head switch and dwell device, iOS Safari and Android Chrome.
7. A named person to answer participants, plus the withdrawal flow (Leave works, R08).
8. Accessibility audit with a real switch or screen-reader user, after WP3.
9. Not tested: small-phone and dark mode for most personas, off-the-record with real data, long fatigued sessions, real people with aphasia. Plan 2-3 participant sessions before launch.
