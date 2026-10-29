# OnBeat Harness: design

Date: 2026-10-29. Branch: `harness` (from `roadmap-2wk` @ cfa3b46).
Research behind it: `Desktop/research_notes/OnBeat AAC market and roadmap/` — `harness_landscape.md`,
`harness_user_needs.md`, `harness_architecture.md`, `harness_accessibility_design.md`, plus the earlier market report.

## Intent

OnBeat stops being one screen (caption the partner, suggest 3 replies) and becomes an **AI harness for people
whose disability affects how they communicate and get things done**. It knows the person's abilities, acts for
them through vetted tools, and never speaks or acts without a deliberate act by the person.

The founder wants a startup, not a demo. The first people who will see it are Dr. Taryn Klarner (Kinesiology,
Lakehead; arm–leg coordination and walking rehab after stroke and spinal cord injury) and her students, so the
first users we design for are **stroke and SCI survivors**: aphasia or dysarthria, one-handed or unreliable motor
control, fatigue that changes day to day, some reading load. The architecture is ability-general so other groups
(ALS, laryngectomy, autistic typists, temporary voice loss) plug in later.

Why this wins (from the research): dozens of single-ability AI tools exist, but no cross-ability, agentic harness
with real users; disability-first agents are hobby/research projects; OS vendors ship previews not built around
disability. Users across groups ask for the same things: control, privacy, low checking burden, low cost, not
being spoken for. AAC users asked for a device that "was listening to the other person" — OnBeat already does.

## Goals

1. A **harness core** shaped like a real agent harness: model router, agent loop, policy/approval layer enforced
   in code, ability profile, memory, vetted tools, skills, receipts and an authorship ledger.
2. **Abilities** built on that core: Talk (existing, upgraded), keywords-to-sentence for aphasia, partner view by
   QR, appointments and situation packs with an emergency card, prepare-when-well scripts, read-and-fill for
   letters and forms, and an "Ask OnBeat" agent screen.
3. **Input and output that adapt** to the ability profile: big targets, one-hand layout, switch scanning, dwell,
   fewer/shorter options on low-energy days, read-aloud.
4. **Launch readiness** so it can be hosted for others: legal pages, not-a-medical-device notice, accessibility
   (WCAG 2.2 AA), content-free monitoring, landing page, feedback, research mode for a university pilot,
   deployment checklist.
5. Fix the six problems found in the 2026-10-29 live run.

## Non-goals

- Taking any consequential action (send, submit, call, book, buy) without an explicit approval of that exact action.
- An Android AccessibilityService agent that drives other apps (Play policy risk). Native wrappers are later.
- Diagnosis, treatment advice, symptom triage. OnBeat records the person's own words; it does not interpret them.
- Symbol boards for young children. Accounts/cloud sync (local-first stays; export/import already exists).
- Real outbound phone calls in this round (needs Twilio, consent and 911 review). The call *script* tool exists.

## Anti-goals (failure even if it works)

- The AI speaks for the person: any line spoken or action taken that the person didn't deliberately choose.
- An invented health fact, dose, date, name or number reaches a clinician or pharmacist.
- What anyone says ends up in logs, analytics or monitoring.
- Safety rules that live only in prompt text (they get lost in compaction; see OpenClaw inbox incident).
- An open skill/plugin marketplace (ClawHavoc: hundreds of malicious skills).

## Constraints

- Stack stays: Next.js 16.3 (read `node_modules/next/dist/docs/` before Next APIs; `proxy.ts` not middleware),
  React 19, TypeScript strict, Tailwind 4, Vitest, Playwright. Node 24.
- Agent loop uses **Vercel AI SDK 7** (`ai` 7.x) with `@ai-sdk/openai-compatible` for Groq/Cloudflare/Ollama and
  optional `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google`, or the AI Gateway (`AI_GATEWAY_API_KEY`).
  Read `node_modules/ai/docs/` for v7 APIs; don't use remembered v4–v6 patterns. The latency-tuned reply fast
  path (`streamCompletion`) stays hand-written.
- Everything must run with **no cloud keys** against local Ollama (`qwen2.5:7b`, which supports tool calls).
- Local-first: profiles, notes, ledger, sessions live in the browser (IndexedDB). The server is stateless except
  for short-lived partner-view relay rooms and quotas (in-memory locally, Upstash Redis when configured).
- Every API route stays behind the signed session cookie, quotas and kill switches in `src/proxy.ts`.
- Existing tests stay green: vitest, e2e, `npm run perf`, lint, typecheck.
- Never log request bodies. A test already fails if server code logs user text; extend it to new routes.

## Architecture

```
            ┌───────────────────────── browser (local-first) ─────────────────────────┐
 input ───► │ Input adapters (type · tap · scan · dwell · voice) ◄── Ability profile    │
            │      │                                         (declared+check-in+measured)
            │      ▼                                                │                  │
            │ Abilities: Talk · Keywords · Partner view · Appointments · Scripts ·     │
            │            Read&Fill · Ask OnBeat                     │                  │
            │      │            ▲ approval cards, receipts, E-stop  │                  │
            │      ▼            │                                   ▼                  │
            │ Harness client: session transcript, ledger, memory (notes+episodes, Orama)│
            └──────┬────────────────────────────────────────────────────────────────── ┘
                   │ POST /api/agent (NDJSON events)   /api/suggest (fast path)
            ┌──────▼──────────────── server (stateless) ───────────────────────────────┐
            │ proxy.ts guard → Agent runtime (AI SDK loop, typed stops, budgets, abort) │
            │                    │ tool call                                            │
            │                    ▼                                                      │
            │ Policy layer: risk tier → standing policy → approval token (HMAC of the   │
            │   exact action) → pre-hooks (guard, injection, health checker) → run →    │
            │   post-hooks (receipt)                                                    │
            │ Model router: task → ranked candidates (latency·quality·privacy·cost +    │
            │   profile hints) → provider health/cooldown → fallback                    │
            │ Providers: local Ollama · Groq · Cloudflare · Anthropic · OpenAI · Google │
            └───────────────────────────────────────────────────────────────────────────┘
```

### Model router (`src/harness/router/`)

Tasks, each with a latency budget and needs: `reply.fast` (<1.5 s first token), `reply.careful` (health packs),
`keywords.expand`, `agent.plan` (tool calling), `agent.check` (independent checker), `vision.read` (images/PDF
pages), `summarize`, `notes.extract`, `embed` (browser, existing), `transcribe`/`speak` (existing pipelines, listed
for completeness). Each provider/model entry declares: tasks it can do, tool-calling, vision, privacy
(`device` | `local-network` | `cloud`), relative quality, cost class, typical first-token ms. Candidates come only
from configured env. Ranking: hard filters (capability, privacy mode), then score by task weights; profile hints
(`privateMode` → local only; `lowEnergy` → favour speed and shorter output; health pack → favour quality + checker).
Reuse the existing cooldown/dead-model logic. Decisions are logged content-free (task, provider, ms, outcome).
The existing suggest/assist/learn/notes-from-document routes move onto the router without behaviour change.

### Agent runtime (`src/harness/agent/`, `POST /api/agent`)

Stateless turn API. The client sends the session (messages, prior tool results, approvals, ability profile
summary, selected notes, active pack) and the server runs the AI SDK multi-step loop and streams NDJSON events:
`text`, `tool_call`, `tool_result`, `needs_approval`, `receipt`, `stop`. Stop reasons are typed: `done`,
`needs_approval`, `max_steps`, `budget`, `error`, `aborted`. Step and token budgets per request; client abort
cancels upstream. The model never sees raw untrusted content as instructions: document/web text is wrapped and
tagged untrusted. Prompt layering: harness system prompt (code) → ability summary → skill index → pack → notes.

### Policy layer (`src/harness/policy/`)

Every tool has a risk tier: `read` (search notes, load skill), `draft` (produce text the person sees), `local`
(changes to the person's own data: save phrase, propose note — reversible), `external` (anything leaving the
device toward a third party: share, message, email, call script handoff), `irreversible` (none in this round).
Standing policy per profile decides `auto` vs `ask` for `read`/`draft`/`local`; `external` is **always ask**.
Approval is enforced in code: the server returns `needs_approval` with the action and an HMAC token over the
canonical action JSON and session id; it executes only an action whose token verifies and whose JSON is unchanged.
Pre-hooks: the existing reply guard for anything to be spoken, the health/identity checker for health content, an
injection check that blocks external-tier actions whose arguments came from untrusted content without the person
having typed or chosen them. Post-hooks write receipts. E-stop: one control on every screen aborts the run, stops
speech, and drops pending approvals. External actions in this round hand off to the device (share sheet,
`sms:`/`mailto:`/`tel:` links, ICS download, print/PDF) — the person presses send in their own app.

### Authorship ledger (`src/harness/ledger/`)

Local, append-only record per profile: for each spoken line or approved action — time, ability used, how it was
chosen (typed / picked suggestion n / keyword expansion / script step / approved agent action), whether the AI
drafted it, and a hash of the text (never the text unless the person turns on "keep my words"). Exportable. This
is the proof that the person is the author.

### Ability profile (`src/harness/ability/`)

Declared (setup + settings): typing, hands (two / one left / one right / unreliable), speech (none / slurred /
quiet), hearing, vision, reading (full / short sentences / keywords), preferred input. Daily check-in: one tap
energy (good / okay / low) offered once per day, skippable. Measured: from existing metrics (time-to-speak, undo
rate, missed taps). Derived **capacity mode** `full | simple | minimal` drives: option count (3/3/2), reply length,
target size, scanning on/off, read-aloud, confirm-on-ambiguity. The profile summary (not raw metrics) goes to
the router and prompts. Existing "Fewer, simpler replies" becomes part of it.

### Memory (`src/harness/memory/`)

Existing notes + Orama search stay. Add `episode` notes: opt-in summaries of finished conversations/agent sessions
in the person's words ("Told Dr. Patel swallowing is harder at dinner"), proposed for Keep like suggested notes.

### Tools (`src/harness/tools/`) and skills (`src/harness/skills/*.md`)

Vetted, typed (zod) tools: `notes.search`, `notes.propose`, `phrase.save`, `skill.load`, `script.prepare`,
`message.draft`, `handoff.share` (external), `handoff.call` (external: tel: link + call script), `reminder.ics`
(external download), `document.read`, `form.extract`, `form.fill` (values for approval, printable filled copy),
`visit.summarize`, `emergency.card`. Skills are markdown procedures shipped with the app (no marketplace), listed
by name+description in the prompt and loaded on demand: pharmacy refill, physio appointment, doctor appointment,
filling a government form, emergency, telling someone about fatigue, asking for more time.

## Abilities

- **Talk** (existing): plus situation packs, restored session after reload, capacity-mode adaptation.
- **Keywords**: pick or type 1–4 keywords (own words, notes and pack vocabulary offered as chips) → up to 3
  sentences. Meaning guard: negation, numbers, doses, dates, names and health terms in the sentence must come from
  the keywords/notes; otherwise rewritten or dropped.
- **Partner view**: QR/short code opens `/p/[code]` on the partner's phone: live captions, the person's spoken
  lines, a typing indicator, tips for talking with them, and "type it to me". Relay is server-side with a 2-hour
  TTL, in-memory locally / Upstash when configured; off-the-record stops it. The person must start it each time.
- **Appointments & packs**: packs (doctor, physio, pharmacy, front desk, café) set reply style and vocabulary; a
  prep sheet (questions, medications from notes, what changed) prepared with the agent; after the visit, a summary
  in the person's own words; **emergency card**: big card + speaks a stored message in the device voice offline,
  `tel:` with the locale's number, never hard-coded.
- **Scripts (prepare when well)**: write or co-write a script at home; deliver it step by step with one tap;
  interruptions answered with Talk, then resume.
- **Read & fill**: photo/PDF/docx of a letter or form → plain-language summary read aloud, fields extracted,
  answers proposed from notes with one approval per field, printable filled copy. No submission to any service.
- **Ask OnBeat**: the agent screen (replaces the hidden assistant): chat by typing, keywords or voice; approval
  cards, receipts, E-stop.

## Input adaptation (`src/harness/input/`)

Switch scanning (auto or step; any key/switch = select; configurable speed), dwell selection (pointer/head/eye
via OS), big-target and one-hand layouts (controls moved to the active hand's side), confirm-on-ambiguity for
mis-taps. Applies across all abilities through shared selectable primitives.

## Launch readiness

Legal pages (privacy, terms, not-a-medical-device, AI disclosure) marked "draft — needs legal review"; `/about`
landing; content-free error reporting (`/api/report`, optional Sentry with scrubbing) and `/api/health`; axe on
every screen in e2e plus keyboard-only paths; research mode (study code, TCPS 2-style consent, content-free event
export); feedback (mailto default, webhook via env); `docs/DEPLOY.md` with env vars, costs, checklist.

## Fixes from the live run

1. Guard: health topics add swallowing, choking, eating/appetite, sleep, falls, mood, bowel/bladder, fatigue,
   dizziness, vision, seizures, weight, skin/pressure sores. 2. Cold local model: warm on load + longer first-token
   budget when the model isn't loaded, `keep_alive`. 3. Reload keeps the conversation 15 minutes (never when off
   the record). 4. Places show their name. 5. Short screens keep the thread readable. 6. On-device (Kokoro) voice
   as an explicit choice when no voice server is configured.

## Left to the builder

File-level layout inside `src/harness/`, UI styling within the existing design system, exact scoring weights,
copy wording (plain language, short sentences), which skills ship first beyond the listed ones.

## Calls made without the founder (check these)

- Built on existing OnBeat code, not from scratch; TypeScript + AI SDK 7, own policy layer, no OpenClaw/Hermes fork.
- First users: stroke/SCI survivors via Dr. Klarner's lab (inferred from her public research).
- External actions hand off to the person's own apps this round; no real calls/SMS sending.
- Local-first, no accounts. Legal pages are drafts for a lawyer.
