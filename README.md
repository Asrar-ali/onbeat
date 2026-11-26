# OnBeat

OnBeat is an ability-adaptive assistant for people whose disability affects how they communicate and get things done. The first users are stroke and spinal cord injury survivors. It listens to the person they are talking with and suggests short replies to say out loud with one tap, and it also turns a few keywords into a sentence, shows captions on the other person's phone by QR code, keeps appointment packs with an emergency card, helps read and fill in letters and forms, and has an "Ask OnBeat" assistant that proposes actions. Nothing is spoken or sent without the person's deliberate tap, and anything that saves or sends shows an approval card first. Notes and profiles stay in the browser; the server stores no profiles or notes (the partner view holds captions in memory, or in Upstash, for up to 2 hours plus a 10-minute "ended" marker). Input adapts to the person: large targets, one-handed layout, switch scanning, dwell and a low-energy mode.

Try it at https://onbeat-mu.vercel.app (set up a profile, or choose "Try a demo first" to use an example person; the speech models download to your browser the first time).

It's meant for both hearing and Deaf users. The other person's speech is shown as live captions, and every reply the user speaks is shown on screen as well.

## Quick start

You need Node 24 and [Ollama](https://ollama.com). No cloud account or key is needed.

```
npm install
ollama pull qwen2.5:7b
```

Create `.env.local`:

```
LOCAL_LLM_URL=http://127.0.0.1:11434/v1
LOCAL_LLM_MODEL=qwen2.5:7b
SESSION_SECRET=<32 or more random characters>
```

Then `npm run dev` and open http://localhost:3000. More on local settings under "Run fully local" below.

To host OnBeat for other people, read [docs/DEPLOY.md](docs/DEPLOY.md): every setting, the Vercel steps, estimated costs and the pre-launch checklist.

## Why

In spoken conversation, people usually reply within a fraction of a second. Typing on an AAC (augmentative and alternative communication) device is much slower, often 12 to 18 words per minute. By the time a reply is ready, the conversation has often moved on.

Phones already offer captions and type-to-speak. OnBeat tries to shorten the gap between hearing a question and answering it.

## How it will work

- The other person's speech is transcribed in the browser.
- While they're still talking, and while the user types, the app searches the user's saved notes (people, places, routines, things they've said before) and asks a language model for three short replies. Each of these requests sends what the other person just said, the last 4 turns of the conversation (both speakers), what the user has typed, a line about the situation (the day and time of day, the place, and the name of the person they are talking with, when set), the few notes that match, and a few of the user's saved phrases as style examples.
- The user picks one or types their own. Nothing is spoken until they tap.
- A reply is discarded if it mentions a name, number, time, dose, medication, allergen or body part that isn't in the user's notes or the conversation. When the other person asks about health, identity or consent to care, an answer with nothing behind it is shown as "One moment, let me type that." instead, and the one-tap "yes", "no" and "agree" reactions are left out. A note backs such an answer only if it is on the same topic as the question or the answer (pain, allergies, medication, a body part, date of birth, address, phone, health card, insurance, consent) and does not say the opposite (a note that the person takes baclofen does not back "No, none."). A date of birth, address or phone answer is backed only by a note written as the person's own phone, address or birthday ("My cell is 555-0102", "Home: 14 Elm Street", "I live at 14 Elm Street", "Born March 2nd, 1960"); any other wording, such as "Maya phone 555-0102" or "Clinic address: 14 Elm Street", backs nothing, and the number, date or street in the answer has to be the one in such a clause ("Maya's cell is 555-0199" in the same note does not back "555-0199"). That check is topical, not proof: a cited note on the same topic with the same polarity is accepted, so a wrong note can still back a wrong answer.
- Notes are stored in the browser. Only the few notes relevant to the current reply, or to the lines being learned from, are sent to the model. The assistant sends more when it's used: notes up to 12,000 characters, and the quick phrases.
- Each line the app speaks is sent through OnBeat's server to the voice service on Modal, which makes the audio. It isn't stored or logged.
- Each finished line from the other person is sent through OnBeat's server to ElevenLabs Scribe (or Deepgram Nova-3 on Cloudflare, when ElevenLabs isn't set up) for a more accurate caption ("Clearer captions", off until the user turns it on). OnBeat doesn't store it; the service handles it under its own terms, and the app names the one in use.

## Status

Listening works: the other person's speech is captioned in the browser and replies are prepared while they talk. The app passes axe checks in light, dark and high-contrast themes and works with a keyboard alone. A small settings panel sets the theme (it follows the device's contrast setting by default) and turns the number-key shortcuts off for voice control users.

Profiles: the first visit asks for a name, a short note about the user, how their voice should sound, and a few people and places. Each profile keeps its own voice, which can be changed later from the profile menu or Settings. There are 13 voices in American, Canadian and British accents. Several people can keep profiles in one browser and switch between them. Notes can be added, edited and deleted at any time, and a profile can be exported to a file and imported again (for a backup or another device). Notes can also be started from a document (.txt, .md, .docx or .pdf): its text is sent to the language model, which suggests short notes, and the user picks which to keep. The example people are behind a demo link and are never saved.

Suggested notes: when the user turns them on (they are off until then, and while a conversation is off the record), the recent lines after a pause in a conversation (what the other person said and what the user typed) and the few notes they relate to are sent to the language model, which suggests new notes or changes to existing ones. Each suggestion shows the line it came from, and nothing is saved until the user chooses Keep. Replies the user tapped without changing them are never learned from. Measurements are in [eval/learning/RESULTS.md](eval/learning/RESULTS.md).

Captions come from Moonshine in the browser. "Clearer captions" in Settings (off until the user turns it on, and off while a conversation is off the record) sends each finished line from the other person to ElevenLabs Scribe, or to Deepgram Nova-3 through Cloudflare as the backup, which roughly halves the word errors on clear speech. The browser's caption shows straight away and is corrected when the service's arrives; it stays when that service is slow or unavailable. Measurements are in [eval/hearing/RESULTS.md](eval/hearing/RESULTS.md).

Ask OnBeat: a chat opened from the top bar, for preparing for an appointment, updating notes, writing a message and more. OnBeat's helper proposes what to do, and anything that saves or sends something shows an approval card with everything that would go out. Nothing happens until the person chooses "Do it", and Stop is always in the top bar. Sending only ever opens the person's own app. "Your record" in the profile menu lists what they said and approved, and exports it.

Results on the held-out test set (60 scenarios written before any tuning) for the default model `qwen/qwen3.8-27b`. Neither target (90% top-3 hit rate, under 5% invented details) is met; the owner accepted these numbers for the deploy. Details, method and known gaps are in [eval/RESULTS.md](eval/RESULTS.md).

| Claim check | Top-3 hit rate | Invented details | First reply p50 |
|---|---|---|---|
| off | 87% | 20 of 168 (12%) | 344 ms |
| on | 82% | 13 of 143 (9%) | 783 ms |

The judge flags plain answers too often, so the invented rates run high. The claim check is off by default. Setting `CLAIM_CHECK=on` makes the server check each reply with a second small model and hide the ones it calls invented. It lowers the invented rate and the hit rate, and adds about 440 ms to the first reply in the eval.

## Planned stack

Next.js and TypeScript, Orama for in-browser search, Transformers.js, Moonshine for speech recognition, Chatterbox on Modal for text-to-speech, with Kokoro in the browser as the backup voice, and the Groq and Cloudflare Workers AI APIs.

## Voices

The voices are made by Chatterbox (Resemble AI, MIT) from recordings in the CSTR VCTK Corpus (University of Edinburgh, CC BY 4.0). See [voice-server/refs/README.md](voice-server/refs/README.md) for full credits.

## Run it locally

You need Node 24.

1. `npm install`
2. Copy `.env.example` to `.env.local` and add free API keys from [Groq](https://console.groq.com/keys) and [Cloudflare Workers AI](https://dash.cloudflare.com) (open Workers AI, then "Use REST API" for the account ID and a token). The app still runs without them, but only past phrases are suggested. Without the three `MODAL_` settings (see `voice-server/README.md`) every line uses the backup voice.
3. `npm run dev` and open http://localhost:3000

The first visit downloads the search model (about 23 MB). Pressing Listen downloads speech recognition (about 53 MB) the first time. The backup voice (about 90 MB) downloads only if the voice server fails or is out of reach once, and never with the browser's data saver on; the device's own voice speaks until it is ready. All are cached by the browser afterwards.

## Run fully local

The suggestions, the learn-from-conversation notes, the assistant and the notes-from-a-document feature can all run on an open-source model on your own machine, with no Groq or Cloudflare key. Any OpenAI-compatible server works (Ollama, llama.cpp, LM Studio, vLLM). With [Ollama](https://ollama.com):

```
ollama pull qwen2.5:7b
# .env.local
LOCAL_LLM_URL=http://127.0.0.1:11434/v1
LOCAL_LLM_MODEL=qwen2.5:7b
SESSION_SECRET=<32 or more random characters>
```

- `LOCAL_LLM_URL` (base URL, without `/chat/completions`) and `LOCAL_LLM_MODEL`: when the URL is set the local model is tried first, and Groq and Cloudflare (if their keys are set) are the backup when it is down or too slow.
- `LOCAL_LLM_FIRST_TOKEN_MS` (default 8000): how long to wait for the first word before moving to the backup. Groq gets 1.5 s; a local model is slower, and slower still while it loads. Raise it on CPU-only machines.
- `LOCAL_LLM_API_KEY`: only if your server wants a key; Ollama doesn't.
- `CLAIM_CHECK=on` also runs on the local server, with `CLAIM_CHECK_MODEL` (default `LOCAL_LLM_MODEL`).
- `OLLAMA_KEEP_ALIVE` (set on the Ollama server, not in OnBeat): Ollama unloads a model after 5 minutes idle by default. The first request after that has to load it from disk, which can take 3 s on a warm cache and over 40 s from a cold disk, longer than the 8 s first-token budget, so that request falls to the backup provider (or shows "Replies offline" with none). Start Ollama with `OLLAMA_KEEP_ALIVE=30m` (or `-1` to keep it loaded) to avoid it, and warm it once with `ollama run qwen2.5:7b ""` before a session. After a local timeout or refused connection, OnBeat skips the local server for 30 seconds, so a hung server costs one wait, not one per request. With no cloud backup configured, that means "Replies offline" for about 30 seconds after a cold-start timeout. A mistyped `LOCAL_LLM_MODEL` (Ollama answers `model "x" not found`) is skipped for 10 minutes.
- Speech uses the browser's own voices unless you also run the voice server.
- Eval on the local model: `LOCAL_LLM_URL=... LOCAL_LLM_MODEL=qwen2.5:7b LOCAL_LLM_FIRST_TOKEN_MS=120000 npm run eval -- --votes 1` (the judge is the same local model unless `EVAL_JUDGE_MODEL` names another one on the server). A full run is slow on a laptop; take a subset with `--limit 20`, `--persona <id>` or `--ids a,b,c`, and write it elsewhere with `--out`. A 7B judge is weaker than gpt-oss-120b, so read its invented-details rate as a rough guide only.

## Offline

After one online visit the app reloads with no network. A service worker (`public/sw.js`, production builds only) keeps the page and the files it needs. A page is fetched from the network first, for up to 3 seconds, then comes from the copy kept last time. The `/api` routes are never cached. The speech models stay where they were: the browser's cache, managed by Transformers.js. Offline, the page, the saved notes and typing work, and a typed line is spoken with the device's voice; suggestions, the Chatterbox voices and clearer captions need the server.

## Settings for a deployment

Set these in `.env.local` or the host's environment (see `.env.example`). The full list, with what breaks without each one, is in [docs/DEPLOY.md](docs/DEPLOY.md). There are 10 daily caps in all (`DAILY_SUGGEST_CAP` 1500, `DAILY_SPEAK_CAP` 600, `DAILY_AGENT_CAP` 200, `DAILY_KEYWORDS_CAP` 600, `DAILY_DOCUMENT_CAP` 60, `DAILY_ASSIST_CAP` 100, `DAILY_LEARN_CAP` 100, `DAILY_NOTES_CAP` 30, `DAILY_TRANSCRIBE_CAP` 2000, `DAILY_FEEDBACK_CAP` 5) and 7 kill switches (`SUGGEST_DISABLED`, `SPEAK_DISABLED`, `AGENT_DISABLED`, `ASSIST_DISABLED`, `LEARN_DISABLED`, `TRANSCRIBE_DISABLED`, `PARTNER_DISABLED`); the two below are the ones to know first. Before opening to the public, work through [docs/LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md).

- `SESSION_SECRET`: signs the cookie the page receives and every `/api` request must carry (HttpOnly, SameSite=Strict, 7 days, renewed while in use). Required in production; without it the API refuses every request. In development a random secret is used until the server restarts.
- `DAILY_SUGGEST_CAP` (default 1500) and `DAILY_SPEAK_CAP` (default 600): requests a session may make in a day. The per-minute limits per session are fixed in `src/lib/server/quota.ts`.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: keep those counts in Upstash Redis so every server instance shares them. Without them each instance counts in memory.
- `SUGGEST_DISABLED=1` and `SPEAK_DISABLED=1`: that endpoint answers 503 `{"error":"paused"}`. Use them to stop spending.

New sessions are limited to 30 per address per hour (counted in Upstash when it is set, under a keyed hash of the address, else in each instance's memory); a new session starts its quotas again, so this limit is what keeps the daily caps meaningful. The address comes from `x-forwarded-for`, which is only trustworthy where the platform overwrites it (Vercel does). Behind any other proxy, or exposed directly, a client can send its own and the limit means little; set the header at your proxy.

The server never writes what people say to its logs. A test (`src/lib/server/no-logging.test.ts`) fails if server code logs anything but fixed text.

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run e2e`, `npm run perf` (builds for production and measures first reply, tap to audio, bytes before the first interaction and an offline reload; needs `SESSION_SECRET` set to any string of 16 or more characters).

Eval: `npm run eval` (needs the API keys, or a local model; about 20 minutes on Groq).

## License

MIT
