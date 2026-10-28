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
