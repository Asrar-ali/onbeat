# OnBeat voice server

Chatterbox (https://github.com/resemble-ai/chatterbox, MIT) on a Modal T4 GPU. The app's `/api/speak` route calls it with a Modal proxy token; nothing else can.

- `voices.py`: the 13 voices (ids match `src/lib/voice/choices.ts`).
- `speed.py`: Slower and Faster with Rubber Band's R3 engine, so the pitch stays; and the clip's format (below).
- `app.py`: the Modal app. Both models and all voices load into a GPU memory snapshot, so a cold start takes about 11 s. At most 2 machines; each stops 5 minutes after its last line. The app keeps one awake with a `/warm` call every 240 s only while someone has the page open and is doing something (typing, a line spoken, Listen on); after 10 idle minutes the calls stop and the machine sleeps, and the next activity wakes it with an immediate call. A paused or unconfigured app route answers 503 `{"error":"paused"}` or `{"error":"unconfigured"}`, which the app treats as a refusal rather than an outage.
- Formats: `POST /speak` takes an optional `"format"`: `"opus"` (Ogg Opus), `"mp3"` or `"wav"`. The answer is that audio with its Content-Type (`audio/ogg`, `audio/mpeg`, `audio/wav`), and WAV when no format is given. If this machine's libsndfile can't write the format asked for, Opus falls back to MP3 and MP3 to WAV. The app asks for Opus (MP3 where the browser can't play Ogg Opus); a server deployed before this option existed ignores it and answers WAV, which the app plays just the same. Opus is several times smaller than the WAV.
- `refs/`: the reference recordings, from the CSTR VCTK Corpus (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/). See `refs/README.md` for the speakers and the source.
- `check.py`: makes every voice at every speed on the deployed server and prints timings and the cost so far.

## Commands (from the repo root, Windows needs `PYTHONUTF8=1`)

    python -m modal deploy voice-server/app.py
    python voice-server/check.py --whisper
    python -m pytest voice-server -q

`check.py` saves its clips to `voice-server/out` unless you pass `--out`.

Deploying doesn't happen on push. After a deploy, run `check.py` once before using the site: its first line makes the GPU snapshot, which takes about 2.5 minutes. Before a demo, warm the server by opening the site and waiting for "Your voice is ready."

## Settings in Vercel

`MODAL_SPEAK_URL` (the URL `modal deploy` prints for `Voice.web`), `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` (a proxy token from Modal's dashboard, Settings, Proxy Auth Tokens).
