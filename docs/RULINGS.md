# Rulings made while building the OnBeat harness

Every judgement call made during the build without asking, in the order made, each with what it costs if it was the wrong call.
Source of truth: the build ledger (.superpowers/sdd/2026-10-29-onbeat-harness/progress.md). Later rulings supersede earlier ones on the same topic
(for example the final "You said this" rule is the verbatim whole-turn rule, and Emergency scan order is Replies first, Emergency last).

1. run Wave 1 tasks 1-5 in parallel worktrees (onbeat-wt/hw-tN, branches hw/tN) against the skill's no-parallel rule — user asked for many agents and speed; file overlaps are textual and resolved at merge — cost if wrong: merge conflict rework.
2. proceed to execution without a plan-review pause — user said "Plan and do it yourself" — cost if wrong: plan rework later.
3. models — Sonnet implementers for T1-T5, Opus implementer for T6 (agent/policy is safety-critical design); Sonnet reviewers; Opus final review — cost if wrong: extra spend or weaker T6.
4. Task 2 short-screen CSS gated to height<700 AND width>=640px (brief said height<700) — upright phone tests broke otherwise — cost if wrong: short landscape phones under 640px wide get no tray scroll
5. Task 3 union type named EngineChoice instead of VoiceSource — VoiceSource already exists in voice/messages.ts — cost if wrong: a rename later
6. Task 5 maxReplyWords takes min(table, language-pack limit) so full = 15 not 25 — pack limit already tuned for speech — cost if wrong: shorter full-mode replies
7. Task 5 check-in Skip remembered per tab (sessionStorage) — brief says Skip stores nothing — cost if wrong: asked again in a new tab same day
8. start Task 9 (partner view) and Task 11 (input adaptation) before Task 6 merges — neither consumes Task 6 interfaces except optional hooks (T9 marks partner text untrusted; T11 covers Task 7 cards "when present") — cost if wrong: small follow-up wiring after T6/T7 merge
9. Task 6 approval token = HMAC(sessionId + canonicalJSON({tool,args})) plus actionId, 2 h expiry and warned flag — single-use per action, identical later action re-approvable — cost if wrong: token format change later
10. Task 6 signing sessionId = cookieSessionId:clientConversationId — client can't read HttpOnly cookie — cost if wrong: tokens bound more tightly than needed
11. Task 6 cap 4 tool calls per step in code — qwen asked for up to 20 — cost if wrong: multi-tool plans take more steps
12. Task 6 deviation 5 accepted (partial text from failed model stays before fallback answer) — rare path — cost if wrong: odd joined text after a provider failure
13. Task 11 stop priority — while speaking/running/approval pending, stop controls + cards scan first and a persistent Stop sits in the scan bar — spec "stop reachable on every screen" outranks plan's cards-last order — cost if wrong: scan order differs from plan
14. Task 8 Words toggle mounted below the type row instead of beside the composer — six e2e layout failures otherwise — cost if wrong: toggle placement differs from brief
15. Task 13 upload limit 4 MB (spec said 10 MB) with in-browser photo downscale to 1600 px JPEG — Vercel function bodies cap ~4.5 MB — cost if wrong: large scanned PDFs over 4 MB rejected
16. Task 13 whole PDF sent to vision as one file part instead of per-page images — cloud vision accepts PDFs — cost if wrong: local vision models can't read scanned PDFs
17. Task 13 untrustedOrigin extended to email recipients — brief's injection case needs it — cost if wrong: none
18. Task 7 off the record also means the Ask OnBeat conversation is not stored (IndexedDB) — spec: off the record never persists anything — cost if wrong: an Ask chat started off the record is lost on reload
19. off the record also skips ledger writes for actions approved then — off the record keeps no record — cost if wrong: authorship record has gaps for off-record actions
20. "Include the conversation so far" may send context while off the record — explicit tick; replies already reach AI off record — cost if wrong: partner words reach the model during an off-record chat
21. Task 7 changed Task 11 thread inline Stop to non-priority (global Stop is first target) — two priority stops cost a switch user an extra step — cost if wrong: none
22. Task 8 Words toggle beside the type box on wide two-hand layouts, own row otherwise — tray height and 320 px/left-hand layout tests — cost if wrong: placement varies by screen
23. Task 14 episodes are the person's own lines joined verbatim ("Told <name>:" lead), no model paraphrase — safest way to keep the person's words — cost if wrong: episodes are longer and less tidy
24. Task 10 emergency button gets its own "emergency" scan group right after replies (not priority "stop", which would make Stop press Emergency) — cost if wrong: switch users need a step or two to reach Emergency
25. emergency button visible on every main view once a profile exists (not setup/demo-picker) — spec "always visible" — cost if wrong: extra chrome on secondary screens
26. Task 12 script.prepare changed from draft/server to local/client (approval-gated, browser saves after approval) — brief assumed local tier — cost if wrong: tool contract differs from Task 6's original
27. start Tasks 15-17 before Tasks 10/12 merge — independent files (legal/landing, monitoring, research) — cost if wrong: small merge conflicts
28. off the record = no ledger appends anywhere (scripts, keywords too); explicit editor/approved saves still allowed — cost if wrong: authorship record gaps
29. Task 17 export drops ledger textHash — brief's 40-char string cap rules out SHA-256, and short-phrase hashes are guessable — cost if wrong: lab can't match entries across exports
30. Task 16 Sentry via a scrubbed envelope fetch instead of the SDK's beforeSend — no SDK bytes, no breadcrumbs/extras — cost if wrong: fewer Sentry features
31. "Did you mean?" limited to the open panel's controls (out-of-brief fix) — controls behind a modal can't be tapped — cost if wrong: none expected
32. below 1152 px the header has a second "context" row (Listen + where/who) while the controls row stays < 90 px — one row at 768 would bury Listen/Ask/Settings in menus — cost if wrong: taller header on tablets
33. UX-10 scan order Replies → Floor lines → Type → Menu → Emergency; in auto-scan Emergency needs a second press within 3 s (step mode one press) — accidental alarm by a mistimed press is worse than one extra press — cost if wrong: emergency one press slower for auto-scan users (supersedes earlier "emergency group right after replies")
34. UX-16 ledger records every spoken line content-free (time, mode, source); words only with "keep my words"
35. UX-03 study join hidden until NEXT_PUBLIC_STUDY_CONTACT and NEXT_PUBLIC_STUDY_REB are set
36. UX-22 emergency keeps speaking on press (deliberate); add "Check your emergency message" in Settings; Stop speaking first, labelled Close second
37. WP1 (Ask/notes trust gate) implemented on Opus — safety-critical; WP2–WP6 Sonnet
38. UX-16 ledger call sites entirely in WP2 using existing appendLedger; WP4 only updates consent/export wording and must not edit src/harness/ledger — avoids cross-package dependency — cost if wrong: none
39. WP4 partner captions labelled from Maria's view ("Your words") since captions are the partner's speech, not the sharer's — finding text was wrong — cost if wrong: label wording
40. dwell on Emergency needs a second dwell within 3 s (direct tap stays one press) — accidental hover must not raise the alarm — cost if wrong: dwell users take longer to call for help
41. default speech ability stays "none" ("I can't use my voice (I type or pick)") — AAC app; skippers most likely type to talk — cost if wrong: speaking users must untick once
42. energy check-in from a profile's second day (not after first spoken line) — keeps first use fast, simpler — cost if wrong: no check-in on day one
43. UX-07 Yes/No ordering skipped for health/identity/consent questions — C7 guard must keep unbacked yes/no answers out — cost if wrong: "Are you in pain?" offers no Yes/No unless noted
44. phone reply text 20 px / floor chips 14 px in two rows (not 22/16) — larger sizes squeezed the thread to ~40 px — cost if wrong: slightly smaller text than the design review asked
45. WP1 strict tagging — lines not from the person's own messages (incl. helper lines and lines from notes) start unticked — the person is always the author — cost if wrong: one extra tick for helpful lines
46. strict tagging applies to every tool that saves or sends text (incl. handoff/call/reminder); note-derived lines tagged "From your notes" and unticked; approved kept ⊆ proposed (+ edited) re-checked server-side incl. word limit — cost if wrong: extra ticks
47. "Can you confirm your birthday, please?" goes to the model (still guarded) rather than widening isSensitiveQuestion — safety gate untouched — cost if wrong: that phrasing gets a slower model answer
48. "You said this" is conservative — same clause of one user turn, identical polarity/limiter/comparative word sets, comparison order kept, ties → latest turn; else added — cost if wrong: more unticked lines
49. emergency-card text (saved by the person) counts as their own words, so emergency SMS lines from it arrive ticked — cost if wrong: none (person authored it)
50. "You said this" = same meaning both directions (bidirectional content coverage within one clause, equal multiset of negation/limiter/modal/hedge/tense words, comparison order kept, no and/or split, later contradicting clause → added); every other AI line needs the person's tick — word-list patching can't close the gap; authorship tool should ask — cost if wrong: more taps per card for telegraphic input
51. titles exempt from meaning-word rule if their words appear in order in one user turn; else "My script, <date>"
52. notes-from-document rejects medicine notes naming >1 medicine
53. emergency message counts as the person's own words only if they saved a non-default message
54. one-hand reply cards 75% width aligned to the active hand (not 50%) — long replies wrapping 4–5 lines hurt aphasia readers — cost if wrong: slightly longer reach
55. "You said this" = near-verbatim ORDERED match: the line's normalised token sequence (content words, numbers, negations, modals, tense/question words incl. "?", in order) equals one clause's sequence, allowing only I/me/my↔self shift, copula/article differences and contraction expansion; any LATER turn sharing a content word, or a retraction ("no", "that's wrong", "ignore that", "actually…"), makes earlier lines added — cost if wrong: more unticked lines, never wrongly ticked
56. titles must be a contiguous span of one clause with no negation/modal in that clause, else "My script, <date>" (date from localNow, else omitted)
57. medicine notes — dose and frequency must be adjacent in the same span for that medicine; a stretch containing stop/stopped/was/previously/discontinue/hold → note dropped
58. I/me/my ↔ you/your matched exactly (stricter than ruled) — safe direction — cost if wrong: a few faithful lines arrive unticked
59. "You said this" pre-tick ONLY when the line equals an ENTIRE user turn verbatim (normalising only case, whitespace, curly quotes, final . ! ) and no later user turn exists except pure agreement (yes/yeah/ok/okay/right/correct/that's right); lines with no content word never pre-ticked; everything else unticked. Lexical meaning-matching removed from the tick decision (may remain only as advisory tags) — word-matching kept leaking across 4 rounds; verbatim is provably safe — cost if wrong: most AI lines need a tick
60. medicine notes from documents are VERBATIM quotes of one document line ("From <file>: '<exact line>'"); dropped if the line has stop/stopped/discontinue/cease/suspend/pause/hold/omit/avoid/do not/not/no longer/previous/old/was/change/increase/reduce/switch/→/->/from/to-dose/range, or names more than one medicine, or is under a header containing those words — no recombination possible — cost if wrong: fewer medicine suggestions
61. remove the agreement exemption — ANY later user turn unticks a line (load-bearing safety; smallest change) — cost if wrong: a re-tick after any follow-up
62. notes-from-document no longer proposes medicine/dose notes at all (any note with a dose, a known medicine name, or medication/medicine/pill/tablet → dropped); allergy notes only as verbatim quotes of a line with no NOT_CURRENT word; remove the "allerg" quote-path bypass — header/section leaks can't be closed reliably; people add medicines themselves — cost if wrong: no medicine suggestions from documents
63. titles fall back to "My script, <date>" when the source turn has any digit/number word, hedge (allegedly/possibly/apparently/supposedly/hopefully/maybe/might/think) or cancel/change word (ended/cancelled/called off/skipped/changed/now/was/old) — cost if wrong: more dated titles
64. document notes start unticked, show their source and need the person's tick, so the residual is the person's own document line they choose to keep, not invented text; cheap partial (drop notes with milligram(s)/microgram(s)/gram(s)/take/daily/twice/times a day/every) goes into the final fix wave — cost if wrong: a stale medicine from the person's own letter saved after they tick it
65. every save/send card also offers the person's own last turn verbatim as a line (pre-ticked by the verbatim rule) — gives them their own words as a choice — cost if wrong: one extra line on cards. MAJOR: keywords sentences can drop a picked word / add a verb ("night" dropped) → require every picked keyword (inflections ok) in each sentence. MAJOR: "Did you mean?" fires after layout moves under the thumb (also Jordan) → suppress ambiguity check for ~700 ms after any layout shift of the target area; "Neither" must never discard typed text. Minor: Words toggle hides panel on re-press
66. add daily caps for keywords and document (and learn/assist/notes-from-document) in the final fix wave so spend is bounded; DEPLOY.md updated then — cost if wrong: heavy users hit a daily limit on Words/read-fill
67. cap values above chosen as ~10x a heavy real day — cost if wrong: a power user hits a cap mid-day (env-tunable)
68. accept "take" dropping notes like "take care" — cost if wrong: a harmless document note is left out
69. don't filter "weekly" (keeps "weekly physio" appointment notes) — cost if wrong: a weekly-dose note from a document is offered unticked
70. Emergency pill keeps speak-on-press; add a no-speak "Check my emergency message" in Settings — cost if wrong: accidental spoken help call when someone only wanted to look
71. Call 911 needs a separate confirm press (pointer and switch) — cost if wrong: one extra press in a real emergency
72. scan order Replies first, Emergency last — cost if wrong: switch user waits longer for floor lines
73. deafblind support = aria-live captions + optional vibration only; no braille/haptic-language work now — cost if wrong: deafblind users need a screen reader + braille display to follow captions
74. fold wave F (flaky e2e + perf) into the final-review fix dispatch instead of a separate wave — cost if wrong: one larger final fix round
75. contact call links stay one press (only 911 gets confirm) — cost if wrong: an accidental call to a saved contact
76. brief item 4 reversed — partner captions are the partner's own speech; label "What you said" / "What <Name>'s phone heard you say" (walkthrough misread) — cost if wrong: Maria briefly unsure whose words the captions are
77. past-dated document appointments dropped, not shown — cost if wrong: person never sees a missed appointment from the letter
78. an instruction turn ("text my daughter…", "/share …") is never pre-ticked; its content part is offered unticked — cost if wrong: one extra tick when the person's turn really was the message
79. in a held compound line, bare "Yes please."/"No thanks." stay held; only a yes/no naming the ordinary half's content word stands — cost if wrong: person must type to decline the tea
80. "Do take a seat"-style statements read as yes/no and get Yes/No fill — accepted, cost if wrong: an odd Yes/No offered to an instruction
81. agent daily quota counted per model step, default 300/day, step input capped ~24k chars — cost if wrong: long agent tasks hit the cap sooner
82. private mode refuses remote transcribe/speak (browser fallback) — cost if wrong: worse caption/voice quality in private mode
83. on Upstash error, expensive routes (agent/document/assist/learn/notes) fail closed; replies/voice/captions fall back to per-instance memory — cost if wrong: during an outage reply caps are per instance
84. Ask never opens offline → drop sw.js Ask precache — cost if wrong: Ask on a local model while offline won't open
85. crash fallback offers Emergency (speak + 911 confirm) — cost if wrong: none significant
86. every scan group ends with "Back"; a scanned-into text box gets "Done typing" + long-press blur — cost if wrong: one more step per group cycle
87. speech that fails is not recorded as spoken and says "Couldn't play the sound" — cost if wrong: none
88. health check keeps the strong model, max 8 per turn, charged per step; extra lines stay unticked — cost if wrong: long drafts get fewer health checks (but nothing extra is ticked)
89. instruction lead-ins ("I need to…") may turn a real line into an unticked fragment — accepted, cost if wrong: one extra tick/edit
90. failed speech → turn marked "Not played" + Try again; partner gets the line only after playback starts — cost if wrong: partner sees the line ~a moment later
91. an earlier person turn may lead a card only UNTICKED as 'You said this earlier' — cost if wrong: one extra tick
