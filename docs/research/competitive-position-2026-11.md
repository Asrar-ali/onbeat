# Is OnBeat now better than the AAC products we reverse-engineered? (10 Nov 2026)

Branch `roadmap-2wk` @ 5670b78. Written for the founder to decide what to build next. Blunt on purpose.

**Citation keys.** Research notes are in `Desktop/research_notes/OnBeat AAC market and roadmap/`.
- **T1** = `rea_competitor_teardown.md`
- **T2** = `rea_teardown_round2.md` (measured 22 Oct 2026 on an OLDER OnBeat)
- **L** = `competitor_landscape.md`
- **P** = `user_pain_points.md`
- **V** = `reddit_appstore_voices.md`
- **N** = `harness_user_needs.md`

Repo files are under `Desktop/onbeat/`:
- **README**, **DEPLOY** = `docs/DEPLOY.md`
- **SPEC** = `docs/superpowers/specs/2026-10-29-onbeat-harness-design.md`
- **UX** = `docs/ux/findings.md`
- **RUL** = `docs/RULINGS.md`
- **src/...** = code I grepped to confirm a feature exists.

---

## 1. Verdict

On the one thing OnBeat was built for, **OnBeat is now clearly better than every product we took apart**. That thing is: hear the partner, offer a few replies grounded in the person's own notes, and speak on a deliberate tap.
- None of Justspeek, Cboard, CoughDrop, Zip EasySpeak or AACKGDemo listens to the partner and replies from personal notes (T1 "Where OnBeat can win"; T2 §1b, §2.6).
- OnBeat was also the fastest in the set on the old build: first reply p50 0.52 s, against 2.5 s for Justspeek and 1.14 s for EasySpeak, with no main-thread freezes (T2 §1a).
- Since then it has grown a lot that none of them has: switch scanning and dwell, a partner view by QR, an emergency card, read-and-fill for forms, an approval-gated agent and an authorship ledger. Verified in `src/harness/input/`, `src/harness/partner/`, `src/harness/emergency/`, `src/components/read-fill/` and `src/harness/ledger/`.

**As a general AAC product it is not better.** It is a typing-first, English-only, stock-voice tool with no pictures or symbols, no camera eye or head tracking, no word prediction while typing, no personal or cloned voice, and no clinician or team view.
- Three of the targets are stronger on access methods or breadth.
- CoughDrop has eye gaze, head tracking and gamepad. Cboard has blink control. EasySpeak runs its AI offline.
- The closed apps we could only read about (Proloquo4Text, TD Snap, Lingraphica, Apple Live Speech) still beat OnBeat on polish, voices, funding path, phone-call use and clinical trust.

**Almost all the "ahead" evidence is old, self-measured or synthetic.**
- The head-to-head numbers come from one headless run on a fast Ontario connection, on a build that predates the harness (T2 §1a, §6).
- The 87% hit rate and 12% invented figure in the README are from September, on the model then in use.
- Newer local-model eval files exist (`eval/results/local-before.md` and `local-after*.md`; hit 93–95%, invented 0–1%). They are 1-vote, local-model-judged and local-model-generated, so they are not comparable (see section 3).
- **No real person with aphasia or limited hand use has used it.** UX findings were produced by 8 simulated personas against one shared slow local model (UX header).

**Honest position: best-in-class idea, unproven product.** The next build effort should go to what a stroke/SCI lab will hit in the first hour (pictures and fewer keystrokes for aphasia, clinician-readable output, voice identity), and to measurements that turn "probably ahead" into "measured ahead".

---

## 2. Feature matrix

**Legend for OnBeat's column in 2b.**
- **Better** = OnBeat is clearly stronger than the best teardown target on this row.
- **Same** = parity, or no clear winner.
- **Worse** = OnBeat has it but weaker.
- **Missing** = OnBeat does not have it and someone does.

Where no one has it and OnBeat does not either, I say "nobody".

### 2a. Who has what (compact; "?" = not examined; "-" = does not have)

| Capability | **OnBeat now** | Justspeek | Cboard | CoughDrop | Zip EasySpeak AI | AACKGDemo |
|---|---|---|---|---|---|---|
| Listens to partner (captions) | Moonshine in browser + optional Deepgram | - | - | - (browser speech recognition for lessons only) | - | Record button, server Whisper tiny; never worked (all Generate calls returned a canned fallback) |
| Reply suggestions | 3, from notes, last 4 turns, guards | 8 next-phrase, no memory, 2.5 s, not streamed | none | n-gram word prediction | 1 model sentence + templates, persona leaks | 3 via Gemini; broken at test time |
| Symbols / pictures | **-** (emoji-free text chips) | Emoji on phrases | Symbol boards (ARASAAC etc.) | Symbol boards | Emoji tiles | - |
| Switch / scan | Auto and step; dwell | - | Switch scan + blink eye control | Scan, dwell, eye gaze, webcam head tracking, gamepad | grid density only | - |
| Offline | Shell PWA; typing + device voice | - | SW precache works | - | Works including AI (266 MB model) | - |
| Privacy | no accounts, no analytics; text goes to LLM + TTS servers | anon account + Stripe on every load | GA gets every tapped word | consent-first, best | no analytics; anon Firebase | HF Space, no trackers |
| Price | free | EUR 7/mo | free + paid | free / USD 9 mo / 295 | free | free |

### 2b. Who has what (closed apps; from L and V, not inspected)

| Capability | **OnBeat now** | Proloquo4Text | Lingraphica Conversations | Ma-Talk AI | Voixa | TD Snap / TD Talk | Apple Live Speech |
|---|---|---|---|---|---|---|---|
| Listens + reply suggestions | Yes | No (Apple Writing Tools only) | Yes, own devices only, no memory across sessions | Yes, picture replies, kids | Yes, 5 text replies, no memory | No (R&D) | No |
| Personal memory | Notes in browser, suggested notes, doc import | Learns phrases | **None** by design | topic adaptation | None | TD Talk adapts, can turn off for private topics | No |
| Voices | 13 Chatterbox, 3 accents, English; device fallback | Acapela, Personal Voice, ElevenLabs? | Device TTS | Several | selectable | ElevenLabs (TD Talk) | Personal Voice |
| Phone/call use | **No** | Phone support praised (V Q7) | ? | ? | ? | ? | Yes, in calls |
| Access methods | switch, dwell | keyboard | touch/type | touch | touch | eye gaze, switch, head | OS-level |
| Price | free | USD 60–120 | device-bundled | USD 4.99/mo | credits | ~USD 100/yr or device | free |

### 2c. Row-by-row verdict with evidence

| # | Capability | OnBeat | Evidence note | Citation |
|---|---|---|---|---|
| 1 | Reply speed | **Better** (old build) | p50 0.52 s partner line to first reply, 0.62 s for all 3. Justspeek 2.5 s, EasySpeak 1.14 s plus a 0.4–1.1 s UI freeze per expansion. Not re-measured since the harness. Perf harness reports 43 ms first reply, but with mocked AI, so it is not network or model time. | T2 §1a; DEPLOY §7 |
| 2 | Suggestion quality | **Better**, but not clean | Notes-grounded; the only one that uses the partner line. T2 judged it best on 10 shared prompts but found asserted health claims ("No, I'm fine" about pain). Then fixed in code: health, identity and consent answers need backing notes or become "One moment, let me type that." Old eval: 87% hit, 12% invented. Newer 1-vote local eval: 93–95% / 0–1%. | T2 §1b; README "How it will work"; `eval/results/local-*.md` |
| 3 | Captions / listening | **Better** (unique among working web apps) | First caption ~0.7 s after a short line ends; partials ~2 s before long lines end. Moonshine first-pass is sometimes garbled; Deepgram corrects it when the user opts in. Tested only with clean synthetic speech. Hearing eval (AMI/CV/DEMAND) exists but WER is high on table-mic speech (Moonshine base 36%, Nova-3 about 11–15% on clear speech). | T2 §2.1; `eval/hearing/RESULTS.md` |
| 4 | Partner-facing view | **Better** (nobody else has it) | `/p/[code]` QR page: captions, typing indicator, tips, "type it to me", 2 h in-memory TTL. UX found trust problems and fixed them in WP4 (who is sharing, labels). Never tried with a real second person. | SPEC "Partner view"; UX UX-11..13; RUL 39, 76; `src/harness/partner/` |
| 5 | Switch / scanning | **Same as Cboard**, behind CoughDrop | Auto and step scan, scan groups, Back at the end of every group, Stop first, Emergency last with a second press. Cboard has switch scan too. Not tested with a real switch. | `src/harness/input/scan.ts`; RUL 33, 86; UX launch gate 6 |
| 6 | Eye gaze / head / blink | **Missing** | No MediaPipe or camera code anywhere. Dwell works only with whatever pointer the OS provides. CoughDrop has webcam head tracking, Cboard blink control. | grep of `src/`; T1 Cboard, CoughDrop "Access"; SPEC "Input adaptation" |
| 7 | Symbols / pictures | **Missing** | No pictograms. Keyword chips are text only. Symbol boards for children are an explicit non-goal. Every other web target has symbols or emoji. Aphasia needs more than text. | SPEC Non-goals; P §1 Stroke/aphasia; T1 at-a-glance |
| 8 | Word prediction while typing | **Missing** | Composer has no prediction. Keywords-to-sentence helps but is a different flow. CoughDrop n-gram; Proloquo4Text/Predictable's whole value. | grep `composer.tsx`; T1 CoughDrop; V Q2, Q6 |
| 9 | Voice quality | **Same** | Chatterbox lines are fast once generated, with 2–150 ms from tap to audio when pre-generated. Devices and OS voices are a fallback. Cboard offers Azure neural plus ElevenLabs. | T2 §2.1; README "Voices" |
| 10 | Personal voice / banking / BYO voice | **Missing** | No ElevenLabs, no Personal Voice, no cloning. 13 stock voices in 3 English accents. ElevenLabs is free for permanent voice loss and now table stakes across closed apps. | L Q4; grep: no "elevenlabs" in `src/`; P §3 Voice identity |
| 11 | Offline | **Same** (was Worse) | Service worker now exists; typing and the device voice work offline; replies, Chatterbox and Deepgram need the server. But `offline.spec.ts` "Ask opens offline" failed in the 9 Nov verification, so offline is unproven end to end. EasySpeak runs AI offline. | README "Offline"; DEPLOY §7; RUL 84; T2 §1a |
| 12 | Multi-language | **Worse / Missing** | One language pack (`en.ts`). Justspeek does 7 languages; Bravo, CoughDrop and Cboard more. | `src/lib/language-packs/`; T1 Justspeek |
| 13 | Documents / forms | **Better** (nobody in the set) | Read-and-fill: photo or PDF to summary, fields, answers proposed from notes, one approval per field, printable copy. Notes from documents unticked with source. Not a competitor feature anywhere we looked. Bureaucracy is a thin demand signal in N. | SPEC "Read & fill"; `src/components/read-fill/`; UX UX-02, 19; N §2 "Forms" |
| 14 | Emergency | **Better** than Justspeek SOS | Locale-based number (911/999/000/112), Call needs a confirm press, speaks a stored message in the device voice, scan-safe. No SMS or location. Justspeek hard-codes 112 and waits for cloud TTS. | `src/harness/emergency/numbers.ts`; RUL 33, 71, 85; T1 Justspeek SOS |
| 15 | Privacy | **Better**, with a caveat | No accounts, no analytics, content-free logging enforced by a test. Caveat: reply and voice text does leave the device (LLM provider, Modal, optional Deepgram), and the partner relay holds captions up to 2 h. Be exact about that. Cboard sends every spoken sentence to Google Analytics. | README "How it will work"; DEPLOY §1; T1 Cboard privacy |
| 16 | Price / no account | **Better** than Justspeek; **Same** as the free ones | Free, no account. Sustainability open: Alek shut down in June, and DEPLOY has per-1,000-request costs and caps. | README; DEPLOY §4; T1 Alek |
| 17 | Setup time | **Unknown** | Setup asks for a profile, voice and notes; seven questions on one screen were flagged. Demo link is quick. Never timed. EasySpeak's wizard is the comparator. | UX "Setup step 3"; README intro |
| 18 | Caregiver / clinician tools | **Worse** | Has research mode (consent, content-free export), ledger, document import, packs. Has no clinician dashboard, team reports or remote pairing. CoughDrop has team logs; EasySpeak has teacher pairing. | `src/harness/research/`; T1 CoughDrop, EasySpeak; P §5 |
| 19 | Platform / devices | **Same** | Browser on anything. 0.9–1.1 GB memory with models loaded; iOS Safari, Android and a real switch untested. | T2 §1a, §6; UX launch gate 6 |
| 20 | Phone-call use | **Missing** | Nothing that speaks into a call. Apple Live Speech does. A web app cannot inject audio into a call. | L Q3; P §2 Phone calls |
| 21 | Authorship / trust controls | **Better** | Approval cards signed per action, "You said this" tagging, verbatim-only pre-ticking, a ledger, off-the-record mode, E-stop. This answers AssistiveWare's authenticity concerns. It also adds taps. | SPEC "Policy layer"; RUL 59, 61; L Q6 |

---

## 3. Ahead, behind, unknown

### Clearly ahead

- **The core loop.**
  - Partner-aware, notes-grounded, streamed replies in about a second.
  - Nothing in the teardown set does this. Alek, the only web product that did, closed on 1 Jun 2026.
  - The closed products that do (Lingraphica, Ma-Talk, Voixa) are device-locked, picture-only for children, or iOS-only credits, and none keeps durable personal memory (L Q2).
- **Trust machinery.**
  - A reply guard, unticked-by-default additions, signed approvals and a ledger.
  - The competitors' failures here are public: EasySpeak invented "sick due to my ALS" (T2 §1b), and SafeSpeak is the only other tool that checks claims.
- **Access for partners and for the person's day.**
  - Partner view, emergency card, appointment packs, scripts, read-and-fill.
  - These are real differences. No teardown target has any of them.
- **Cost and privacy story.**
  - Free, no account, no trackers.
  - Writable as a promise, and checkable (T1 "Where OnBeat can win").

### Clearly behind

1. **No pictures or symbols.** A stroke lab will have aphasic participants (P §1: aphasia is "a poor fit for a typing-first app unless it adds speech, keyword or emoji input").
2. **No camera-based eye, head or blink control** (CoughDrop, Cboard have it).
3. **No word prediction or abbreviation expansion while typing.** For one-handed or slow typists this is the baseline expectation (V Q2).
4. **No personal or cloned voice, English only, 13 stock voices.** Voice identity is a repeated pain (P §3; N §1a).
5. **No clinician or team view.**
6. **Memory footprint is high** (0.9–1.1 GB with models loaded) on a tablet a rehab lab might actually hand out (T2 §1a).

### Unknown, and the measurement that would settle each

| Unknown | Measurement that settles it |
|---|---|
| Is OnBeat still fastest after the harness work? | Re-run the Playwright harness (`rea-work2/harness/m_onbeat.js`, `m_onbeat_listen.js`) against the current deploy on the same 10 prompts, plus a mid-range Android phone and an iPad. |
| Real invented-detail rate | Re-run `npm run eval -- --set test` on the default cloud model with the 3-vote `gpt-oss-120b` judge, claim check off, and hand-read every flagged reply. The newer local eval files are not comparable (1 vote, local judge). |
| Does the guard over-block? | In the same run, record the "replies blocked" share and how often "One moment, let me type that." replaces a useful answer. Tom-type health prompts included. |
| Caption accuracy in a real room | Record 20 real turns on a phone in a café and a clinic room, with accented and dysarthric speech from willing lab participants. Score WER and missed turns. The existing eval is read speech and meetings. |
| Is the offline claim true? | Fix and re-run `offline.spec.ts`; then do an installed-PWA airplane-mode test on iOS Safari and Android Chrome. |
| Can a real switch user finish a reply? | Session with a head or button switch user: time from partner line to spoken reply, taps, errors. |
| Do aphasic users get anything from text-only keyword chips? | 3 pilot sessions with people with aphasia (UX gate 9); count how many abandon the Words flow. |
| Cold-start TTS | T2 saw one 60.8 s 503 on first load. Run 20 cold starts over a week. |
| TTS over-generation | Count `/api/speak` calls per tap in the current build (was 54 calls for 4 taps in T2). |
| Memory on low-end hardware | Measure Chrome private bytes on a 4 GB Chromebook and an older iPad, Listen on. |

---

## 4. Features worth copying (ideas and behaviour only, never code, assets, names or branding)

**Reading the table.**
- Effort is relative to OnBeat's current codebase: S is a day or two, M about a week, L more than two weeks.
- **Top 5 for the first users** are marked with a star. The first users are a university stroke/SCI rehab lab: aphasia, limited hand use, switch users and clinicians.

| Rank | Feature | Who has it | Pain it solves | Effort | Risk |
|---|---|---|---|---|---|
| 1 ★ | **Picture or emoji cues on keyword chips and replies.** Optional, so adults are not infantilised. | Cboard, CoughDrop, Ma-Talk (symbols); Justspeek, EasySpeak (emoji) | Aphasia: "He doesn't type. He sends messages using emojis." (P §1 Stroke; N §1a). Text-only chips fail the people the lab will recruit. | M for emoji + a symbol set on chips; L for a full board | Symbol licences (check whether ARASAAC-style sets allow a commercial product); infantilising look (P §1, N §1a, "Many AAC apps feel like they're made for kids"). Ship emoji first. |
| 2 ★ | **Word and phrase prediction while typing, offline.** Local n-gram or dictionary, learning from the person's own saved phrases, never blocking the typed text. | CoughDrop (n-gram, cached in IndexedDB); EasySpeak (dictionary next words); Proloquo4Text (self-learning) | Slow or one-handed typing: fewer keystrokes (P §1 ALS WPM; V Q2: "The predictions are reliable"). Also the fallback when the LLM is slow (T1 Copy 7). | M | Wrong predictions are resented, especially drug names (V Q2, Percocet to "petticoat"). Never auto-accept; exclude medical words from silent correction. |
| 3 ★ | **Clinician and supporter output.** A content-free session summary (time to speak, undo rate, taps saved, which abilities used) as a printable/exportable page, plus a supporter setup mode where a clinician pre-loads notes and packs but the person approves what is spoken. | CoughDrop team reports; EasySpeak SLP pairing; Cboard cloud sync | Clinicians and caregivers are the installers (P §5); SLPs judge by rate enhancement (V Q6). The lab needs numbers it can put in a paper. | M (reuse ledger + `capacity-log.ts` + research export) | Must stay content-free by default (P: logging causes self-censorship). Remote pairing adds a server store; avoid it for now. |
| 4 ★ | **Voice identity: bring-your-own cloud voice and personal voice.** Let the person paste their own ElevenLabs key (stored on device, relayed per request, never logged) or pick a voice they already cloned. | Cboard (BYO ElevenLabs, lists cloned voices); TD Talk, Predictable, Grid, Spoken (ElevenLabs); Apple Personal Voice (OS only) | Stroke and SCI users who bank or clone a voice; "I sound quite robotic" (N §1a); 57% rate voice personalisation negatively (P §3). ElevenLabs is free for people with permanent voice loss (L Q4). | S to M (server proxy route plus a settings field and fallback) | Key handling (do not copy Cboard's client-side key); the relay sees the key per request; cloud text leaves the device (README must say so); cost if the free tier changes. |
| 5 ★ | **Show-to-partner full-screen text mode that works with no network or QR.** Large spoken line and caption, rotate toward the other person. | Speech Assistant (rotate text to the person opposite); Justspeek voice-note idea is related | Noise and failed apps: "Whiteboards and a rotate-to-show screen remain the fallback" (V Q3 Inferences). Works when the partner has no phone or the relay is down. Replaces pen and paper. | S | Low. Make sure it does not show suggestions the person has not chosen (authorship, P §4: partners attribute visible AI text to the user). |
| 6 | **Tone or pace control per spoken line.** A "calm / lively" or "slower" flick before speaking, using the voice server's existing style and rate settings. | AACKGDemo (mood slider, as a prompt idea); Avaz "expressive tones" (L Q1) | Flat voices: "comes out like I'm all hyped out or stressed" (P §3). Rodriguez: the AI voice "gets tired" on long text. | S to M | Needs real listening tests; the stock-voice quality ceiling is Chatterbox. |
| 7 | **Camera-based head or blink selection** in the browser. | Cboard (blink + dwell + scanning), CoughDrop (webcam head tracking), Turkish jaw/blink keyboard (T2 §3) | SCI participants with little hand use and no eye tracker (N §1d). | L | Works poorly in bad lighting, large model download, safety of accidental selection, and OS head/eye tracking (iOS, Windows) may already cover it (N §1d, ALS Forums). Try the OS route with the lab first. |
| 8 | **Recent-turns and provider-side caching, in-flight de-duplication.** | Bravo AAC (context cache, 180 s response cache, de-dupe) | Cost and speed at launch (DEPLOY §4). | S to M | Cache correctness; none for the user directly. Do it only if cost bites. |
| 9 | **Emergency extras:** "send my location by SMS" with the locale number, and a spoken stored message that never waits for cloud TTS (already true). | Justspeek SOS (SMS/WhatsApp with map link) | Emergency fallback when speech fails. | M | Location privacy; false triggering; medical-advice territory. Clinical review needed (UX gate 3). |
| 10 | **Shape or colour coding by word type** for readers with cognitive load. | Sayable | Aphasia and reading fatigue (N §1e). | S | Unvalidated; keep behind a setting. |
| 11 | **Per-location partner language** (partner speaks Spanish at the clinic). | Bravo | Bilingual users (P §3). | M | Needs a second recognition model and language pack. Later. |
| 12 | **Wake word / hands-free start of Listen.** | Bravo ("hey bravo") | Hands-free for limited hand use. | M | Always-listening privacy objection is documented (P §4, N §3). Prefer a big single "Listen" target for switch users. |

**Why the top 5 for the lab.**
- (1) and (2) fix the hardest input problem for the two groups they will recruit: aphasia and one-handed or slow typing. They also give the LLM-free fallback that T1 and T2 both recommend.
- (3) is what the lab itself needs to take the work seriously (rate, undo, taps saved, content-free).
- (4) is cheap and answers the loudest identity complaint, and the competitors already offer it.
- (5) is the smallest feature that rescues a bad conversation and replaces the whiteboard, which is the actual rival (P §6).

---

## 5. What not to copy, and why

1. **Anything that sends what was said to analytics** (Cboard's GA, Lovable/Tinybird, HubSpot/Clarity on Alek). OnBeat's promise is content-free monitoring, enforced by a test (README; T1 Avoid 1).
2. **Provider keys in the browser** (Cboard's Azure key, SafeSpeak, Glimpse, Bravo's demo password). Keep the server proxy (T1 Avoid 2; T2 §4 Keep 4). For BYO voice keys, relay per request, never log.
3. **Stripe or PayPal SDKs and fraud scripts on every page** (Justspeek, Cboard). Load payments only at checkout, if ever (T1 Avoid 3).
4. **Auto-downloading big models before consent** (EasySpeak's 266–275 MB). README says Kokoro now loads only on voice-server failure and never with data saver on; keep it that way (T1 Avoid 4; README "Run it locally").
5. **On-device 250M-parameter "AI" that rephrases keywords** (EasySpeak). It freezes the UI for 0.4–1.1 s, leaks personas into every sentence and invents medical claims (T2 §2.3, §1b).
6. **Eight suggestions at a time** (Justspeek). Scanning costs 12–21 s per turn at that scale (P §3 SpeakFaster). Three, or two in minimal mode, is right.
7. **Silent canned fallbacks and retired models** (AACKGDemo, Bravo, Glimpse, SafeSpeak). A visible "replies are offline" state beats pretending (T2 §4 item 6).
8. **Hard-coded locale and language defaults** (Justspeek's Polish, +48, 112). OnBeat's locale-based number is the right model (T1 Avoid 6, 11).
9. **Anonymous accounts created on load** (Justspeek, EasySpeak Firebase). No account is a core claim.
10. **Login-gated demos with shared passwords, and cloud-synced boards behind sign-in** (Bravo, FreeSpeech). Local-first is the point; do not add accounts for the sake of clinician tools in this round.
11. **Voice-first or wake-word control as the default** (Meta glasses, Bravo). It locks out the people OnBeat serves, and always-on mics are an objection from the research (N §3, L Q6).
12. **Child-style symbol boards as the main screen** (Cboard, CoughDrop, Ma-Talk). Adults call this infantilising (P §1, N §1a). If symbols come, they are an optional cue on adult words.
13. **Covering the whole AAC market.** Do not try to match Cboard or CoughDrop's full board editors and vocabularies. OnBeat's edge is the conversation loop plus trust, not breadth.

---

## Caveats to keep in mind

- The competitor numbers are single runs of headless desktop Chromium from one Ontario connection (T2 §6). Treat them as indicative.
- Closed-app rows come from store listings, vendor pages and search snippets (L and V). I did not run them.
- I confirmed OnBeat features by finding code, not by running the app. A feature that exists in code can still fail in practice (see UX launch gates 6 and 9).
- The README says the owner accepted the 87% / 12% eval numbers. They were not re-run on the current model, and `eval/results/local-*.md` is untracked, so I treated it as unverified.
- Eval files and the ARASAAC-style licence question are the two items I would verify first.
