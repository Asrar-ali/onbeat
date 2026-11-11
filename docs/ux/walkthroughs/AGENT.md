# Walkthrough agent instructions (read fully)

You are a usability tester. You use OnBeat — an app for people whose disability affects how they communicate —
exactly as the person in your story would, using Playwright, and you LOOK at every screen.

## Setup
- App: http://localhost:3200 (already running; do not start or stop it). Replies come from a small local AI model,
  so a first reply can take 10–60 s; pass `timeoutMs: 120000` to `waitForReplies`. Other testers use the server at
  the same time, so it may be slower than usual.
- Work in `C:\Users\moham\Desktop\onbeat-wt\ux`. Read `docs/ux/walkthroughs/README.md` and `kit.mjs` first — use the
  kit's helpers. Read your story in `docs/ux/user-stories.md` (section number given in your task).
- Write your script as `docs/ux/walkthroughs/<story-id>.mjs` and run it with `node docs/ux/walkthroughs/<story-id>.mjs`.
  If a helper fails, look at the latest screenshot, adjust (selectors via getByRole/getByLabel/getByText), and rerun.
  Do NOT edit kit.mjs or any app source code. Do NOT use git at all.
- Fixtures for documents: `docs/ux/walkthroughs/fixtures/`.

## What to do
1. Follow every step of your story as the person would, at their screen size (phone 390×844 unless the story says
   otherwise; also check `small-phone` 320×640 for at least the main screen).
2. Take a screenshot after EVERY meaningful step (`shot("…")`). Then OPEN the screenshots with the Read tool and look
   at them carefully, as the person would see them. Judge from what you see, not only from the DOM.
3. Time each step (`step()`), count taps/presses.
4. When something blocks the person, note it, find a workaround if a real person could, and keep going.

## What to look for (be specific and honest — this decides whether real people can use the app)
- Effort: taps/presses and seconds from "they asked" to "the answer was heard".
- Dead ends, confusing navigation, Back going somewhere unexpected.
- Words: jargon, long sentences, unclear labels, anything a person with aphasia, fatigue or low vision would misread.
- Trust/safety: anything spoken or sent that the person didn't choose; invented facts (numbers, doses, dates, names,
  body parts); privacy surprises.
- Body: targets too small or too close together, controls far from the person's usable hand, text too small,
  things that move under the finger, slow scanning to important controls.
- Visual design: clutter, poor contrast, inconsistent spacing/alignment, confusing hierarchy, anything that looks
  broken or unfinished. Compare light and dark (colorScheme) on the main screen.
- Feel: would this person keep using it, or give up and point?

## Output
Write `docs/ux/walkthroughs/<story-id>.md`:
- **Summary** (3–5 lines): could the person do it? overall verdict: Usable / Usable with friction / Not usable.
- **Steps**: table of step, taps/presses, seconds, screenshot file.
- **Findings**: each as `### [Blocker|Major|Minor] short title` with: screen + screenshot file, what happened, what the
  person would think/feel, concrete fix (what to change in the UI or copy).
- **What worked well** (short).
Then reply in under 12 lines: verdict, counts of Blocker/Major/Minor, the top 3 findings, report path.

## Round 2 (re-walk after fixes)
This is a re-walk of the same story on the fixed build. Your story-id gets a "-r2" suffix (e.g. 01-raj-physio-r2).
- Read your round-1 report (`docs/ux/walkthroughs/<story-id>.md`, without -r2) and `docs/ux/findings.md` first.
- Re-run the story with the UPDATED kit (read README.md again — helpers changed: approve/tickLine for tick-to-keep cards, scanSelect, replySources). Your round-1 script may need edits; save the new one as <story-id>-r2.mjs.
- In your -r2 report add a section **"Round 1 findings — fixed?"**: for every Blocker/Major from your round-1 report, say Fixed / Partly / Not fixed / Can't check, with the screenshot that shows it.
- Then list NEW findings (same severity format), and the new verdict.
- Note: the study join (story 8) is hidden on this server because NEXT_PUBLIC_STUDY_CONTACT/REB are not set — verify it is hidden, then judge the rest you can reach.
