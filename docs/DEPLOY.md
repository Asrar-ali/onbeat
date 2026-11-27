# Deploying OnBeat

This guide is for a founder who is not a developer and wants to host OnBeat on Vercel. It lists every setting, what breaks without it, what it costs, and what has to happen before real people use it. Where a number is an estimate it says so.

## 1. What OnBeat is now

OnBeat started as one screen that captions the other person and suggests three replies. It is now an ability-adaptive assistant for people whose disability affects how they communicate and get things done (the first users are stroke and spinal cord injury survivors). It still does the live conversation (Talk), and adds keywords-to-sentence, a partner view by QR code, appointment packs with an emergency card, scripts prepared when well, read-and-fill for letters and forms, an "Ask OnBeat" assistant that proposes actions the person must approve, and input that adapts (big targets, one hand, switch scanning, dwell, low-energy mode). Nothing is spoken or sent without a deliberate act by the person.

### Architecture in brief

- **The browser keeps the person's data.** Profiles, notes, scripts, settings and the record of what they said and approved are stored in the browser (IndexedDB). Speech recognition (Moonshine) and search (Orama) run in the browser. There are no accounts and no database.
- **The server keeps no user profiles.** Next.js route handlers under `/api/*` store no notes, profiles or transcripts. The one exception is the partner view: while sharing, captions are held in server memory (or Upstash) for at most 2 hours, plus a 10-minute "ended" marker with no words. Every `/api` request must carry the signed `onbeat_s` cookie (made from `SESSION_SECRET`); `src/proxy.ts` checks it, applies the kill switches and the quotas, and returns 404 for any path not on its allow-list. Server code never logs what people say (a test enforces it).
- **The router** (`src/harness/router`) picks a model for each job (fast reply, careful reply, agent plan, vision, and so on) from the models that are set up, using privacy, quality, cost and speed. With no cloud keys it uses the local model; with `ROUTER_PRIVATE_MODE=1` it only ever uses a model on the person's own machine or network, and the server also refuses `/api/transcribe` (a cloud service) and `/api/speak` unless `MODAL_SPEAK_URL` is on this machine or network (`localhost`, `127.0.0.1`, `::1` or a `*.local` name). The app then falls back to the browser's own captions and the device voice, without an error message.
- **The agent** (`/api/agent`, `src/harness/agent`) runs a short loop of model steps with vetted tools. Anything that saves or sends something becomes an approval card, and the approval is signed for that exact action and session. Sending only opens the person's own app.
- **The partner relay** (`/api/partner`, `/p/[code]`) shows captions on the other person's phone through a QR code. A room holds recent captions for at most 2 hours, in server memory or in Upstash.
- **Outside services:** language models (Groq, Cloudflare, optional Anthropic, OpenAI, Google, AI Gateway, or a local Ollama), the Chatterbox voice server on Modal, and, for optional clearer captions, ElevenLabs Scribe, with Deepgram Nova-3 through Cloudflare as the backup.

## 2. Environment variables

Set them in Vercel under Project Settings, Environment Variables (see section 3). `.env.example` has every one of them with a short comment. Variables starting `NEXT_PUBLIC_` are fixed into the browser code when the app is built, so after changing one you must redeploy.

"Breaks without it" says what stops working. The app always builds and starts with none of them.

### Core

| Variable | Required | Default | Safe values | Breaks without it |
|---|---|---|---|---|
| `SESSION_SECRET` | Yes in production | none (a random one per restart in development) | 32 or more random characters: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Same value on every instance. | Every `/api` request is refused and `/api/health` answers 503. Changing it signs everyone out of their session (replies work again after one reload). |
| `DAILY_SUGGEST_CAP` | No | 1500 | whole number | Nothing; it only sets how many `/api/suggest` requests one session may make per day. |
| `DAILY_SPEAK_CAP` | No | 600 | whole number | Same, for voice lines (`/api/speak`); voice warm-up calls (`/api/speak?warm=1`) have a per-minute limit only. |
| `DAILY_AGENT_CAP` | No | 300 | whole number | Same, for `/api/agent` turns only. |
| `DAILY_KEYWORDS_CAP` | No | 600 | whole number | Same, for `/api/keywords`. |
| `DAILY_DOCUMENT_CAP` | No | 60 | whole number | Same, for `/api/document` (the assistant reading a document). |
| `DAILY_ASSIST_CAP` | No | 100 | whole number | Same, for `/api/assist`. |
| `DAILY_LEARN_CAP` | No | 100 | whole number | Same, for `/api/learn`. |
| `DAILY_NOTES_CAP` | No | 30 | whole number | Same, for `/api/notes-from-document`. |
| `DAILY_TRANSCRIBE_CAP` | No | 2000 | whole number | Same, for `/api/transcribe` (clearer captions). |
| `DAILY_FEEDBACK_CAP` | No | 5 | whole number | Same, for feedback messages. |
| `GLOBAL_DAILY_SUGGEST` | No | 30000 | whole number; `0` = no global limit | Nothing; the deployment-wide total of `/api/suggest` requests per UTC day, shared by every session. When it is reached the route answers 429 `daily_cap` to everyone until 00:00 UTC. |
| `GLOBAL_DAILY_SPEAK` | No | 12000 | same | Same, for `/api/speak` (not the wake-up). |
| `GLOBAL_DAILY_AGENT_STEPS` | No | 6000 | same | Same, for `/api/agent`, counted per model step like the session cap. |
| `GLOBAL_DAILY_DOCUMENT` | No | 1200 | same | Same, for `/api/document`. |
| `GLOBAL_DAILY_TRANSCRIBE` | No | 40000 | same | Same, for `/api/transcribe`. |
| `GLOBAL_DAILY_OTHER` | No | 16000 | same | Same, for `/api/keywords`, `/api/assist`, `/api/learn` and `/api/notes-from-document` together. |
| `ACCESS_CODE` | No | unset (open) | any string you give participants, 8 or more characters, not reused anywhere | Nothing when unset. When set, no session is issued until the visitor enters the code on a full-screen card; the API answers 401 `access_code` until then. Changing it signs everyone out and asks for the new code. `/p/<code>` (the partner view) and `/api/health` stay public. See "Access code" below. |
| `ACCESS_CODES` | No | unset | comma-separated `label:code` pairs, e.g. `p01:blue-river-4821,p02:green-hill-0377`. Labels 1 to 24 of a-z 0-9 `_` `-`; codes 8 or more characters | A personal code per participant. Works with or without `ACCESS_CODE` (the shared code then counts as `shared`). Each person's daily caps are counted per code, so a new browser does not reset them, and each capped request writes one `[onbeat-usage]` log line. Malformed pairs are ignored with one error in the log (position and label only). Make the value with `node scripts/make-access-codes.mjs 40`. See "Access code" below. |
| `USAGE_LOG` | No | on | `0` | Turns off the `[onbeat-usage] code=<label> route=<route>` log lines. Anything else leaves them on. |
| `NEXT_PUBLIC_LEGAL_REVIEWED` | No | unset | `1` or `true` | Nothing. Unset keeps the "Draft — needs legal review" banner on About, Privacy, Terms and Safety. Set it only after a lawyer has reviewed those pages. Build-time. |
| `PARTNER_RELAY` | No | `upstash` if both Upstash variables are set, else `memory` | `memory` or `upstash` | Nothing. `memory` forces in-memory rooms. |

### AI providers (replies, assistant, learning, documents)

With nothing set, no replies are made and the app shows "Replies offline" (typing, notes and the device voice still work). Set at least one provider. `/api/health` reports which are set up.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `LOCAL_LLM_URL` | No | none | Base URL of an OpenAI-compatible server, for example Ollama at `http://127.0.0.1:11434/v1`. Only useful where the server can reach it: a Vercel function cannot reach your laptop, so leave it unset on Vercel unless you run a server on a reachable address you control. |
| `LOCAL_LLM_MODEL` | No | `qwen2.5:7b` | Model name on that server. A wrong name is skipped for 10 minutes. |
| `LOCAL_LLM_FIRST_TOKEN_MS` | No | 8000 | Wait for the first word before falling back to a cloud model. |
| `LOCAL_LLM_COLD_FIRST_TOKEN_MS` | No | 30000 | Same while the server has the model unloaded. |
| `LOCAL_LLM_KEEP_ALIVE` | No | `30m` | How long Ollama keeps the model loaded. |
| `LOCAL_LLM_API_KEY` | No | `local` | Only if your server wants a key. |
| `LOCAL_LLM_VISION_MODEL` | No | none | A local model that reads images. Without it, photos of letters go to a cloud vision model if one is set (Anthropic, OpenAI, Google or Gateway); with none, only text, PDF and Word files can be read. |
| `GROQ_API_KEY` | One provider needed | none | Free tier, no card: console.groq.com/keys. Fast. The main hosted model. |
| `GROQ_MODEL` | No | `qwen/qwen3.8-27b` | Model used for replies. |
| `GROQ_FALLBACK_MODEL` | No | unset | A second Groq model, tried only when `GROQ_MODEL` answers 429 (rate limited), 413 (too large) or is cooling. Each Groq model has its own quota, so this adds room. Streamed routes only (replies, keywords, learning, assistant, notes). Check its limits in the Groq console and test a reply with it before relying on it. |
| `IP_LIMIT_FACTOR` | No | 1 | Whole number 1 to 50. Multiplies every per-address limit (the 30 replies a minute, the 30 new sessions an hour and the others). People on one school or office network share one address; set about 10 for a class. Per-session limits and daily caps are not changed. |
| `ASSIST_MODEL`, `LEARN_MODEL` | No | `GROQ_MODEL` | A different Groq model for the assistant or for learned notes. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | One provider needed | none | Workers AI, free tier, no card. Used as a backup for replies and also required for clearer captions. Set both or neither. |
| `CLOUDFLARE_MODEL` | No | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Chat model. |
| `ANTHROPIC_API_KEY` | No | none | Adds Claude Sonnet and Haiku to the router (careful jobs: agent, vision, careful replies, summaries; Haiku for quick jobs). Paid. |
| `OPENAI_API_KEY` | No | none | Adds GPT-5 and GPT-5 mini. Paid. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | No | none | Adds Gemini 2.5 Pro and Flash. Paid. |
| `AI_GATEWAY_API_KEY` | No | none | Vercel AI Gateway, for Claude models through one bill. Paid. |
| `ROUTER_PRIVATE_MODE` | No | off | `1` means only a model on the person's machine or network is ever used. On Vercel that means no replies at all, so use it only for a self-hosted deployment. It also answers 503 `paused` on `/api/transcribe` always, and on `/api/speak` (and `?warm=1`) unless `MODAL_SPEAK_URL` is a local address; the app uses browser captions and the device voice instead. |
| `CLAIM_CHECK` | No | off | `on` checks each reply with a second small model. Lower invented details, lower hit rate, about 440 ms slower to the first reply (`eval/RESULTS.md`). Leave off. |
| `CLAIM_CHECK_MODEL` | No | `LOCAL_LLM_MODEL` when `LOCAL_LLM_URL` is set, otherwise `openai/gpt-oss-20b` (Groq) | Model for that check. |
| `ROUTER_LOG` | No | off | Logs routing lines in tests; production always logs them (task, model id, milliseconds, outcome; never text). |

At least one of these is required for replies to work: a Groq key, Cloudflare credentials, a paid provider key, or a local server the deployment can reach. Without any provider: no suggestions, no assistant, no notes-from-document, no learned notes. The app says so and keeps working for typing and the device voice.

### Voice (ElevenLabs and Modal)

| Variable | Required | Default | Breaks without it |
|---|---|---|---|
| `ELEVENLABS_API_KEY` | No | none | The operator's ElevenLabs key (server only, never sent to the browser). With it, Settings lists the account's voices (including a cloned voice) and a person can pick one per profile; lines are streamed from ElevenLabs (`eleven_flash_v2_5`, or `ELEVENLABS_MODEL`), count toward `DAILY_SPEAK_CAP`, and fall back to the person's OnBeat voice if ElevenLabs fails. Never called in private mode. Set it with the voice-clone consent and retention checks in LAUNCH-CHECKLIST.md. |
| `ELEVENLABS_VOICE_IDS` | No | none | Comma-separated ElevenLabs voice ids to offer even though they are professional or instant voice clones, or generated. Without it only the account's premade voices are listed, and any other `eleven:<id>` is never sent to ElevenLabs (the line is spoken in the person's OnBeat voice). **Anyone who can open the app can pick and use an allow-listed cloned voice: there are no accounts.** Allow-list a cloned voice only on a deployment its owner uses, and get their written consent first. |
| `ELEVENLABS_STAND_IN` | No | off | `1` makes ElevenLabs speak OnBeat's own voices (`f_us_bright`, `m_gb_gentle`, ...) when there is **no** Modal voice server (needs `ELEVENLABS_API_KEY`, and `MODAL_SPEAK_URL`/`MODAL_TOKEN_*` unset). A stock (premade) ElevenLabs voice of the same gender and accent speaks the line (`ELEVENLABS_DEFAULT_VOICE_FEMALE` / `_MALE` name one instead). Without it, a deployment with only ElevenLabs sends the default voice to the slow in-browser backup voice, which on a phone often arrives too late and the line is said by the device voice ("Said in this device's voice this time."). **Privacy:** every line a person says in an OnBeat voice then goes to ElevenLabs, not only lines in a voice they picked from it. The app says so: `/api/voices` and the `?warm=1` wake call report a yes or no (`standIn`, header `x-onbeat-stand-in`, nothing else), and Settings (the voice line, the ElevenLabs list and What leaves this device), the sheet before the first Listen and `/privacy` ("Your voice", "The voice service") name ElevenLabs when it is on. `/privacy` reads the setting at each request. It is ignored when Modal is set, when `ELEVENLABS_DISABLED=1` and in private mode. Wake-up: `?warm=1` reads the voice list (kept 10 minutes) so the first line does not pay for it. If ElevenLabs fails a line, the app loads the in-browser backup voice and the device voice speaks that line; the emergency card never uses any of this. |
| `MODAL_SPEAK_URL` | No | none | The Chatterbox voices. Every line uses the backup voice (Kokoro in the browser, then the device voice). |
| `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET` | With the URL | none | Same. Make a proxy token in Modal, Settings, Proxy Auth Tokens. |

### Captions

| Variable | Required | Notes |
|---|---|---|
| `ELEVENLABS_API_KEY` | No | The same key that powers voices also powers "Clearer captions": each finished line goes to ElevenLabs Scribe (`scribe_v2`), which is preferred over Deepgram. It is skipped in private mode and when `ELEVENLABS_DISABLED=1`. |
| `ELEVENLABS_CAPTIONS` | No | `0` keeps ElevenLabs out of captions while voices still use it; captions then use Cloudflare (Deepgram) if it is set. |
| `ELEVENLABS_STT_MODEL` | No | Scribe model id (default `scribe_v2`). |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | No | The backup for "Clearer captions" (Deepgram Nova-3 on Cloudflare), used when ElevenLabs is off, fails or takes too long, and the only service when there is no ElevenLabs key. Without a service, captions stay with the browser's Moonshine, which works offline. The person turns the setting on; it is off by default and off during an off-the-record conversation. |

Order and time: ElevenLabs gets about 3.5 s, then Deepgram gets what is left of 4.2 s (not tried with under 0.8 s left). The browser's own caption is already on screen, so a slow service only delays the correction. `GET /api/transcribe` returns `{"service": "elevenlabs" | "deepgram" | null}` so the app can name the service in its words; it costs no quota. `TRANSCRIBE_DISABLED=1` and private mode turn captions off for both services.

### Partner view and shared limits (Upstash)

| Variable | Required | Breaks without it |
|---|---|---|
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Yes if you run more than one instance (Vercel does under load) | Rooms, daily caps, per-minute limits, the 30-new-sessions-per-address-per-hour limit and "used" approval tokens live in each instance's memory. Then a QR code scanned by a phone can land on an instance that does not know the room, caps are per instance rather than per session, and an approval could be replayed on another instance. Set both or neither. **If Upstash is set but errors**, the costly routes (`/api/agent`, `/api/document`, `/api/assist`, `/api/learn`, `/api/notes-from-document`) answer 503 `paused` until it answers again, so a broken counter never means an uncapped bill. Replies, keywords, voice and transcription keep working and are counted in each instance's memory, so talking never stops. |
| `PARTNER_DISABLED` | No | `1` pauses the partner view (503 `paused`). |

### Study (research mode)

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_STUDY_CONTACT` | For a study | The researcher's name and email shown in the consent text. No square brackets. Build-time. |
| `NEXT_PUBLIC_STUDY_REB` | For a study | The Research Ethics Board approval number. No square brackets. Build-time. |

"Join a study" stays hidden in Settings until both are set. A hash of the two is stored with each person's agreement as the consent version, so changing either asks everyone again.

### Trial defaults

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_TRIAL_DEFAULTS` | `1` starts the "Before you listen" sheet with Clearer captions and Suggested notes both ticked, for a trial whose testers were told beforehand what each sends and where. The sheet still explains both and either can be unticked. Build-time, so redeploy after changing it. Leave unset everywhere else: then both start unticked. |

### Feedback

| Variable | Notes |
|---|---|
| `FEEDBACK_WEBHOOK_URL` | The message, its kind and the app version are POSTed to it as JSON, nothing else. Use a form service or a Slack/Discord incoming webhook. |
| `FEEDBACK_EMAIL` | Used only when there is no webhook: the page opens the visitor's own email app addressed here. The server sends nothing. With neither, the form says feedback is not set up. |

### Monitoring

| Variable | Notes |
|---|---|
| `SENTRY_DSN` | Optional. Sends the same scrubbed error reports that go to the log to Sentry through a plain fetch (no SDK). Reports never hold the conversation. |
| `NEXT_PUBLIC_COMMIT_SHA` | Shown after the version on `/api/health` and in reports. Browser reports carry it only when set at build time. On Vercel set it to `$VERCEL_GIT_COMMIT_SHA` in the project's build environment. The server also reads `VERCEL_GIT_COMMIT_SHA` by itself. |

Point an uptime monitor at `https://<your-domain>/api/health`. It is public, shows no keys, and answers 503 when OnBeat cannot sign sessions or every provider is failing.

### Kill switches and caps

Set to `1` and redeploy; the endpoint answers 503 `{"error":"paused"}` until removed.

| Variable | Stops |
|---|---|
| `SUGGEST_DISABLED` | Replies, warm-up and keywords (`/api/suggest`, `/api/warm`, `/api/keywords`) |
| `SPEAK_DISABLED` | Chatterbox voice lines |
| `ELEVENLABS_DISABLED` | ElevenLabs voices: `/api/voices` answers 503 paused and lines go to the OnBeat voice instead. Other voice lines keep working. |
| `AGENT_DISABLED` | Agent turns and document reading |
| `ASSIST_DISABLED` | The chat assistant (`/api/assist`) |
| `LEARN_DISABLED` | Learning from what you say (`/api/learn`) and notes from a document (`/api/notes-from-document`) |
| `TRANSCRIBE_DISABLED` | Clearer captions (`/api/transcribe`); the browser keeps its own captions |
| `PARTNER_DISABLED` | The partner view |

Every route that calls a model or a paid service has a daily cap (table in section 4); only `/api/warm`, partner, report and health keep per-minute limits alone (the voice warm-up has a daily cap of 50). A daily cap or a kill switch answers with the same 429 `daily_cap` or 503 `paused` for every route. The daily caps are per session, counted from the session's first request of the day. A new session can only be made 30 times per address per hour, which is what keeps the caps meaningful. The address comes from `x-forwarded-for`, which Vercel overwrites, so it can be trusted there. **Self-hosted (no Vercel) needs a reverse proxy in front that overwrites `x-forwarded-for` with the real client address** (nginx: `proxy_set_header X-Forwarded-For $remote_addr;`; check your proxy's documentation for the same setting). Without it a caller can send any value and the per-address limits (30 new sessions an hour, the per-minute limits) can be bypassed, which also removes the ceiling on cost. A clinic whose staff share one network address share that hourly limit of 30 new browsers; see the checklist.

### Set by the build

`NEXT_PUBLIC_APP_VERSION` is set by `next.config.ts` from `package.json`; do not set it yourself.

### Development and test only (do not set in production)

`AGENT_MOCK=1` replaces the assistant's model with a scripted one for tests (ignored when `NODE_ENV` is `production`). `E2E_PORT`, `PERF_PORT`, `PERF_RUNS`, `PERF_SKIP_BUILD`, `PERF_API_DELAY_MS` and `CI` belong to the test tools.

### Security headers

Every response carries the headers from `src/lib/security-headers.ts` (applied in `next.config.ts`): a Content-Security-Policy, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a Permissions-Policy (microphone for this site only; camera, location, payment and USB off), `X-Frame-Options: DENY` with CSP `frame-ancestors 'none'`, and Strict-Transport-Security in production. They sit next to the cross-origin isolation headers the in-browser models need.

The policy is static, not per-request nonces, because nonces force every page to render on each request and the offline worker replays prerendered pages. So scripts allow `'unsafe-inline'` (Next's bootstrap scripts, the theme script). Everything else is limited: scripts and fetches go to this site, Hugging Face (`huggingface.co`, `*.huggingface.co`, `hf.co`, `*.hf.co`, the model downloads) and `cdn.jsdelivr.net` (the ONNX runtime's loader and `.wasm`); `'wasm-unsafe-eval'` lets that runtime compile WebAssembly; workers may be `blob:`.

Adding a client-side provider (the browser itself calls a new host, such as a new model CDN or an analytics beacon): add its origin to the matching list in `src/lib/security-headers.ts` (`MODEL_HOSTS`/`RUNTIME_HOSTS` for `connect-src`, and `script-src` if it loads code), update `security-headers.test.ts`, and run `tests/e2e/csp.spec.ts`, which fails on any violation. Server-side calls (every AI provider, Sentry, the feedback webhook, Modal, ElevenLabs) go through `/api/*` and need no change. Code that uses zod in the browser must import `@/lib/zod-client` first, or zod's `new Function` probe is reported as a violation.

## 3. Deploying to Vercel, step by step

1. Put the code in a GitHub repository you control. The CI workflow in `.github/workflows` runs lint, typecheck, tests, build and the browser tests.
2. In Vercel choose Add New, Project, and import the repository. Framework: Next.js (detected). Leave the build command as `npm run build`, the install command as `npm install` and the output directory empty. No `vercel.ts` or `vercel.json` is needed: the security-relevant headers (cross-origin isolation for the in-browser models, no-cache on `sw.js`) are set in `next.config.ts`.
3. Project Settings, General, Node.js Version: **24.x** (matches `engines` in `package.json`).
4. Project Settings, Functions, Function Region: pick the region nearest your users and your Upstash database. Pick one region only, so the functions and Upstash stay close together.
5. Project Settings, Environment Variables: add at least `SESSION_SECRET` and one provider key (for example `GROQ_API_KEY`) for Production and Preview. Add `NEXT_PUBLIC_COMMIT_SHA` set to `$VERCEL_GIT_COMMIT_SHA` if you want the commit in client reports. Add the others you need from section 2. Set study variables before the deploy that should show them.
6. Deploy. Open the deployment's `/api/health`: you want `"ok": true` and your providers listed as `configured`.
7. Open the site, make a profile, let it caption a line and tap a reply. Open it on a phone too.
8. Add your domain under Domains. Put the uptime monitor on `/api/health`.

Function limits and what the code does about them:

- **Request body limit, 4.5 MB.** Vercel rejects a function request body larger than 4.5 MB before our code runs. Read-and-fill (`/api/document`) therefore refuses files over 4 MB. The page shrinks photos in the browser first (longest side 1600 px, re-encoded as JPEG) so a phone photo fits, and shows "That file is too big. Try a photo or a smaller file, up to 4 MB" for a PDF or Word file that does not. The 4 MB limit is fixed in code (`UPLOAD_MAX_BYTES` in `src/lib/server/document-reading.ts`; it is not a setting) so a file fits Vercel's 4.5 MB body limit. Do not raise it when hosting on Vercel. Other bodies are small: replies 16,000 characters, the assistant 64 KB.
- **`maxDuration`.** `/api/agent` and `/api/speak` set `maxDuration = 60` seconds. The assistant stops a turn at 55 s and the browser gives up at 45 s, so the platform limit is the last resort. 60 s is within what the Hobby plan allows with the default Fluid Compute setting; check your plan's current limit in Vercel's documentation if you change it. Reply streaming (`/api/suggest`) is quick and relies on the default duration.
- **Streaming.** Replies and the assistant stream. Nothing in front of the app (a proxy or a CDN rule) may buffer responses.
- **Service worker.** `public/sw.js` caches the page for offline use; `/api` is never cached. A new deploy is picked up on the next visit.

### Access code (optional gate for a pilot)

Set `ACCESS_CODE` (8 or more characters) on a pilot deployment and give it to the participants. Pages still load, so the app and Emergency work offline and before the code is entered. No session is issued until the code is entered: the browser shows a full-screen "Enter your access code" card (the API answers 401 `{"error":"access_code"}`), and on the right code `POST /api/access` sets the usual signed session cookie with a flag that is bound to an HMAC of the code. The code is entered once per device (the cookie lasts 7 days and renews with use). Tries are limited to 10 per address per 10 minutes, the compare takes constant time, only this site can post to it, and the code is never logged or stored. Changing `ACCESS_CODE` (or `SESSION_SECRET`) signs everyone out; they enter the new code. The partner page (`/p/<code>`, its key is its credential) and `/api/health` stay public. Emergency (device voice and the call link) is on the card, so it works with no code. Unset means open, as before. The try limit is counted in Upstash when set, else per instance (see above).

**One code per person.** Set `ACCESS_CODES` to `label:code` pairs separated by commas (`p01:blue-river-4821,p02:...`). Make them with `node scripts/make-access-codes.mjs 40` (a CSV to hand out and the value to paste into Vercel; an optional second argument changes the `p` prefix). Codes are not case-sensitive and spaces around them are ignored. `ACCESS_CODE` may stay set beside it; its sessions count as `shared`. If both are unset the app is open; if `ACCESS_CODES` is set but no pair in it is valid, nobody can get in until it is fixed (the log names the broken positions, never a code).

- **Limits per person.** The daily caps (replies, voice, agent, documents, and the rest) are counted under the person's code, not their browser, so a second phone or a cleared cookie does not give more. Per-minute limits stay per browser. The deployment-wide daily budgets are unchanged and shared by everyone. With Upstash the counts are shared by every instance; without it they live in each instance's memory.
- **Revoke one person.** Delete their `label:code` pair from `ACCESS_CODES` (or change their code to give them a new one) and redeploy. Only that person's sessions stop working; everyone else stays signed in. Do not reuse a label for a different person.
- **Read usage.** Each request to a capped route (suggest, keywords, speak, agent, document, assist, learn, notes-from-document, transcribe) writes one line, `[onbeat-usage] code=p07 route=suggest`, with no text, audio or address. In Vercel, open Logs and search `[onbeat-usage] code=p07` to see one person; search `[onbeat-usage]` for all. Set `USAGE_LOG=0` to turn it off. Only requests that pass the session and the limits are written.
- **Privacy page.** With `ACCESS_CODES` set, /privacy adds one sentence saying a personal code's use is counted for limits and what people say is never recorded.

### Upstash for the partner view and shared limits

1. Create a free database at upstash.com (Redis, regional, same area as your Vercel region). No card is needed for the free tier.
2. Copy the REST URL and REST token (not the `redis://` address) into `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Vercel, then redeploy.
3. Test: start a conversation on a computer, show the QR code, scan it with a phone, and watch captions appear on the phone while a few requests happen. Rooms expire 2 hours after they start; ended rooms leave a short marker so the phone shows that the conversation ended.

If Upstash fails during an assistant approval, the action is refused rather than risking a repeat. Counters and rooms use short timeouts (1.5 s).

### Modal voice server

The voices run on Modal (`voice-server/`). Deploy it separately from Vercel: `python -m modal deploy voice-server/app.py` from the repo root (on Windows set `PYTHONUTF8=1`). Copy the URL it prints into `MODAL_SPEAK_URL` and create a proxy token for `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`. Redeploying the voice server does not need a Vercel deploy unless the URL changed. After every Modal deploy run `python voice-server/check.py --whisper` once: the first line builds a GPU snapshot (about 2.5 minutes), after that a cold start is about 11 s. Modal stops idle machines after 5 minutes and runs at most 2. Modal bills GPU time; see `voice-server/README.md`.

## 4. Costs

Every number here is an **estimate**, not a measurement of a live deployment. Treat it as the order of magnitude and check the providers' current price pages.

### What one reply request sends

One "replies" request (`/api/suggest`) is one model call that returns three replies. From `src/lib/suggest/prompt.ts` and `request.ts`:

- Fixed instructions: about 3,300 characters, roughly 850 input tokens.
- Variable part: the situation line, the few matching notes, a few saved phrases, the last 4 turns, what the other person said and what was typed. Typically 300 to 500 tokens; the request body is capped at 16,000 characters (about 4,000 tokens) so this is the worst case.
- Output: three short JSON lines, roughly 70 tokens in practice, capped at 400.

So a typical request is about **1,250 input tokens and 70 output tokens**. The assistant (`/api/agent`) is heavier: up to 8 model steps per turn, a 64 KB request and 1,500 output tokens per turn. Document reading is one call (up to 4,000 output tokens). The assistant is capped by model step (300 per session per day, see below) and documents separately (60 per session per day). Each agent step sends at most about 24,000 characters (the instructions plus the newest messages; the oldest are cut first, whole), roughly 6,000 tokens, and the tool descriptions add roughly 3,000 more.

### Estimated cost per 1,000 reply requests

The router sends everyday replies to the "quick" model of each provider and careful situations (doctor, physio, pharmacy, front desk) to the stronger one (`src/harness/router/catalog.ts`). Prices are list prices per million tokens (input / output) that I assumed from memory of the providers' public pages; check them before relying on this.

| Provider and model (router role) | Assumed price per 1M tokens | Cost per 1,000 requests |
|---|---|---|
| Local Ollama `qwen2.5:7b` | none | $0 (your hardware and electricity) |
| Groq (default `qwen/qwen3.8-27b`) | free tier, then pay per token | $0 on the free tier, which has request and token-per-day limits that a real launch will hit |
| Cloudflare Workers AI (Llama 3.3 70B) | free daily allowance, then pay per use | $0 inside the allowance |
| Anthropic `claude-haiku-5-5` (quick) | $1 / $5 | about $1.60 |
| Anthropic `claude-sonnet-5-5` (careful) | $3 / $15 | about $4.80 |
| OpenAI `gpt-5-mini` (quick) | $0.25 / $2 | about $0.45 |
| OpenAI `gpt-5` (careful) | $1.25 / $10 | about $2.30 |
| Google `gemini-2.5-flash` (quick) | $0.30 / $2.50 | about $0.55 |
| Google `gemini-2.5-pro` (careful) | $1.25 / $10 | about $2.30 |
| AI Gateway (same Claude models) | same as Anthropic | about the same |

Formula: requests x (1,250 x input price + 70 x output price) / 1,000,000. Prompt caching (the fixed prefix comes first so providers can cache it) can lower the input side, which these figures do not assume.

The router ranks Groq and Cloudflare first for the quick jobs (cost 0), so with those keys set the paid providers are used for the careful jobs and as backup. A person in a lively conversation triggers a request after each of the other person's phrases and while typing, so 100 to 300 requests an hour of active talking is plausible; the app also stops requesting when it is idle. Add the voice and the captions:

- Voice: Modal GPU time (T4). Cost is per second of GPU, mostly cold starts plus synthesis; check the Modal dashboard (`voice-server/check.py` prints the cost so far).
- Clearer captions: ElevenLabs Scribe when `ELEVENLABS_API_KEY` is set, about $0.20 per hour of audio sent (check ElevenLabs' current pricing), counted against `DAILY_TRANSCRIBE_CAP`. Otherwise Deepgram Nova-3 on Cloudflare Workers AI, billed by audio minute against your Cloudflare allowance. Off by default for each person.
- Vercel: function time for streaming replies; the free plan is enough for a pilot, the Pro plan is a sensible choice before public launch.
- Upstash: the free tier covers a pilot (every API request makes one or two small Redis calls).

### How the caps bound the spend

**Two layers.** Each session has its own daily caps (below). On top of them, each group of paid routes has a **deployment-wide daily budget** that every session shares (`GLOBAL_DAILY_*`, see the table above). A request must pass the session cap first; only a request the session accepted spends from the global budget, so a request refused by the minute limit or the session cap costs the budget nothing, and the agent's first step is counted once in each, never twice. When a group's budget is used up, its routes answer 429 `{"error":"daily_cap"}` to everyone (the app already shows its "used up for today" message) until the UTC day rolls over at 00:00 UTC. Emergency, the floor lines and typing-to-speak with the device voice never call these routes. The wake-up (`/api/speak?warm=1`), `/api/voices`, `/api/warm`, partner, report, feedback and health have no global budget (free or tiny).

| Group | Variable | Default | Sized as |
|---|---|---|---|
| Replies | `GLOBAL_DAILY_SUGGEST` | 30,000 | 20 x the 1,500 session cap |
| Voice | `GLOBAL_DAILY_SPEAK` | 12,000 | 20 x 600 |
| Agent model steps | `GLOBAL_DAILY_AGENT_STEPS` | 6,000 | 20 x 300 |
| Documents | `GLOBAL_DAILY_DOCUMENT` | 1,200 | 20 x 60 |
| Captions | `GLOBAL_DAILY_TRANSCRIBE` | 40,000 | 20 x 2,000 |
| Other (keywords 600, assist 100, learn 100, notes 30) | `GLOBAL_DAILY_OTHER` | 16,000 | 20 x about 830 |

The defaults are for a pilot of about 20 people: every participant could use a whole session allowance and still not hit the total, while a bot network that makes thousands of sessions hits it. Raise them for a bigger group, or set one to `0` to remove that limit. The counts are kept in Upstash when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (shared by every instance, and the costly groups pause with 503 if Upstash is down); **without Upstash they are kept in each server instance's own memory**, so on Vercel (many instances) the real total can be several times the number, and a restart resets it. Use Upstash for any shared deployment. The budget is per UTC day (an evening in Ontario falls on the next UTC day), so across a midnight boundary a day's worst case can be used twice in 24 hours.

**Worst case with the global budget.** At the assumed prices below, the total is bounded by replies 30,000 x $0.0048 = $144, agent 6,000 steps x $0.0495 = $297, documents 1,200 x $0.075 = $90 and other 16,000 x up to $0.008 = $128: about **$660 per UTC day** for everything priced, whatever the number of sessions or addresses (voice and captions are not priced here, but are bounded the same way). That replaces the per-hour figure of about $880 further down, which grew with every new session; the figures below are per session. Still set a spend limit in each provider console.

Which routes have a daily cap, exactly as the code does today (`src/lib/server/quota.ts`):

| Limit | Routes |
|---|---|
| Daily cap per session and a per-minute limit | `/api/suggest` (1,500 a day, 30 a minute), `/api/keywords` (600, 30), `/api/speak` (600, 90), `/api/agent` (300 model steps, 30 requests a minute), `/api/document` (60, 10), `/api/assist` (100, 10), `/api/learn` (100, 6), `/api/notes-from-document` (30, 5), `/api/transcribe` (2,000, 60), `/api/feedback` (5, 5) |
| Per-minute limit only, no daily cap | `/api/warm` (10 a minute), partner (600), report (20) and health (60). None of these calls a paid model: warm-up is for the local model, partner and report only relay or log, health is read-only. |
| Daily cap of 50 (`DAILY_SPEAK_WARM_CAP`) and 10 a minute | `/api/speak?warm=1`, the voice wake-up. It starts the Modal GPU, which is billed. |

The agent's day is counted per model step, not per message: a request counts one when it arrives, and the runtime counts one more before each further step it takes (up to 8 a message), so `DAILY_AGENT_CAP=300` is 300 steps whatever the messages look like. The per-minute limits are also kept per address inside each route, so they cannot be avoided by making new sessions. The daily caps are per session, counted from the session's first request of the day, and a visitor cannot reset them except by making a new session, which is limited to 30 per address per hour. `/api/warm` is for the local model and costs nothing on hosted providers. Kill switches: `SUGGEST_DISABLED` also stops warm and keywords; `AGENT_DISABLED` also stops document reading; `ASSIST_DISABLED` stops `/api/assist`; `LEARN_DISABLED` stops `/api/learn` and `/api/notes-from-document`; `TRANSCRIBE_DISABLED` stops `/api/transcribe`.

**Worst case, with its formula.** Cost of a route in a day = calls x cost of one call. Prices are **assumed list prices per million tokens (input / output), not read from the code**: the router catalog (`src/harness/router/catalog.ts`) holds only a cost tier (0, 1 or 3), not dollars. The tiers match the table above: tier 1 (Haiku-class) $1 / $5, tier 3 (Sonnet-class) $3 / $15. The agent, documents read by a vision model, careful replies and summaries use tier 3, so the worst case below prices them at $3 / $15. Check these against the providers' price pages before relying on them.

- **Agent step, worst case:** input of 24,000 characters of prompt (about 6,000 tokens) plus about 3,000 tokens of tool descriptions is 9,000 tokens x $3 / 1,000,000 = $0.027; output is capped at 1,500 tokens a message, and a one-step message pays all of it: 1,500 x $15 / 1,000,000 = $0.0225. About **$0.05 a step**, so 300 steps a day = about **$14.85 per session per day**.
- **Document, worst case:** 4 MB is the biggest upload accepted. A typed file (Word, text, a PDF with a text layer) is read on the server with no model and costs nothing. A photo or a scanned PDF goes to a vision model: a 4 MB photo is shrunk by the provider and billed at about 1,600 input tokens; a scanned PDF can be billed at about that per page, and the figure here assumes up to 3 pages, 5,000 tokens. 5,000 x $3 / 1,000,000 = $0.015, plus up to 4,000 output tokens x $15 / 1,000,000 = $0.06. About **$0.075 a read**, so 60 a day = about **$4.50 per session per day**. After the reading, the agent works from the text, which the agent figure above covers.
- Replies: 1,500 x $0.0016 = $2.40 on Haiku-class, **$7.20** on Sonnet-class (the careful situations). Keywords: 600 x $0.0016 = $0.96. Assistant and learning: 100 each x about $0.008 = $0.80 each. Notes from a document: 30 x about $0.008 = $0.24 (the read itself is in the document line above).
- One session, one day, every priced route at its cap, worst case: replies $7.20 + keywords $0.96 + agent $14.85 + document $4.50 + assist $0.80 + learn $0.80 + notes-from-document $0.24 = about **$29.35 per session per day**. Voice (`/api/speak`, Modal GPU time) and captions (`/api/transcribe`, Cloudflare) are **excluded** because they are not priced in this guide.
- No route that costs money is limited by the minute alone, so nothing keeps spending once a session's caps are used. The only ceiling that grows with time is the number of sessions: 30 new sessions an hour per address, so the ceiling is 30 x $29.35 = about **$880 for each hour** of abuse from one address. It is a ceiling, not a rate: the largest caps take a while to use up (the agent's 300 steps at 30 requests a minute take at least 10 minutes; 2,000 captions at 60 a minute take 34 minutes; 1,500 replies at 30 a minute take 50 minutes).
- On the free Groq and Cloudflare tiers the text routes cost $0 but stop when the provider's own free limits are reached.

This is a ceiling for abuse, not a likely figure; real use is a small fraction. What protects your money is a spend limit in every paid provider console (set one before adding a paid key), lower `DAILY_*_CAP` values for a pilot (for example 300 replies, 100 keywords, 100 agent steps, 20 documents), and the kill switches. Voice and captions are not priced here, but they are capped too (600 and 2,000 a day per session, and 50 voice wake-ups).

Run a month at a time: look at the provider dashboards weekly in the first month and compare them with this table.

### A class of 30 on the free Groq tier

What a person sees when the model can't answer (since the `rb-load` change): replies pause at once with "Suggestions are paused for a moment / for a few minutes / for now. Try again later today. You can still type or use your phrases." (typing, the person's phrases and Emergency are never blocked); Ask OnBeat says "OnBeat can't answer right now. Please try again in a minute / later today. Typing and your phrases still work."; keywords say "Sentences are paused ... You can say your words as they are."; documents say "Reading documents is paused ... You can still type notes yourself." A per-day Groq 429 (body names "tokens per day") is kept cooling for 10 to 60 minutes (its Retry-After, clamped), a per-minute one for its Retry-After (30 s if missing, at most 5 minutes); while cooling the server answers without calling Groq, and replies are not asked for as the other person talks. The server's 503 carries `reason` (`minute`, `daily` or `busy`) and `retryAfterSec`.

**The honest arithmetic.** One reply request is about 1,200 to 1,700 tokens (prompt about 1,100 to 1,300 plus up to 400 out), one Ask OnBeat step about 6,000 (a step's prompt is capped at 14,000 characters, about 3,500 tokens, plus about 3,000 of tool descriptions). Against Groq's free limits of about 8,000 tokens a minute and 200,000 a day per model, one model serves roughly **5 reply requests a minute and about 130 a day, or about 30 agent steps a day, for the whole deployment**. A class of 30 talking at once cannot be served by one free Groq model; each person asks several times per other-person turn. What helps, in order: a second model on its own quota (`GROQ_FALLBACK_MODEL`), a second provider (`CLOUDFLARE_*`, tried when Groq is limited), a paid key or a local model, and fewer requests per person (below). Plan the trial so the class does not all talk at the same minute, and keep the demo conversation short.

Requests per person that the app makes: while the other person talks, at most 2 early requests per turn (`SPECULATE_MAX_PER_TURN`, one per 5 s), one at a pause, one when the turn ends unless an earlier one covers it, one per typing pause, none while replies are paused. Keywords: one per tap of "Make sentences". Learning, the assistant and notes from a document only when the person uses them. Warm-up calls cost no tokens on hosted providers.

Suggested values for a free-Groq class (set in Vercel, redeploy):

| Variable | Class value | Why |
|---|---|---|
| `IP_LIMIT_FACTOR` | 10 | 30 phones behind one school address share one 30-a-minute allowance and 30 new sessions an hour. |
| `DAILY_SUGGEST_CAP` | 60 | One person cannot empty the day's pool. |
| `DAILY_KEYWORDS_CAP` | 20 | Same. |
| `DAILY_AGENT_CAP` | 8 | About 6,000 tokens a step. |
| `DAILY_ASSIST_CAP`, `DAILY_LEARN_CAP`, `DAILY_NOTES_CAP`, `DAILY_DOCUMENT_CAP` | 10, 10, 3, 3 | Rarely needed in a trial. |
| `GLOBAL_DAILY_SUGGEST` | 30000 (default) | Left high on purpose: Groq's own 429 is handled and says "later today"; a lower budget would say "tomorrow" and stop everyone. Set it to your paid provider's budget instead if you add one. |
| `GLOBAL_DAILY_AGENT_STEPS`, `GLOBAL_DAILY_OTHER` | 6000, 16000 (defaults) | Same reasoning. |
| `GROQ_FALLBACK_MODEL` | a second model you have tested | Own quota. |

## 5. Pre-launch checklist

From `docs/ux/findings.md`, section 5. "Status" is the state in this repository on the date of this guide (2026-11-09). Nothing below is done by code alone. Owners are roles; put a name against each.

| # | Gate | Owner | Status |
|---|---|---|---|
| 1 | The lab supplies the researcher contact and the REB number (`NEXT_PUBLIC_STUDY_CONTACT`, `NEXT_PUBLIC_STUDY_REB`), and the REB approves the consent wording. | Lab (Dr. Klarner's team) and founder | Open. Study join is hidden until both are set. |
| 2 | Legal review of About, Privacy, Terms and Safety. The draft banner on those pages stays until you set `NEXT_PUBLIC_LEGAL_REVIEWED` to `1` or `true` (build-time; redeploy). | Founder with a lawyer | Open. Set the variable once the review is done. |
| 3 | Clinical review of the Emergency text, the skills (`src/harness/skills/*.md`) and the safety page. | Clinician (lab) | Open. |
| 4 | Provider data-processing terms confirmed for every provider you turn on (Groq, Cloudflare, Modal, any paid one, Sentry, Upstash); `src/components/privacy-copy.ts` today names the caption service in use (ElevenLabs, or Deepgram on Cloudflare) for clearer captions and the 2-hour room deletion; replies and the assistant say "its AI service" and voice says "the voice service". Groq, Modal, Upstash, Sentry and any paid provider you enable are not named and must be added before launch (findings.md 5.4). | Founder | Open. |
| 5 | Capacity: first-reply target of 2 s with a hosted model (the shared local model is not for a launch); the 30-new-sessions-per-address-per-hour limit could block a clinic whose staff share one network address; pick caps and provider spend limits (section 4). | Founder | Open. Hosted model and limits are settings, not code. |
| 6 | Real-device checks: real speech and Stop during speech, installed PWA offline, scanning the QR with a camera, a real head switch and dwell device, iOS Safari and Android Chrome. | Founder or a tester with the devices | Open. Only emulated browsers have been tested. |
| 7 | A named person who answers participants, and the withdrawal flow (Leave works). | Lab | Open for the named person; the Leave flow exists and is covered by tests. |
| 8 | Accessibility audit with a real switch or screen-reader user. | An accessibility tester | Open. Automated axe checks pass in the browser tests. |
| 9 | Not yet tested: small phones and dark mode for most personas, off-the-record with real data, long fatigued sessions, real people with aphasia. Plan 2 to 3 participant sessions before launch. | Lab and founder | Open. |

Also before launch (from the earlier plan): `SESSION_SECRET` set in Production and Preview, `GET /api/health` returns ok, provider spend limits set, caps chosen, kill switches tried once, Upstash set up, uptime monitor on `/api/health`, feedback destination set, Sentry optional.

Accuracy is not at its target. On the held-out test set the default model reaches an 87% top-3 hit rate and 12% invented details with the claim check off (targets: 90% and under 5%); the owner has accepted these numbers (`eval/RESULTS.md`). The app hides replies that name unbacked facts and treats health questions conservatively, but a launch message to participants should say replies are suggestions.

## 6. Running locally with Ollama

You need Node 24 and [Ollama](https://ollama.com).

```
npm install
ollama pull qwen2.5:7b
```

Create `.env.local` in the repository root:

```
LOCAL_LLM_URL=http://127.0.0.1:11434/v1
LOCAL_LLM_MODEL=qwen2.5:7b
SESSION_SECRET=<32 or more random characters>
```

Then `npm run dev` and open http://localhost:3000. No cloud key is needed. Keep the model loaded so the first reply is not slow: start Ollama with `OLLAMA_KEEP_ALIVE=30m` and run `ollama run qwen2.5:7b ""` once. If the model is unloaded, the first request can exceed the 8-second first-word budget and fall to a cloud backup (or "Replies offline" if there is none) for about 30 seconds. Speech uses the browser's own voices unless you also run the voice server. See the README for the full list of local settings.

## 7. Verification record

Run on branch `hw/t19` (base `harness`) on Windows 11, Node 24, on 2026-11-09. The first block is the check that the app builds with no keys at all.

| Check | Result |
|---|---|
| `npm run build` with `.env.local` moved aside (no keys, no `SESSION_SECRET`) | Succeeds in about 12 s; 23 routes, one font-metrics warning for Atkinson Hyperlegible Next. |
| `npm run lint` | 0 errors, 3 warnings (unused variables in `docs/ux/walkthroughs/*.mjs`, not app code). |
| `npm run typecheck` | Passes. |
| `npx vitest run --testTimeout=60000` | 223 files, 3284 tests, all pass (158 s). |
| `npm run perf` (production build, mocked AI and voice, 3 runs) | First reply on screen: median 43 ms (41, 45, 43). Tap to audio: median 7 ms (clip). Bytes before first interaction: 965,197 over 31 requests (script 412,983; fetch 482,292; font 53,874; stylesheet 9,807; document 6,241), under the 1 MB budget but with little room left. Offline reload: passes, service worker active. 0 model requests blocked. These are the app's own times; network and real model time are not in them. |
| Playwright e2e, one spec file at a time (`E2E_PORT=3119`) | 26 of 28 spec files pass completely. `listening.spec.ts`: 7 of 9 on the first run; a second run failed 1 of 9 (the "long lines keep both text boxes and the replies on screen" test, at a different screen size each time; the "Speak" button locator matched two buttons because "Stop speaking" was showing, so it is timing-dependent). `offline.spec.ts`: "Ask OnBeat opens offline" fails on both runs (the Ask OnBeat heading does not appear offline). `live-hearing.spec.ts`: 2 tests skipped (they need a real hearing model). This task changed no code, so these two failures are in the base branch, not caused by it; they need a fix in a separate task before launch. |
