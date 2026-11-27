# Launch checklist

Work through this before OnBeat is offered to anyone outside the team. Tick each line in your own copy. The full list of settings is in [DEPLOY.md](DEPLOY.md).

## 1. Say who runs it

- [ ] Set `NEXT_PUBLIC_CONTACT_EMAIL` to an address a person can write to, in Production. It is read when the app is built, so redeploy after setting it. Until then the Privacy and Terms pages show "[Operator contact - to be filled in before launch]".
- [ ] Open `/privacy` and `/terms` on the live site and check the address shows.
- [ ] Have someone qualified review the pages about OnBeat, then set `NEXT_PUBLIC_LEGAL_REVIEWED=1` (this hides the draft banner).
- [ ] Study only: set `NEXT_PUBLIC_STUDY_CONTACT` and `NEXT_PUBLIC_STUDY_REB`. Without both, "Join a study" stays hidden.

## 2. Protect the keys and the previews

- [ ] `SESSION_SECRET` is set in Production and in Preview, and is a different long random value in each.
- [ ] Vercel Deployment Protection is on for Preview deployments (Project, Settings, Deployment Protection). Otherwise anyone who finds a preview address can use your AI keys.
- [ ] For the pilot, set `ACCESS_CODE` (8 or more characters) on Production and give it only to participants. It works alongside Deployment Protection (which guards previews; the code guards the live pilot address). Check: a fresh private window shows "Enter your access code", a wrong code shows an error, the right code opens the app, and Emergency works on the code screen.
- [ ] Optional, one code per person: run `node scripts/make-access-codes.mjs 40`, paste the `ACCESS_CODES=` value into Production, redeploy, and keep the CSV private. Check: a personal code opens the app, a wrong one shows an error, `[onbeat-usage] code=p01` appears in Vercel Logs after a reply, and /privacy shows the sentence about your own access code.
- [ ] The deployment-wide daily budgets (`GLOBAL_DAILY_*`) are left at their pilot defaults or set on purpose, and Upstash is configured so they are shared by every instance. Also set a spend limit in each provider console.
- [ ] A class or any group on one network: set `IP_LIMIT_FACTOR` (about 10) so the people share one address without sharing one person's limits, set the lower per-session caps from "A class of 30 on the free Groq tier" in docs/DEPLOY.md, and read its arithmetic: one free Groq model serves about 5 replies a minute for everyone. Add `GROQ_FALLBACK_MODEL` and/or a Cloudflare key. Then run the class check: with the key's quota used up, replies, Ask OnBeat and keywords each show a calm "paused" message and typing still works.
- [ ] If previews must stay public, give Preview its own provider keys with low spend limits, never the Production keys.
- [ ] The daily caps and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are set, so the caps are shared by every server instance.

## 3. Zero data retention for each AI provider

For every provider you have switched on (Groq, Cloudflare Workers AI, Anthropic, OpenAI, Google, Vercel AI Gateway) and for Modal, ElevenLabs and Deepgram:

- [ ] Read the provider's current terms for how long it keeps prompts and audio, and whether it trains on them.
- [ ] Turn on zero data retention (or the closest setting) where the provider offers it, and write down the date and the setting.
- [ ] If a provider cannot promise it, remove its key so it is not used, and check the Privacy page still describes what is true.
- [ ] ElevenLabs (only if you set `ELEVENLABS_API_KEY`): its zero retention mode is enterprise-only, so on other plans lines are kept under ElevenLabs' own terms. The same key also sends the other person's audio to ElevenLabs Scribe when a person turns on Clearer captions (set `ELEVENLABS_CAPTIONS=0` to keep captions off ElevenLabs). Read them, and make sure the privacy copy (it names ElevenLabs when a person picks one of its voices) is still true.
- [ ] `ELEVENLABS_STAND_IN` (a deployment with ElevenLabs and no Modal): `1` sends **every** spoken line, in OnBeat's own voices too, to ElevenLabs, under its terms and your account. The app says so in Settings, in the sheet before the first Listen and on `/privacy`; after setting it, open `/privacy` and Settings, Voice, on the deployment and read that they name ElevenLabs. Recommended for a class trial that has `ELEVENLABS_API_KEY` and no Modal: set it to `1`, tell the class (and anyone under a school privacy policy) that spoken lines go to ElevenLabs, and leave it unset if ElevenLabs terms are not acceptable for them: the voice then falls back to the in-browser backup voice, then the device voice. Do not set it when Modal is set: Modal speaks and it is ignored. Lines count toward `DAILY_SPEAK_CAP` and the 90-a-minute limit; the app prepares only the top reply, never on a data saver.
- [ ] ElevenLabs voice clones (professional and instant voice clones): only put one in the account with the consent of the person whose voice it is (written, and covering use in OnBeat). It is offered only if its id is in `ELEVENLABS_VOICE_IDS`, and then anyone who opens that deployment can use it (there are no accounts), so allow-list it only on a deployment its owner uses. Remove the voice from the account when they ask.
- [ ] Check "Services that handle your data" on `/privacy` names every service you actually use.

## 4. People's data lives in their browser

OnBeat keeps profiles, notes and phrases in the browser. Safari on iPhone and iPad can clear the storage of a site that has not been opened for 7 days, unless it was added to the Home Screen.

- [ ] Tell people to add OnBeat to the Home Screen (Share, then Add to Home Screen), and to export their profile (profile menu, Export this profile) after setting it up and after big changes.
- [ ] Do one test restore on a real iPhone: install the app, make a profile with a note, export it, delete the app and its website data, open OnBeat again, import the file, and check the note is back.
- [ ] Keep the exported file somewhere other than the phone (email it to yourself, or a cloud drive).

## 5. Check the live site

- [ ] `GET /api/health` returns `"ok": true`, and each provider you meant to set up shows as configured.
- [ ] A new browser gets a session, Listen works, replies arrive, a reply is spoken.
- [ ] Emergency says the message and the call link asks "Press again to call" before it dials.
- [ ] Turn the network off after one visit: the page still opens, and Ask OnBeat says you are offline.
- [ ] Add a test error report: `/api/health` and the server log show `[onbeat-report]` lines with no words in them.

## 6. Incident runbook (one page)

**Who answers.** Write the names and phone numbers here before launch:

- First responder: ______________ (answers within ______ hours)
- Backup: ______________
- Anyone who may flip a kill switch: ______________

**When to act.** Spend is climbing faster than expected, an AI provider is misbehaving or leaking, a provider key may have been exposed, or someone reports that their words were seen by another person.

**Stop the spending or the feature (kill switch).** A kill switch is an environment variable. Change it in Vercel (Project, Settings, Environment Variables), then redeploy: a new value only applies to a new deployment. The feature answers 503 `paused` until you remove the variable and redeploy.

| Set to `1` | Stops |
| --- | --- |
| `SUGGEST_DISABLED` | Replies, warm-up and keywords |
| `SPEAK_DISABLED` | Server voice lines (the device voice still works) |
| `AGENT_DISABLED` | Ask OnBeat and document reading |
| `ASSIST_DISABLED` | The chat assistant |
| `LEARN_DISABLED` | Suggested notes and notes from a document |
| `TRANSCRIBE_DISABLED` | Clearer captions (captions made on the device stay) |
| `PARTNER_DISABLED` | Partner view |

Emergency and typing never depend on any of these. To stop everything at once, set all seven.

**If a key may be exposed.** Revoke it at the provider first, put a new one in Vercel, redeploy. If `SESSION_SECRET` may be exposed, change it too (everyone gets a new session on their next visit).

**Where the logs are.**

- Vercel, Project, Logs: every request and every `[onbeat-report]` line (a scrubbed client error: name, message with words taken out, file and line, page path, version). The server never logs conversation text.
- `/api/health`: is it up, which providers are set up, which are cooling down.
- Sentry, only if `SENTRY_DSN` is set: the same scrubbed reports.
- Provider dashboards (Groq, Cloudflare, Anthropic and so on, Modal, Upstash): spend and usage.

**After.** Write down what happened, what you switched off and when you switched it back on. If anyone's words may have been exposed, tell them and tell the study contact if a study was running.
