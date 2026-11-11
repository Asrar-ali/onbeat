# OnBeat UX audit, November 2026

Audited 2026-11-10 against the running app at `http://localhost:3000` (main checkout, dev server). No app source was edited.

**Method.** Playwright (from `onbeat/node_modules`) walked first-run setup, the conversation (empty, with a partner line, with replies), Words, Settings, Emergency, Read a letter or form (with a real upload), Share on their phone, Your record and Ask OnBeat (approval card, driven by a stubbed `/api/agent` response so the card is deterministic) at 390x844, 320x640 and 1280x800, in light and dark. Every screenshot was looked at. axe-core (WCAG 2.0/2.1/2.2 A and AA plus best-practice) ran on every screen. Extra scripts measured keyboard focus order and whether the focused element is covered, reply visibility at 390x480 (keyboard-open proxy) and 320x640, and 150%/200% root text size.

Evidence folders (all under `C:\Users\moham\AppData\Local\Temp\claude\8ca0c6f5e595cef9\c4a00fce-eda2-4aab-8a7f-c6972312adb5\scratchpad\ux-audit\`; shortened to `SP\` below): `SP\shots\<size>-<scheme>\NN-NN-label.png` (the doubled number is the shot counter plus my step number, e.g. `09-09-main-replies.png`), `SP\shots\extras*\`, `SP\shots\zoom-150\`, `SP\shots\zoom-200\`, scripts `SP\audit.mjs`, `SP\extras.mjs`, `SP\extras2.mjs`, `SP\zoom.mjs`, and per-run `report.json` (axe + metrics).

**Limits, stated plainly.**
- Switch scanning and dwell were only lightly exercised (one auto-scan and one dwell-profile screenshot). My scripted clicks fought the scanner, so I draw no scan-timing conclusions. Switch findings below come from the keyboard/focus tests, which switch users share.
- The 150%/200% text tests set `html{font-size}`, which approximates Android "Largest font" and browser text-only zoom. It is not the same as iOS Dynamic Type or full-page browser zoom.
- The "keyboard-open" case is a 390x480 viewport, not a real on-screen keyboard.
- The "Your record" step failed to click on desktop (my script, not the app), so that screen was captured at phone sizes only.
- The red "N" badge bottom-left in screenshots is the Next.js dev indicator, not the product. I ignored it.
- Apple HIG, Material and Tobii/Grid 3 guidance were not read at source (search returned secondary pages); I flag where principles rest on secondary sources.

---

## 1. Principles (research synthesis)

Each principle has a source and "Check in OnBeat". Evidence tags: **[std]** standard, **[res]** peer-reviewed or conference research, **[note]** from the existing OnBeat research notes in `research_notes\OnBeat AAC market and roadmap`, **[sec]** secondary or practitioner source.

**P1. Pointer targets at least 48 CSS px for anything used often, never below 24, with gaps.** WCAG 2.2 SC 2.5.8 sets 24x24 CSS px (or 24 px spacing) at AA, with exceptions for inline, equivalent, user-agent and essential targets; the rationale names tremor and spasticity ([W3C Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)). Apple's figure is 44 pt and Material's 48 dp with about 8 dp spacing ([summary, sec](https://ezud.com/touch-target-sizes-mobile-accessibility/)). For SCI users with limited hand use, treat 48 px as the floor. *Check:* list all visible interactive elements and their rects; flag any under 44 px and any pair closer than 8 px. Run axe `target-size`.

**P2. Focus is always visible and never hidden behind sticky UI.** SC 2.4.11 Focus Not Obscured (Minimum), AA ([W3C: What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/); [Understanding 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)). Sticky headers, tray composers and overlays are the named causes. Switch and keyboard users see focus as their only cursor. *Check:* Tab through every screen; after each Tab, `elementFromPoint` at the focused element's centre must return the element itself.

**P3. Same thing, same place (motor planning).** Consistent symbol location helps learning (Thistle and Wilkinson, AJSLP 2018, tested with children without disability; replication with AAC users still needed: [study](https://pubs.asha.org/doi/10.1044/2018_AJSLP-17-0129)). Light and McNaughton frame operational competence as reducing learning and motor demands ([2013 forum paper](https://www.mcn.aac-learning-center.org/dbm/McN%20publications/Light&McNaughton_Re-Thinking_Role_of_Tech_AAC_2013.pdf)). *Check:* core controls and core words must not move between turns, sizes or states; anything that reorders must be segregated from the fixed set.

**P4. Predictable, consistent identification across the app.** COGA Objective 1: familiar layouts, consistent visual design, clearly labelled controls ([W3C COGA Note](https://www.w3.org/TR/coga-usable/)); WCAG 3.2.3, 3.2.4, 3.2.6. *Check:* the same function has the same label, icon and position at 390, 320 and 1280 wide; a state change must not strip a label.

**P5. Content survives text enlargement and reflow.** SC 1.4.4 Resize text and 1.4.10 Reflow ([Understanding 1.4.4](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)). Low vision and post-stroke visual field loss make 150-200% common. *Check:* at 150% and 200% root size, Speak, the type box and the replies stay reachable without horizontal scroll, and chrome does not eat more than about 35% of the viewport.

**P6. The primary job is always on screen.** Pressure on height is the norm (keyboard open, small phone, landscape). COGA Objective 5 (help users focus: short critical paths, limit interruptions) ([COGA](https://www.w3.org/TR/coga-usable/)). *Check:* at 320x640 and 390x480, at least 3 replies and Speak are visible without scrolling the tray.

**P7. Offer few options; selection time is the cost.** In an ALS user's field data, reviewing LLM phrase options took 12.7-21.2 s per turn against 0.6-0.8 s model latency ([SpeakFaster, Cai et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11530652)); prediction-list scanning can cancel keystroke savings ([Trnka et al. 2008](https://www.eecis.udel.edu/~mccoy/publications/2008/trnka08at.pdf)); visual cognitive load of AAC displays is its own research line ([Penn State RERC](https://rerc-aac.psu.edu/research/r3-investigating-the-visual-cognitive-processing-demands-of-aac-interfaces)). *Check:* count simultaneously visible choices per screen; time from partner line to spoken reply in the walkthrough.

**P8. Aphasia-friendly text.** Sans-serif, at least 14 pt (about 18.7 px), 1.5 line spacing, short sentences, white space, images or icons to support text, reading grade 6 or lower. Evidence is preference-led and partly small-sample: sans-serif comprehension advantage and 14 pt / 1.5 spacing preferences in [Herbert et al.](https://eprints.whiterose.ac.uk/140934) and the [MMU preference study](https://e-space.mmu.ac.uk/606883); [Rose et al., aphasia-friendly written health information](https://pubmed.ncbi.nlm.nih.gov/21682542/); Stroke Association guidelines as summarised in those sources (I did not read the guideline PDF; check before quoting figures as official). *Check:* computed font sizes (flag under 16 px for anything meant to be read), paragraph lengths, any block of more than 3 sentences.

**P9. Icons never stand alone.** Aphasia and cognitive load both argue for word plus icon (COGA Objectives 1 and 3; the aphasia sources above). *Check:* every icon-only button on any viewport; accessible name must also be visible text.

**P10. Plain, literal, consistent words.** COGA Objective 3 (plain words, short text, literal language, explain implied meaning) ([COGA](https://www.w3.org/TR/coga-usable/)); the repo's own `frontend-design` skill says: user-perspective names, active voice, same action keeps the same name through the flow, sentence case, errors explain and never apologise. *Check:* grep UI strings for system words ("hand over", "profile", "session"), for the same action named two ways, and for text that states a rule twice.

**P11. Prevent mistakes, make them cheap to undo.** COGA Objective 4 ([COGA](https://www.w3.org/TR/coga-usable/)); confirmation before consequential agent steps was the strongest user ask in the OLLA study, and confirmation fatigue is real (93% manual-prompt acceptance, vendor figure) [note: `harness_accessibility_design.md` section 4]. *Check:* every state-changing action has a plain preview and an undo or a reversible tier; approval cards need few controls.

**P12. No time pressure the user did not choose.** SC 2.2.1 Timing Adjustable ([Understanding](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html)); aphasia participants want multiple options and less timing pressure in groups [note: `user_pain_points.md` section 1, from Mao et al. DIS 2025](https://arxiv.org/html/2504.09435v1). *Check:* grep for `setTimeout` that hides or changes UI; confirm every timed behaviour can be extended or turned off.

**P13. Never make the user type or choose the same thing twice.** SC 3.3.7 Redundant Entry (Level A) ([What's new](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)); COGA Objective 6 (do not rely on memory). *Check:* setup asks for nothing already known; "Include the conversation so far" style re-entry is avoidable.

**P14. Design for fatigue and variable ability, with a visible override.** Ability-Based Design principles of adaptation and transparency ([Wobbrock et al. 2011](https://www.eecs.harvard.edu/~kgajos/papers/2011/wobbrock11abd.shtml)); post-stroke fatigue prevalence about 48% ([pooled review via Cardiff](https://orca.cardiff.ac.uk/144899)); one aphasia participant would not edit AI output when tired [note: `harness_accessibility_design.md` sections 1 and 3]. *Check:* count taps and decisions from open to first spoken line; test defaults on a "low energy" profile.

**P15. Switch scanning needs grouped, ordered, bounded, adjustable scanning.** Row-column grouping, adjustable scan time, an extra delay on the first item, auto vs step scan, limited passes after a wrong group ([PMC5967995](https://pmc.ncbi.nlm.nih.gov/articles/PMC5967995), [Nomon evaluation](https://arxiv.org/pdf/2204.01619), [PRC-Saltillo scanning setup](https://documentation.prc-saltillo.com/docs/switch-scanning)). Items nearest the start have the shortest path, so order by importance. I could not retrieve the Simpson/Koester/LoPresti scan-rate rule; verify before citing. *Check:* scan order matches task frequency; every dialog has its own scan loop; focus order equals scan order.

**P16. Dwell and gaze: big, spaced targets, visible dwell progress, short feedback.** A 2020 study found 600 ms dwell and large elements most efficient in its setup ([JEMR via DOAJ](https://doaj.org/article/bf685f7cf96c4bf489457ed73d04b77d)); dwell feedback should be simple at short dwell times and richer at long ones ([Majaranta et al. 2006](https://www.yorku.ca/mack/UAIS2006.pdf)). Small-sample, non-AAC-grid studies: starting points only. *Check:* dwell profile enlarges targets and spacing; adjacent targets cannot be triggered by drift.

**P17. Contrast for text and for the boundaries of controls.** SC 1.4.3 and 1.4.11 Non-text Contrast, 3:1 for UI component boundaries and states ([Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)). *Check:* axe `color-contrast` in every theme; sample pixel colours of idle, disabled, selected and focused states.

**P18. Dark mode is designed, not inverted; offer a high-contrast alternative.** White-on-black can halate for people with astigmatism; sources recommend off-white on dark grey and a user-controlled choice, with mixed evidence on reading speed ([Walter](https://stephaniewalter.design/blog/dark-mode-accessibility-myth-debunked/), [BOIA](https://www.boia.org/blog/dark-mode-can-improve-text-readability-but-not-for-everyone); practitioner sources). *Check:* every component in dark, especially components with hard-coded `on-*` colours.

**P19. The person is visibly the author.** AI that fills in words risks "facilitated communication" authorship problems ([Griffiths et al. 2025](https://eprints.whiterose.ac.uk/id/eprint/226916/)); users want to keep control and short, editable options ([Valencia et al., CHI 2023](https://research.google/pubs/the-less-i-type-the-better-how-ai-language-models-can-enhance-or-impede-communication-for-aac-users/); [Mao et al. 2025](https://arxiv.org/html/2504.09435v1)). *Check:* AI-added text is labelled, nothing speaks without an explicit act, the user's own words path is always one action away.

**P20. A critical safety function is unmissable, labelled and legible in every theme and state.** Emergency is the one control that must not depend on reading, memory or theme. *Check:* Emergency visible on every screen including setup, labelled at every width, legible in light, dark and high contrast, and reachable by switch first.

**P21. Support presence in conversation, not only utterances.** Users lose the "joke window" and cannot show they are listening while typing ([Weinberg et al., backchannel study](https://arxiv.org/html/2506.17890v1); [humour study](https://arxiv.org/html/2410.16634)); hold/backchannel phrases must be as reachable as replies. *Check:* quick phrases visible, focusable and not covered.

**P22. Look adult and trustworthy; do not infantilise.** Autistic adult AAC users report apps feel made for children ([Martin and Nagalakshmi](https://arxiv.org/html/2404.17730v3) via `user_pain_points.md`); the `frontend-design` skill asks for a deliberate type scale, one clear point of emphasis and restraint. *Check:* hierarchy, consistent radii and spacing, no template tells, state copy that matches the state.

---

## 2. What is already strong

Worth keeping while fixing the rest. Atkinson Hyperlegible; replies at 24 px / 32 px line with a numbered badge; at most three replies; primary buttons at 48-56 px (axe found no target-size failure on primary controls); four themes including a real high-contrast one; caption size choice; every screen reachable without horizontal scroll at 320 px (only the 150-200% text test broke); "Skip to replies" link; a layout-shift guard ("Did you mean...?") for mistaken taps; the approval card's provenance wording ("Added by OnBeat. You didn't say that.") is exactly the authorship transparency the research asks for; light-mode contrast tokens pass (ink on ground 13.9:1, muted 6.2:1); sentence-case, plain wording almost everywhere.

axe summary across 10 runs: no critical violations. The serious ones are the dark-mode Call 911 contrast (F2), `target-size` partially-obscured reply and reaction targets (F1, F4), and one moderate `region` (a `select` outside a landmark, F20).

---

## 3. Findings

Screenshot paths are under `SP\shots\` (see the top of this file for the full prefix). "Where" gives the file under `C:\Users\moham\Desktop\onbeat\src\`.

### [P0] F1. On small or short screens the replies are not visible at all
- **Screen:** conversation with a partner line and replies.
- **Screenshots:** `small-phone-light\09-09-main-replies.png` (320x640: only "Ready" and the type row show), `extras2-kbd-open-390x480\01-replies.png` (390x480: only "Type a reply, They said, Words"), compare `phone-light\09-09-main-replies.png` (390x844 works). Dark equivalents in `small-phone-dark\`.
- **Principle:** P6, P7, P21.
- **Measured:** at 320x640 the sticky composer starts at y=512 and the tray is 165 px tall; reply 2 begins at y=616 and reply 3 at y=692 (viewport 640), so only reply 1 is partly in view. At 390x480 the tray is 69 px tall and all three replies start below y=510. axe flags `button[aria-keyshortcuts="1"]` as partially obscured at 320 wide. The partner caption (140-170 px), the dismissible banner (~110 px) and the two-row top bar (~150 px) are given priority over the replies.
- **What a user would feel:** "Nothing is offered." A person with aphasia or limited hands will not know to scroll inside a 69 px strip and may conclude the app has failed in the exact moment they need it. The keyboard opening on a normal phone produces the same state.
- **Fix:** In `components/tray.tsx` the tray is `max-lg:max-h-[66dvh]` but nothing guarantees a minimum. Give the thread region (in `components/conversation-screen.tsx`, where `Tray` is used) `max-h-[32dvh] overflow-y-auto` with the newest line pinned in view, and give the tray `min-h-[min(18rem,52dvh)]`. Below 700 px height (the existing `short` variant only applies from 40rem wide; add a phone variant, e.g. `@custom-variant tight (@media (height < 700px))` in `app/globals.css`) hide the notice banner, collapse the two-row top bar to one row ("Where and who" sheet button already exists), move the quick-phrase chips behind one "Quick phrases" button, and put "They said" and "Words" on the same row as Speak. Acceptance test (Playwright): at 320x640 and 390x480, three reply buttons and Speak are inside the viewport.

### [P0] F2. In dark mode, "Call 911" on the Emergency card is nearly invisible
- **Screen:** Emergency card, dark theme (and "Match this device" on a dark phone).
- **Screenshots:** `phone-dark\14-12-emergency.png`, `small-phone-dark\14-12-emergency.png`, `desktop-dark\14-12-emergency.png`; light `phone-light\14-12-emergency.png` is fine.
- **Principle:** P17, P18, P20.
- **Measured:** axe `color-contrast` serious, ratio 1.25:1 (#101826 on #1e2b41, 24 px bold) on the `span[aria-live]` inside the 911 link. Pixel-checked in the screenshot: label and phone icon render as dim blue-grey on the dark card.
- **Cause:** `components/emergency-card.tsx` line 13 defines `callLink` with `bg-raised`, and line 62 adds `bg-cue text-on-cue`. Both background utilities are on one element and `bg-raised` wins, but `text-on-cue` (dark, #101826 in dark theme) still applies. In light mode dark-on-white happens to read.
- **What a user would feel:** the one button for calling for help looks disabled. Under stress, someone could take it as unavailable.
- **Fix:** split the constant: `const callBase = "flex min-h-16 items-center gap-3 rounded-control border-2 border-ink px-5 text-reply font-bold shadow-lift"`; use `${callBase} bg-cue text-on-cue` for the 911 link and `${callBase} bg-raised text-ink` for contact links (line 161). Add a render test in `emergency-card.test.tsx` that asserts the 911 link's computed colours meet 4.5:1 in `[data-theme="dark"]`, `"contrast"` and `"light"`. Consider making 911 the visually primary action on the card (cue fill is already the app's emergency colour) and "Stop speaking" secondary.

### [P0] F3. At larger text sizes the app stops being usable (type row and Speak fall off screen)
- **Screen:** conversation at 150% and 200% root text size, 390x844.
- **Screenshots:** `zoom-150\01-main-empty.png`, `zoom-200\01-main-empty.png`, `extras-phone-light\01-zoom200-main.png`.
- **Principle:** P5, P6, P9.
- **Measured:** at 150% the top bar is 281 px tall (a third of the screen), the place and person chips truncate to "N o.." and "So m..", the tray is 57 px tall at the bottom edge, and Speak sits at y=926 on an 844 px viewport; the document height equals the viewport (844), so it cannot be scrolled to. At 200% the top bar is 453 px, the banner text is clipped ("chang"), and the type row is at y=1267 (docH 1133).
- **What a user would feel:** people who set a larger system font (very common after stroke or with low vision) get a screen with no way to type or speak. This is the most direct failure of WCAG 1.4.4 in the app.
- **Fix:** (a) Detect large text with a 1rem probe or `ResizeObserver` and set `data-large-text` on `<html>` when root size exceeds about 22 px. Under it: single-row top bar (Emergency + menu only; place, person, Listen, Words move into the menu sheet, which already exists for phones as "Where and who"), hide the banner, let the thread cap at `max-h-[30dvh]`, and make the app shell scroll (`overflow-y-auto`) rather than clip. (b) In `components/context-bar.tsx`, chips must wrap their label rather than truncate to 3 characters (`min-w-0` plus `whitespace-normal`, or drop to icon + "Where and who" label). (c) Add a Playwright check at `html{font-size:200%}` that Speak and the reply buttons are reachable. This overlaps with F1: both come from a fixed-height shell that keeps the top bar and thread rigid and squeezes the tray.

### [P1] F4. Keyboard and switch focus lands underneath the sticky composer
- **Screen:** conversation, any width below 1024 px.
- **Screenshots:** `extras-phone-light\01-tab-focus-sample.png`; data in `SP\extras.json` and `SP\extras2.json`.
- **Principle:** P2 (SC 2.4.11), P21.
- **Measured:** at 390x844 with replies showing, Tab onto "Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said." leaves them at y=740-790, behind the composer that starts at y=716 (`elementFromPoint` returns the composer). At 390x480 every focused reply (1, 2, 3) and quick phrase was covered. Reply 3 receives focus while hidden.
- **What a user would feel:** the highlight disappears; a switch user presses Select on something they cannot see (or "nothing happens" when scanning moves on). The quick holds like "Please wait, I'm typing." are the phrases people need most while typing, and they are the ones that hide.
- **Fix:** `components/tray.tsx`: the tray is the scroller and `TrayComposer` is `sticky bottom-0`. Measure the composer with a `ResizeObserver`, write `--composer-h` on the tray, and set `scroll-padding-bottom: calc(var(--composer-h) + 0.5rem)` on the tray (the sentence list in `keywords-composer.tsx` already uses `max-lg:scroll-mb-40`; do the same here). Add an e2e: Tab through the screen and assert `elementFromPoint` equals the focused element. Do the same for `Sheet` bodies with a sticky footer.

### [P1] F5. The type box is a small single-line field squeezed between secondary buttons
- **Screen:** conversation, all sizes.
- **Screenshots:** `phone-light\10-09b-main-typing.png` (box shows "ould like tea with", the start of the sentence scrolled away), `desktop-light\07-07-main-empty.png` (field about 130 px wide between "Words" and the page edge, Speak wrapped onto its own row).
- **Principle:** P7, P8, P14, P19.
- **What a user would feel:** the main way of speaking in one's own words is the smallest control in the row. After typing a few words the beginning vanishes, so a person with aphasia cannot re-read what they are about to say, and a laryngectomy user cannot check it. Wide screens show the field narrower than the "They said" and "Words" buttons next to it.
- **Fix:** `components/composer.tsx` renders an `<input>` (around line 22). Replace with an auto-growing `<textarea rows={1}>` up to 3 lines (Enter still speaks; Shift+Enter breaks a line). Give it the full tray width on its own row, with Speak beside it. Move "They said" and "Words" into a segmented row above ("Reply | They said | Words") or into the thread area; the "Type a reply" label sitting among buttons reads as a label for them. Keep label text at 16 px or more.

### [P1] F6. Emergency and the main icons lose their words on wide screens
- **Screen:** conversation at 1280 wide; also whenever "Stop" is shown (Ask OnBeat).
- **Screenshots:** `desktop-light\09-09-main-replies.png` (left rail: an amber siren and a stethoscope with no text; top bar: eye-slash, sparkle, "...", all without text); `desktop-light\20-16-ask-approval.png` ("Emergency" shrinks to a small pill next to "Stop"); phone shows the word.
- **Principle:** P4, P9, P20.
- **What a user would feel:** the same safety control looks different on a phone and a laptop, and four of the top-bar controls need to be decoded. For aphasia, an unlabelled stethoscope ("Situation") or eye-slash ("Off the record") is a guessing game.
- **Fix:** `components/emergency-card.tsx` (`showWord` logic around line 118) comment says the bar must stay one row; the desktop rail has room: make the rail 72 px wide with the icon over a 14-16 px word ("Emergency", "Situation"). In `components/context-bar.tsx` show text next to the icons at 1280 ("Off the record", "Ask OnBeat"; the "..." button becomes "More") because there is ample space between 1152 and 1280 px. The collapse to icon-only under the Stop button should keep the word and shrink the Stop label instead.

### [P1] F7. Emergency is unavailable during setup, and setup is a long gate before the app works
- **Screen:** first-run, six steps.
- **Screenshots:** `phone-light\01-01-setup-name.png` to `06-06-setup-people.png`; `small-phone-light\01-01-setup-name.png`. Step 6 is about 1360 px tall (two stacked forms plus buttons).
- **Principle:** P20, P13, P14, P7.
- **What a user would feel:** someone who lost their voice last week and needs to speak now meets a six-step questionnaire; the only escape is "Try a demo first" (which is not their profile). The siren is not on any setup screen, and the gear is the only control.
- **Fix:** `components/profile-setup.tsx`: after step 1 (name) show "Start talking now. Finish setup later." as a secondary button on steps 1-6; put the Emergency button in the setup top bar; keep Next buttons from being grey-disabled with no explanation (see F14). Preselected radios (Yes easily / Both hands / Touch) save effort but make Skip ambiguous: Skip on step 3 jumps to the voice step; label it "Skip these questions".

### [P1] F8. Words picker: key action below the fold, order moves, no grouping
- **Screen:** Words (keyword composer).
- **Screenshots:** `phone-light\11-10-words.png` (list opens scrolled; first row cut; "Speak my words" peeks under the composer), `extras-phone-light\01-words-top.png`, `02-words-bottom.png`, `small-phone-light\11-10-words.png`, `desktop-light\11-10-words.png`.
- **Principle:** P3, P6, P8, P14.
- **Measured:** on 390x844 the tray scrolls (scrollHeight 994 vs 424 visible) and "Speak my words" is at y=1194 (viewport 844), so at least one scroll is needed to speak; at 320x640 it is at y=1312 with a 224 px viewport tray. The grid starts with words taken from the partner's line ("dad", "feeling", "today", "want"), followed by the person's profile words ("Dave", "Stroke", "Sam") and then the fixed core words, in one flat 28-chip grid. The first group changes with every partner line.
- **What a user would feel:** the chip they used last time is somewhere else this time; their own name and "Stroke" appear as if vocabulary; the button that actually says the words is not visible.
- **Fix:** `components/keywords-composer.tsx`. Show fixed core words in fixed positions in grouped rows (People, Feel, Need, Places) so a position can be learned; put partner-derived suggestions in a separate short row labelled "From what they said" above; do not place profile words (name, condition) as chips unless the person pinned them. Make the selected words, "Make sentences" and "Speak my words" a sticky strip at the bottom of the panel (above the composer), and keep the type field's focus ring from jumping the panel's scroll position (open at the top).

### [P1] F9. Read a letter or form: stale status and a wall of text
- **Screen:** Read a letter or form, after uploading the fixture discharge summary.
- **Screenshots:** `phone-light\16-13b-read-letter-result.png` (a 13-line, 20 px paragraph containing dates and three medicines; "Working out what it says..." still shown above "What it says"); `phone-dark\16-13b-read-letter-result.png` (stuck on "Working out what it says..." with the result not yet shown).
- **Principle:** P8, P10, P12, P7.
- **What a user would feel:** the very task where aphasia users most need chunking (dates, doses, what to do next) gets a single dense paragraph; the "Working out..." message contradicts the result below it.
- **Fix:** `components/read-fill/read-fill-screen.tsx` line 149 chooses the status string by `reading`, `started` and `working`; clear it as soon as there is text, and announce "Done" once. Render the result as 3 labelled blocks with one short sentence each, at 20 px with 1.5 line spacing: "What this is", "What you need to do" (a bullet list with a tick box per action), "Dates and numbers" (bold, one per line). Add "Show the original" as a collapsed section. Keep a 16 px "Check this against the original" line near medicine doses.

### [P1] F10. Approval card is accurate but heavy for a tired person
- **Screen:** Ask OnBeat, "Needs your OK".
- **Screenshots:** `phone-light\20-16-ask-approval.png` (about 1000 px tall card), `phone-dark\20-16-ask-approval.png`, `desktop-light\20-16-ask-approval.png`.
- **Principle:** P11, P14, P10, P19.
- **Observed:** three lines each carry a checkbox (32 px), an "Edit" and a "Remove" button, plus a 14 px provenance sentence; then "Save on this phone" and "Don't save". That is 10 interactive controls for 3 lines. The card heading says "Words to hand over" (system language). On the desktop screenshot the button still says "Save on this phone". While the card is waiting, "Emergency" shrinks to an icon (F6).
- **What a user would feel:** it is clear and honest, but a person with fatigue will either tick everything without reading (approval reflex, see note section 4.1) or give up.
- **Fix:** `components/ask/approval-card.tsx`. Show provenance as a 16 px tag with an icon ("You said this" with a check; "OnBeat wrote this" with a spark) and move the long explanation behind a tap on the tag. Make "Edit" the default tap target on the line and put "Remove" in an overflow action. Set the button to "Save 1 line" (counts the ticks). Use the device noun ("on this computer" or "on this phone" from `matchMedia`). Replace "Words to hand over" with "Lines to save". Make the checkbox 44 px with the whole row clickable. Do not show the same instruction twice ("Tick the lines..." appears twice when the model supplies a note; the card should drop its own if the note says the same).

### [P2] F11. "Thinking..." state says two different things
- **Screen:** conversation, after a partner line, before replies.
- **Screenshots:** `phone-light\08-08-main-partner-line.png`, `phone-dark\07-07-main-empty.png` (compare).
- **Principle:** P10, P12, P22.
- **Observed:** the status is "Thinking..." while the body still says "Replies show up here when someone talks to you, or as you type." in muted grey over a tall empty block, then replies pop in.
- **Fix:** `components/reply-list.tsx` line 105: when the cue is `thinking`, show three static placeholder rows of the same height as replies (no shimmer) and the text "Thinking of replies..."; keep the instruction copy only for the empty state. Keep the reserved height so nothing jumps.

### [P2] F12. Disabled buttons look broken and do not say why
- **Screens:** setup step 1 ("Next"), Ask ("Send"), Words ("Speak my words", "Make sentences").
- **Screenshots:** `phone-light\01-01-setup-name.png`, `phone-light\19-16a-ask-empty.png`, `desktop-light\11-10-words.png`.
- **Principle:** P17, P10.
- **Observed:** `components/ui.ts` uses `disabled:opacity-60`, which turns the dark fill into a washed grey with white text about 3:1 and no explanation; "Speak my words" grey on grey.
- **Fix:** keep the button at full contrast and add a one-line reason beneath ("Type your name to continue", "Pick a word to speak"), or use `aria-disabled` with the same reason. WCAG exempts disabled controls from contrast, but people with low vision still need to find out what to do.

### [P2] F13. Many borders are 10% ink, so buttons rely on shadow and fill to read as buttons
- **Screens:** secondary buttons ("Back", "Skip", "Close", "Words", "They said"), reply cards, chips, in light and dark.
- **Screenshots:** `phone-dark\03-03-setup-abilities1.png`, `phone-dark\20-16-ask-approval.png`.
- **Principle:** P17 (SC 1.4.11).
- **Observed:** `--edge` is `rgb(21 35 59 / 0.1)` in light and `rgb(232 237 244 / 0.08)` in dark; `--elev-lift` is `none` in dark. Secondary buttons then differ from the card only by a raised fill (about 1.15:1 in dark). Bold labels make them findable, but a low-vision user cannot tell where a button starts. Native radios and checkboxes in dark use a 1 px grey rim.
- **Fix:** add `--edge-strong` (about 3:1 against surface, e.g. `#7f8ea3` light-theme equivalent, `#6f819b` dark) and use it for interactive controls (`secondaryButton`, `quietButton`, chips, reply cards); keep `--edge` for decorative dividers. Re-check with axe and pixel samples.

### [P2] F14. Small text (14 px) carries status and instructions
- **Screens:** main (5 text nodes at 14 px: "Waiting", "Ready", "Using the basic voice", "Type a reply", reaction label), Settings (5), setup hints, approval provenance.
- **Principle:** P8.
- **Fix:** raise the smallest text token (`--text-label` is 1rem; the 14 px nodes come from a smaller utility) to 1.125rem (18 px) for anything a person needs to act on, and keep 14 px for nothing. Reaction chips "Mm-hmm" and "Thank you" are 40 px high; make them `min-h-12`.

### [P2] F15. Dismissible banner takes the best screen space at first launch
- **Screen:** conversation right after setup.
- **Screenshots:** every `07-07-main-empty.png`; `phone-light\07-07-main-empty.png`.
- **Principle:** P6, P7, P10.
- **Observed:** "You can add or change notes any time from your profile menu." fills about 110 px on a phone, above the empty-state prompt, and returns after setup. It is information the person does not need yet.
- **Fix:** `components/conversation-screen.tsx` line 791 (`dispatch({ type: "notice", ... })`). Remove it from the main screen; put the sentence on the empty state or in the "Your notes" screen. Never show a notice on a screen under 700 px high (see F1).

### [P2] F16. Settings is one long sheet with 74 controls
- **Screens:** Settings sheet.
- **Screenshots:** `phone-light\12-11-settings.png`, `small-phone-light\12-11-settings.png` ("Match this device" wraps to three lines at 320).
- **Principle:** P7, P14, P4.
- **Fix:** `components/settings-panel.tsx`: split into 4 short pages with a visible back arrow: Look (theme, caption size), Voice, How I press (scan/dwell), Privacy and data. Replace the four-segment theme control with a vertical radio list on narrow widths so labels never wrap to three lines.

### [P2] F17. Two ways to close, and sheet layout is left-heavy on wide screens
- **Screens:** Emergency and Share sheets at 1280, Emergency at 390.
- **Screenshots:** `desktop-light\14-12-emergency.png`, `desktop-light\17-14-share.png`, `phone-light\14-12-emergency.png`.
- **Principle:** P22, P7.
- **Observed:** the Emergency card has an X and a "Close" button; the sheet is full width at 1280 with the title at the far left while the Share body is centred in 640 px; "Say it again" orphans onto a second row on phones.
- **Fix:** `components/sheet.tsx`: cap sheet width at 40rem on wide screens and centre it; drop one of X / Close (keep the word button, make it the same height as "Stop speaking").

### [P2] F18. Quick Setup defaults and the "Someone new" and "No place set" chips read as negatives
- **Screens:** top bar, all sizes.
- **Principle:** P10, P22.
- **Observed:** `components/context-bar.tsx` lines 29 and 33 label the defaults "No place set" and "Someone new". These look like warnings on every screen.
- **Fix:** "Anywhere" and "Anyone" (or "Place: any" and "With: anyone"); show the chip in the normal weight and reserve a stronger style for a set value.

### [P2] F19. Programmatic focus on step headings draws a boxed ring
- **Screens:** setup steps.
- **Screenshots:** `phone-light\01-01-setup-name.png` ("Set up OnBeat" boxed in ink and amber).
- **Principle:** P22.
- **Fix:** headings that receive focus on step change should use `tabIndex={-1}` with `outline-none`; keep the focus-visible ring on interactive controls only. Announce the step through the live region the app already has (`components/announcer.tsx`).

### [P2] F20. One axe landmark warning
- **Screen:** conversation, all sizes.
- **Observed:** axe `region` (moderate): `select[aria-label="Situation"]` is outside any landmark.
- **Fix:** wrap the context controls in `<nav aria-label="Where and who">` or `role="region"` in `components/context-bar.tsx`.

### [P2] F21. Quick phrases occupy a large share of the tray and compete with replies
- **Screens:** conversation, 390 and 1280.
- **Screenshots:** `phone-light\07-07-main-empty.png`, `desktop-light\07-07-main-empty.png`, `desktop-light\09-09-main-replies.png`.
- **Principle:** P7, P21.
- **Observed:** five hold phrases ("Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said.") wrap onto three rows and take about as much height as two replies; two further reaction chips sit at the top ("Mm-hmm", "Same here") and repeat "Mm-hmm" a second time.
- **Fix:** one row of 3-4 holds as a fixed horizontal strip (fixed positions, user-reorderable), with "More" for the rest; remove duplicate "Mm-hmm" between the two quick groups; keep each at 48 px.

---

## 4. Visual polish

What reads as polished: the type (Atkinson Hyperlegible) and scale are consistent; reply cards are large and calm; the amber and navy palette is coherent in both themes; spacing in the setup screens is generous; radii are consistent between controls and cards; dark mode tokens are well chosen (ink on ground 15.1:1, muted 8.7:1).

What holds it back:

1. **No single focal point on the main screen.** On phone the Emergency pill (solid amber with a dark outline) is the loudest element, ahead of replies and Speak; on desktop, seven equal-weight top-bar controls (place, person, eye-slash, Listen, sparkle, more, profile, gear) compete. Make "Listen" and "Speak" the two strongest elements and reduce the rest to one quiet row.
2. **Top bar density.** Two rows on phones (logo, Emergency, menu; then two chips and Listen), with the chips taking 68 px because their labels wrap. Hierarchy would improve with one row: Emergency, Listen, menu; "Where and who" moves into the menu or a single line under the thread.
3. **Banner as chrome.** The dismissible banner reads like an error strip and visually outweighs the partner's words; see F15.
4. **Tray anatomy.** A status pill, a reaction row, replies, quick phrases, a label, two mode buttons, a field and Speak is eight bands in about 420 px. Group: status and reactions together, replies, composer (field plus Speak), then "They said / Words / phrases" as a segmented control. This is also the fix for F1 and F5.
5. **Desktop use of space.** At 1280 the left 55% is empty below a small partner caption and the right tray is 430 px wide; the partner's caption could be much larger (this is a communication app: the caption is what a partner reads aloud). Consider a 3/5 + 2/5 split with the caption at the `caption` size token (2 rem) at all widths and a caption "history" strip.
6. **Icons.** A single icon family (Phosphor) is used consistently, but several are generic (sparkle for Ask, stethoscope for Situation, eye-slash for Off the record). With the words added (F6) they work.
7. **Disabled states and low-contrast borders** (F12, F13) make some screens look unfinished compared with a modern product; fixing them lifts perceived quality more than any new styling.
8. **Copy polish.** "Words to hand over", "Someone new", "No place set", "Using the basic voice" (unexplained), a duplicated instruction on the approval card.
9. **Trust cues that already work and should be kept:** every privacy sentence is plain and specific ("They are deleted when you stop sharing, or after 2 hours at most. They are never logged."). Shorten and set it at 16-18 px with a "Details" disclosure so the primary button is not reached through a paragraph.

---

## 5. Ranked top 10

1. **F2** Dark-mode "Call 911" is illegible. One-line CSS fix, safety critical.
2. **F1** Replies are invisible on small or short screens (320x640 and keyboard-open).
3. **F3** Large text (150-200%) pushes Speak off screen and truncates chips.
4. **F4** Focus lands behind the sticky composer (quick phrases and replies on keyboard and switch).
5. **F5** Type box is small, single-line and hides what was typed.
6. **F7** No Emergency and no "start now" during six-step setup.
7. **F6** Emergency and main icons lose their words on wide screens.
8. **F8** Words picker: Speak below the fold, moving positions, no grouping.
9. **F9** Read a letter: stale status and a wall of text.
10. **F10** Approval card: ten controls for three lines, jargon, wrong device noun.

## 6. Counts

P0: 3 (F1, F2, F3). P1: 7 (F4 to F10). P2: 11 (F11 to F21). Total 21.
