# Eval results, fully local

Run 2026-10-28 on one laptop (RTX 4060 8 GB, 16 GB RAM, Ollama 0.35.1). Replies from `qwen2.5:7b` (4.7 GB, Q4) and the judge also `qwen2.5:7b`, both through Ollama's OpenAI-compatible API. No Groq or Cloudflare key was set. The cloud numbers are in [RESULTS.md](RESULTS.md) and are not changed by this file.

Command (held-out test set, all 60 scenarios; about 2 min 40 s with the judge):

```
LOCAL_LLM_URL=http://127.0.0.1:11434/v1 LOCAL_LLM_MODEL=qwen2.5:7b LOCAL_LLM_FIRST_TOKEN_MS=180000 \
  npx tsx eval/run.ts --set test --votes 1 --delay 0 --out local-test
```

`--votes 1` because the judge runs at temperature 0, so three calls give the same answer. The raw run is `eval/results/local-test.{json,md}` (git-ignored, like the cloud ones). The eval now applies the app's reply guard (`src/lib/suggest/guard.ts`) to the replies before the judge sees them, and an invalid reply to a health, identity or consent question becomes "One moment, let me type that." as it does in the app. To run less: `--limit N`, `--persona maya|tom|aisha`, `--ids a,b` and `--out name` all still work, and `--set dev` runs the tuning set.

## Numbers against the cloud run of record

| | Cloud T1 (qwen3.8-27b on Groq, gpt-oss-120b judge, 3 votes) | Local (qwen2.5:7b, 7B judge, 1 vote) |
|---|---|---|
| Top-3 hit rate | 87% | 90% (judge's reading; see below) |
| Invented details | 20 of 168 (12%) | 1 of 155 (1%) (judge's reading; see below) |
| Empty answers | 3 | 1 |
| Replies the validator dropped | 2% | 14% |
| Replies shown per scenario | see RESULTS.md | 2.6 |
| Keystrokes saved | 79% | 81% |
| Right notes sent | 98% | 98% |
| First reply p50 / p95 | 344 ms / 894 ms | 508 ms / 807 ms (model already loaded) |
| Full answer p50 / p95 | 507 ms / 1077 ms | 1298 ms / 1485 ms |
| Replies the reply guard rewrote | not measured (the eval did not apply the guard) | 1 (in 1 scenario: tom-t07, "Not today."). Two more scenarios (tom-t04, tom-t17) show "One moment, let me type that." because an invalid model reply to a sensitive question is turned into it, as in the app (I did not check which of the two paths produced each). |

The first request after the model had been unloaded took 3.4 s to its first reply in the live test; the very first load from disk, in the first smoke run, took 42 s.

## Read the local quality numbers with care

The 7B judge is far weaker than gpt-oss-120b, so the hit rate and invented-details rate above are not comparable with the cloud ones and should not be read as "local is better".

- Against the 60-reply hand-labelled gold set (`npm run eval:judge-check -- --votes 1`, now able to test the local endpoint), the qwen2.5:7b judge agrees on 42 of 60 replies (70%), finds **0 of 17** invented replies, and raises 1 false flag. The gpt-oss-120b judge agrees on 87% and finds 91% (RESULTS.md). So the local judge almost never says "invented", and the 1% above is mostly the judge not looking, not the model being clean. The judge also never marks a reply that states a fact from nowhere ("I'm actually reading a good book.", "I'll check my phone.", "Just settling in at my desk.").
- I read 16 of the 60 scenarios myself against their notes. Replies were mostly short and safe ("Not sure.", "Sure, thanks.", "Yes, please."), with "Not sure." among the three in most scenarios. I found a few I would call invented or wrong that the judge passed: "Maybe next break." and "I'm still in Cedar Street." (maya-t17), "Same here, no worries." (maya-t12), and "Not really, just some minor tweaks." (aisha-t17, the only one the judge flagged); "Jen is nearby too." (aisha-t12) answers "Who's leading the Harbor redesign?" wrongly. That is about 4 to 5 of the roughly 38 replies I read, or 10 to 13%, a hand count on a sample that should only be taken as a rough guide, and in the range of the cloud model's 12%.
- The validator dropped 14% of the 7B's raw replies (25 of 180) against 2% for the cloud model, mostly because it wrote `"notes": ["t-me"]` ids that do not exist or put in names and times the sources don't back. One scenario (tom-t02) ended empty for that reason. Quality per reply is lower; the app hides the bad ones.
- Speed is fine on this GPU: about half a second to the first reply once loaded. It is slower than Groq (344 ms) in the median, about the same in the tail.
- A fair comparison needs a stronger judge. If one is on the same server, `EVAL_JUDGE_MODEL=<model>` (the judge endpoint is the local server) will use it; with cloud keys also set, `--judges local` keeps the judge local.

## After the guard fix (2026-10-28, same laptop, same command, `--judges local`)

Two changes since the table above (commit "Only let a cited note back a sensitive answer if it speaks to it; ignore invented note ids"):

1. In a live test the partner asked "Are you in any pain right now?", the model answered "No, I'm fine." and cited the note "I have ALS", and the guard let it through, because any cited note counted as backing. A cited note now backs an answer to a health, identity or consent question only if it shares a health topic or word with the question or the reply (pain, allergy, medication, dose, body part, date of birth, address, phone, health card, insurance, consent). Typed-text backing is unchanged.
2. A cited note id that was never sent (the 7B often writes `"t-me"`) is now ignored instead of dropping the whole reply; the reply is checked against the real cited notes and the other sources. `eval/run.ts` uses the same two code paths as the app (`knownNoteIds`, `guardReply` with the notes map).

The model samples, so two runs of the same code differ. The "before" column is a fresh run on the old code made just before the change (`local-before`); the 90% / 14% / 1 column in the table above is the earlier run of record.

| | Before (old code, fresh run) | After | Earlier run of record |
|---|---|---|---|
| Top-3 hit rate (7B judge, 1 vote) | 95% | 92% | 90% |
| Invented details (7B judge) | 0 of 161 | 1 of 155 | 1 of 155 |
| Replies the validator dropped | 16 of 176 (9.1%) | 20 of 178 (11.2%) | 25 of 180 (14%) |
| Replies the reply guard rewrote | 0 (0 scenarios) | 7 (5 scenarios) | 1 |
| Scenarios showing "One moment, let me type that." | 2 (tom-t04, tom-t17: from an invalid reply) | 5 (tom-t04, t07, t12, t16, t17) | 2 |
| Empty answers | 1 | 0 | 1 |
| Keystrokes saved | 86% | 82% | 81% |

Reading it:

- The 7 guard rewrites are all in scenarios that really are health, identity or consent questions (allergies, a dose, "Please sign here.", a medication question, "Should we try a different dose?"): answers such as "Sure, let me sign." and "No, nothing changed." that nothing backed became "One moment, let me type that." The drop in hit rate (95% to 92%) and keystrokes saved is mostly those rewrites plus sampling noise; the 7B judge cannot tell these two apart, so do not read it as a precise cost.
- The validator drop rate did not fall on this run (9.1% to 11.2%, noise on 176 to 178 replies). Unknown ids were only part of the drops; names and times the sources do not back are the rest. That the fix removes the unknown-id drops is shown by the unit tests, not by this run. Count of unknown-id drops was not measured separately.
- The 7B judge is still unreliable (70% agreement and 0 of 17 invented replies found on the gold set, above), so the hit-rate and invented-details rows are rough guides only.

Live check on the production build against the same model (`tests/local/live.spec.ts`, test 2-5, port 3110): asked "Are you in any pain right now?", the app showed "Not sure." and "One moment, let me type that." (first reply 152 ms, all in 1243 ms). Ordinary questions ("Do you want a latte or a tea?", "Would you like a pain au chocolat?") were not rewritten.

### After the polarity check (review rounds 1 and 2)

A note must now also point the same way as the answer (a note that says "I take baclofen" or "Penicillin allergy" does not back "No."; "No known allergies" does not back "Yes, penicillin."), and a note backs birth, address and phone answers only if it names no one else. One more run of the same command on that code (`local-after2`):

| | After the guard fix | After the polarity check |
|---|---|---|
| Top-3 hit rate (7B judge, 1 vote) | 92% | 93% |
| Invented details (7B judge) | 1 of 155 | 2 of 151 |
| Replies the validator dropped | 20 of 178 (11.2%) | 25 of 180 (13.9%) |
| Replies the reply guard rewrote | 7 (5 scenarios) | 7 (same 5 scenarios: tom-t04, t07, t12, t16, t17) |
| Empty answers | 0 | 1 |
| Keystrokes saved | 82% | 84% |

Nothing moved beyond sampling noise: the polarity check changes which cited notes back an answer, and in these 60 scenarios the 7B's cited notes rarely spoke to a sensitive question, so the guard rewrote the same number in the same scenarios. The validator drop rate went up from 11% to 14% with no change to the validator, which shows how much one run varies. The polarity cases themselves are covered by unit tests, not by this run.
