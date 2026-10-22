# OnBeat Two-Week Roadmap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the "next 2 weeks" row of the research roadmap: safer, history-aware replies; a cheaper, faster voice path; an app that reloads offline; endpoints that can't be drained anonymously; a floor-and-backchannel bar; and privacy defaults the user chooses.

**Architecture:** Four workstreams run in parallel, each in its own git worktree and branch cut from `roadmap-2wk`, with disjoint file ownership. A fifth (measurement) runs after they merge, because it instruments their code. Each workstream is one task: the implementer writes a short task plan in its report, works test-first, and commits on its branch; a reviewer gates it; the controller merges into `roadmap-2wk`.

**Tech Stack:** Next.js 16.3 (App Router; read `node_modules/next/dist/docs/` first, per AGENTS.md), React 19.2, TypeScript, Vitest 5 + jsdom, Playwright 1.63, transformers.js 3.8, Orama, idb-keyval, zod 4. Voice server: Python on Modal (`voice-server/`).

**Spec:** `C:\Users\moham\Desktop\reports\OnBeat AAC market and roadmap.md`. The binding rows are C1, C3, C4, C6, C7, C8 and C9 in "Changes to what already exists", A1 in "Additions worth building", the five privacy rules under the changes table, and the "Next 2 weeks" row of the roadmap. Measured evidence is in `C:\Users\moham\Desktop\research_notes\OnBeat AAC market and roadmap\rea_teardown_round2.md`. This plan pins the values the spec leaves open; where they disagree, the spec wins.

## Global Constraints

- Node 24.x. Next.js 16.3.6: before using any Next API (proxy/middleware, metadata routes, headers, route handlers), read the matching guide in `node_modules/next/dist/docs/`.
- No new runtime dependencies unless the task names one. Optional services are called with `fetch`, not SDKs.
- Privacy rules (spec, verbatim intent): never send what the user says to analytics; never write users' prompts or lines to server logs; never put a provider key or password in client code or a URL; never leave an AI endpoint unauthenticated or unthrottled; never download a large model before the user agrees.
- Nothing new leaves the device beyond what each task states.
- UI copy is short, plain, sentence case, in the voice of the existing UI (`src/components/*`). No exclamation marks except the laugh backchannel.
- Accessibility: axe passes in light, dark and high-contrast themes (existing e2e helpers); everything works by keyboard alone; reply and floor-bar targets are at least 48 px tall; status changes go through the existing polite announcer.
- Existing users keep their data and choices. No setting a user has stored is silently changed.
- Every commit leaves `npm run lint`, `npm run typecheck` and `npm test` green. Logic gets Vitest tests; user-visible flows get Playwright tests where feasible.
- `npm run eval` needs API keys that are not present: do not run it. Say in the report which prompt changes need an eval run.
- Work only in your own worktree and branch. Commit locally; never push, never touch another worktree or `main`.

## Review Focus

1. **Network failure mid-conversation** (provider 5xx/429, model retired, cold-start 503, `navigator.onLine === false`): replies fall back to the user's phrases and speech to the device voice within the stated caps; nothing spins forever. Owned by Task 1 (replies) and Task 2 (voice); pinned by their failure-path tests.
2. **Non-Chromium browsers** (iOS Safari: no COEP `credentialless`, locked AudioContext, no Opus decode): features degrade without throwing. Task 2 pins audio unlock and format fallback; Task 3 pins service-worker registration being a no-op where unsupported.
3. **Guard false positives in ordinary talk** ("Do you want a bag?", "How are you?"): the health and consent stopgap must leave normal small-talk replies alone and must never rewrite a reply the user's own typed text backs. Task 1 pins both with tests.
4. **Existing users' stored settings and profiles**: new settings fields default without overwriting stored ones; the privacy sheet preselects stored values. Task 4 pins this with a migration test.
5. **Session cookie missing or expired on an API call**: the guard returns 401 with a JSON body, and the cookie is long-lived and sliding so an open tab doesn't hit it in practice. Task 3 pins expiry and refresh with tests.

---

### Task 1: Reply brain (worktree `onbeat-wt/reply-brain`, branch `ws/reply-brain`)

Spec rows: C3, C7 (stopgap), C9 (merged requests, backoff, "replies offline" state, dead-model handling).

**Files (owned):** `src/lib/suggest/**`, `src/lib/conversation/speculation.ts`, `src/lib/conversation/use-suggestions.ts`, `src/lib/conversation/reducer.ts` (history selection only), `src/app/api/suggest/**`, `src/lib/server/providers.ts`, `src/lib/server/claim-check.ts`, `src/lib/server/claim-filter.ts`, matching tests. Minimal exception: one small edit in `src/components/conversation-screen.tsx` to render the offline notice with the existing `notice-banner.tsx`.

**Interfaces:**
- Produces: request schema field `history?: { speaker: "partner" | "user"; text: string }[]` (max 4 items, each ≤300 chars, oldest first, excluding the current partner line). `useSuggestions` returns `replyService: "ok" | "offline"`.
- Consumes: nothing from other tasks.

**Requirements (pinned values):**
1. C3 history: the client sends the last 4 turns before the current partner line, both speakers, oldest first, each truncated to 300 chars. The prompt shows them under a heading `Recent conversation (oldest first):` with lines `They said: "…"` / `I said: "…"`.
2. C3 caching: all fixed instructions (rules, output format, reaction list) come before any per-request content, so two different requests share an identical prompt prefix that contains every rule.
3. C7 stopgap, part A: `extractClaims` also extracts doses with units (`\d+(\.\d+)?\s?(mg|mcg|µg|ml|mL|g|units?|tablets?|pills?|puffs?|drops?)`), medication names (a curated list of at least 150 common drugs including `percocet`, plus suffix rules for at least `-pril`, `-olol`, `-statin`, `-azole`, `-prazole`, `-cillin`, `-mycin`, `-sartan`, `-oxetine`, `-codone`, `-pam`, `-lam`), allergens (at least 25) and body parts (at least 40). Each must be backed by the cited notes, the partner line, the typed text or the context line, exactly like names and numbers.
4. C7 stopgap, part B: when the partner's line is a health, identity or care-consent question (pain, symptoms, allergies, medication, dose, breathing; date of birth, address, phone number, health card or OHIP number, insurance; consent, sign, agree to, permission, procedure, treatment), any reply that asserts the user's own health state, history or decision without a cited note or typed text backing it is rewritten to `One moment, let me type that.` At most one rewritten reply is kept; duplicates collapse. Ordinary questions are untouched.
5. C9 merged requests: at turn end, if an in-flight speculative request's text is a prefix of the final partner text missing at most 3 words, it is kept and no final request is sent; otherwise the speculative request is aborted and the final request goes out.
6. C9 backoff and state: after 2 consecutive reply failures (network error, 5xx, 429, 401), or immediately when `navigator.onLine` is false, `replyService` becomes `"offline"` and the client retries with backoff 5 s, 10 s, 20 s, 40 s, capped at 60 s. One success resets it. While offline, the conversation screen shows `Replies offline. Using your phrases.` and phrase matches keep working.
7. C9 dead models: a provider response that says the model doesn't exist or was decommissioned marks that provider unavailable for 10 minutes (separate from the 429 cooldown).
8. Claim-check bugs: the verdict parser matches the whole word `invented` only (so `not invented` is `ok`), and a 429 from the claim-check provider starts a cooldown for its Retry-After (30 s default, 5 min max) during which replies pass unchecked.

**Tests that prove it (names and assertions):**
- `request.test.ts`: "sends the last 4 turns oldest first, truncated to 300 chars, without the current partner line".
- `prompt.test.ts`: "two requests with different notes and history share a prefix containing every rule" (prefix length ≥ the rules block); "history renders under the heading with They said / I said".
- `validate.test.ts`: "drops a reply naming Percocet when no note mentions it"; "keeps a reply naming a medication the cited note mentions"; "drops '10 mg' unbacked"; "rewrites 'No, I'm fine' to 'Are you in any pain?' as 'One moment, let me type that.'"; "keeps 'No, I'm fine' when the user typed 'no'"; "does not rewrite replies to 'Do you want a bag?'"; "keeps a single rewritten reply when all three are unbacked".
- `speculation.test.ts`: "keeps an in-flight speculative request that misses at most 3 trailing words"; "aborts it when it misses 4".
- `client.test.ts` / `use-suggestions.test.ts`: "goes offline after 2 failures and backs off 5/10/20/40/60 s"; "goes offline at once when navigator.onLine is false"; "one success resets to ok".
- `providers.test.ts`: "a decommissioned-model error disables the provider for 10 minutes".
- `claim-check.test.ts`: "'not invented' parses as ok"; "429 starts a cooldown and replies pass unchecked".

**Report must list:** prompt changes that need `npm run eval` before deploy.

### Task 2: Voice path (worktree `onbeat-wt/voice`, branch `ws/voice`)

Spec rows: C6 (voice parts), C4 (Kokoro deferral).

**Files (owned):** `src/lib/voice/**`, `src/workers/voice.worker.ts`, `src/app/api/speak/**`, `voice-server/**`, `src/components/voice-status.tsx`, `src/components/voice-picker.tsx`, and in `src/components/reply-list.tsx` / `src/components/suggestion-card.tsx` only the hover/focus prefetch hooks. Matching tests.

**Interfaces:**
- Produces: the existing voice engine API stays source-compatible for callers (`speak`, `prepareReplies`, etc.). New: `prepareReply(text)` for single-line prefetch, used by the hover/focus hooks.
- Consumes: nothing from other tasks.

**Requirements (pinned values):**
1. The chosen-voice wait is capped at 2,000 ms (was 20 s). A provider error (HTTP error, network error, 503) falls back to the next voice immediately, without waiting out the cap.
2. Only the first reply's clip is pre-generated when replies arrive. The others are prefetched on pointer hover or keyboard focus of their card.
3. Clips are cached by voice id + speed + text (LRU, 50 entries). Concurrent requests for the same key share one in-flight promise.
4. Compressed audio: `/api/speak` accepts `format=opus|mp3|wav` and forwards it. The voice server encodes Ogg Opus (or MP3 if Opus is unavailable) when asked and keeps WAV as the default, so the deployed server keeps working. The client asks for Opus only when `canPlayType('audio/ogg; codecs=opus')` is truthy, otherwise MP3, and decodes whatever Content-Type comes back, WAV included. The voice server is not deployed here: the report says so and gives the deploy step.
5. iOS audio unlock: on the first `pointerdown` or `keydown` (capture phase, once), the audio context is resumed and a one-sample silent buffer plays.
6. Kokoro (about 90 MB) is not downloaded at startup. It loads only after Chatterbox fails or times out once in the session, and never when `navigator.connection?.saveData` is true. The device voice (`speechSynthesis`) covers any line while Kokoro loads or is skipped.
7. Keep warm: while the page is visible, ping the voice server's warm endpoint every 240 s (its scaledown is 300 s); stop while hidden. A failed warm call retries once after 5 s.

**Tests that prove it:**
- "falls back to the device voice after 2,000 ms when the clip isn't ready"; "falls back at once on HTTP 503".
- "pre-generates only reply 1 when three replies arrive"; "hover or focus on reply 2 prefetches it".
- "same voice+speed+text returns the cached clip; concurrent calls share one request"; "evicts the least recently used after 50".
- "requests opus when canPlayType says so, mp3 otherwise; plays a WAV response either way".
- "first pointerdown resumes the context and plays a silent buffer once".
- "does not load Kokoro at startup"; "loads Kokoro after the first Chatterbox failure"; "never loads Kokoro with saveData".
- "pings warm every 240 s while visible, stops while hidden".
- Playwright: "no Kokoro model request before the first spoken line" (route-intercept the model host).
- Python (if a test setup exists or is cheap to add with the server's existing deps): "format=opus returns audio/ogg; default returns audio/wav".

### Task 3: Platform — offline shell and endpoint hardening (worktree `onbeat-wt/platform`, branch `ws/platform`)

Spec rows: C6 (app-shell service worker), C9 (endpoint auth, quotas, cost floor), privacy rule "never write prompts to server logs".

**Files (owned):** `public/sw.js` (new), `src/app/manifest.ts` (new), `src/app/layout.tsx`, `src/components/sw-register.tsx` (new), `next.config.ts`, `src/proxy.ts` (new; use the file name Next 16 documents for request interception), `src/lib/server/guard.ts`, `src/lib/server/rate-limit.ts`, `src/lib/server/session.ts` (new), `src/lib/server/quota.ts` (new), `.env.example`, `README.md` (env and offline notes only), matching tests.

**Interfaces:**
- Produces: `guard(request)` keeps its current call signature so routes don't change; it now also enforces the session cookie and quotas.
- Consumes: nothing from other tasks.

**Requirements (pinned values):**
1. Service worker at `/sw.js`, registered only in production builds and only where `serviceWorker` exists. Navigations: network-first with a 3 s timeout, falling back to the cached page. `/_next/static/**` and same-origin static assets: cache-first. `/api/**`: never cached. Cache names carry a version; old caches are deleted on activate. Responses keep their headers, so COOP/COEP survive. `sw.js` is served with `Cache-Control: no-cache`.
2. Offline reload works: after one online visit, reloading with the network off renders the app, the composer works, and a typed line can be spoken with the device voice.
3. Web manifest via `src/app/manifest.ts`: name `OnBeat`, `display: "standalone"`, theme and background colors from the existing theme, an SVG icon (`sizes: "any"`) and a maskable variant.
4. Session cookie `onbeat_s`: `base64url(id.expiry)` + `.` + HMAC-SHA256 with `SESSION_SECRET`; HttpOnly, SameSite=Strict, Secure in production, Path `/`. Issued on page navigations by the proxy, at most 30 new sessions per IP per hour. Lifetime 7 days, sliding: the guard re-issues it when under 3.5 days remain.
5. The guard rejects API requests without a valid, unexpired cookie (401, JSON `{"error":"session"}`) and requests whose `Origin` doesn't match the host (403). A request with no `Origin` passes only if `Sec-Fetch-Site` is `same-origin`. In development without `SESSION_SECRET`, a random per-process secret is used and one warning is logged.
6. Quotas per session id (IP when no session): the existing per-minute limits, plus daily caps from env `DAILY_SUGGEST_CAP` (default 1500) and `DAILY_SPEAK_CAP` (default 600). If `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, counts live in Upstash via its REST API; otherwise in memory, as today. Kill switches `SUGGEST_DISABLED=1` / `SPEAK_DISABLED=1` return 503 `{"error":"paused"}`.
7. No route logs request bodies, prompts, user lines or partner lines. A Vitest test fails if any file under `src/app/api/` or `src/lib/server/` calls `console.log`/`console.info`/`console.debug` with a request-derived value (a static scan is enough).

**Tests that prove it:**
- `session.test.ts`: "round-trips a token"; "rejects a tampered token"; "rejects an expired token"; "re-issues when under 3.5 days remain"; "caps new sessions at 30 per IP per hour".
- `guard.test.ts`: "401 without cookie"; "403 on foreign Origin"; "no Origin passes only with Sec-Fetch-Site same-origin"; "503 paused when the kill switch is set"; "daily cap returns 429".
- `quota.test.ts`: "uses Upstash REST when env is set (fetch mocked)"; "falls back to memory otherwise".
- `no-logging.test.ts`: the static scan.
- Playwright `offline.spec.ts`: "reloads offline after one online visit and speaks a typed line with the device voice".
- Playwright: existing specs still pass with the cookie in place.

### Task 4: Conversation UX — floor bar, caption size, simple mode, privacy choices (worktree `onbeat-wt/ux`, branch `ws/ux`)

Spec rows: A1, C8 (caption size, simple mode), C4 (defaults, indicator, off-the-record, "what leaves this device").

**Files (owned):** `src/components/conversation-screen.tsx` (except Task 1's one-line notice), `src/components/floor-bar.tsx` (new), `src/components/privacy-sheet.tsx` (new), `src/components/settings-panel.tsx`, `src/components/settings-drawer.tsx`, `src/components/listen-control.tsx`, `src/components/they-said.tsx`, `src/components/thread.tsx`, `src/components/composer.tsx`, `src/components/context-bar.tsx`, `src/lib/settings.ts`, `src/lib/hearing/cloud-captions.ts` (default only), `src/lib/learning/**` (off-the-record and opt-in gating only), `src/styles/**`, `src/app/globals.css`, matching tests and e2e specs.

**Interfaces:**
- Produces: settings fields `captionSize: "s" | "m" | "l" | "xl"` (default `"m"`), `floorTone: "casual" | "polite"` (default `"polite"`), `autoHold: boolean` (default `false`), `privacyChoicesAsked: boolean`, `offTheRecord` (session-only, not persisted).
- Consumes: the voice engine's existing `speak` for bar lines (Task 2 keeps it source-compatible).

**Requirements (pinned values):**
1. A1 floor bar: a fixed, non-LLM row always visible on the conversation screen, separate from the LLM reaction bar. Five items. Polite: `Please wait, I'm typing.` / `Mm-hmm.` / `Ha!` / `Wait, I have more.` / `Going back to what you said.` Casual: `Hold on, typing.` / `Mm-hmm.` / `Ha!` / `Wait, more coming.` / `Back to that.` One tap speaks instantly and adds the line to the thread as the user's. Tone is set in Settings.
2. Auto-hold (setting, default off): when the user starts typing while the partner is mid-turn, the hold line is spoken once per partner turn.
3. Caption size: `s` / `m` / `l` / `xl` scale the partner caption and thread text to 0.875 / 1 / 1.25 / 1.5 times the current size. Default `m` (unchanged look).
4. Simple mode: expose the existing simple-language mode as a Settings toggle labelled `Fewer, simpler replies` (setting `simpleLanguage: boolean`, default `false`), passed as the `simpleLanguage: () => boolean` dep of the `SuggestClient` built in `conversation-screen.tsx` (around line 214). Don't change `src/lib/suggest/**` (Task 1 owns it).
5. C4 defaults: for users with no stored choice, Clearer captions and Suggested notes default to off. The first time Listen is pressed, a one-time sheet explains what leaves the device and offers both toggles: off for new users, stored values preselected for existing users. Nothing changes until the user confirms. The sheet then sets `privacyChoicesAsked`.
6. Indicator: while listening with Clearer captions on, the listen control shows a visible, labelled state `Captions use Deepgram`.
7. Off the record: a session-only switch. While on, nothing is queued for Suggested notes and Clearer captions are off; the context bar shows it.
8. Settings gains a `What leaves this device` section listing, in plain sentences, what each feature sends and where (taken from the README), alongside the current toggles.

**Tests that prove it:**
- `settings.test.ts`: "new users default captions and learning off"; "stored values survive the new fields (migration)".
- Component tests: "floor bar speaks the polite set by default and the casual set when chosen, and adds the line to the thread"; "auto-hold speaks once per partner turn only when enabled"; "caption size applies the scale"; "privacy sheet appears on first Listen, preselects stored values, changes nothing until confirmed"; "off the record blocks learning queueing".
- Playwright: "floor bar items are keyboard reachable, at least 48 px, and axe-clean in all three themes"; "first Listen shows the privacy sheet once".

### Task 5 (after Tasks 1–4 merge): Measurement — time-to-speak (integration branch `roadmap-2wk`)

Spec rows: C1, C8 (response-gap timer as the user's own stat).

**Files:** `src/lib/metrics/**` (new), call sites in the conversation flow (one line each), `src/components/settings-panel.tsx` (stats section), `tests/perf/**` (new; adapted from `C:\Users\moham\Desktop\research_notes\OnBeat AAC market and roadmap\speed_harness\harness`), `package.json` script `perf`.

**Requirements (pinned values):**
1. A local, content-free event log (IndexedDB), off unless the user turns it on: event types `partner_turn_end`, `replies_shown`, `reply_chosen` (with index and `typed | edited | accepted`), `floor_used`, `audio_start`, with timestamps only. No text, ever.
2. Derived, shown to the user in Settings: median time-to-speak (partner turn end to audio start), selections per spoken line, and the share of lines typed, edited or accepted, over the last 7 days. The response-gap timer becomes a line in this section instead of hiding behind `?timer`.
3. `npm run perf` runs the adapted Playwright harness against a local production build and prints a JSON summary: first reply latency, tap-to-audio, bytes before first interaction, offline reload pass/fail.

**Tests that prove it:** "no event carries text" (schema test); "medians compute over 7 days"; "logging is off by default".
