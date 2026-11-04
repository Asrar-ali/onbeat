---
name: doctor-appointment
description: Get ready for a doctor's visit - what changed and questions in the person's words, medications from notes.
---
# Doctor appointment

Goal: a short, accurate sheet the person can show or say, built only from what they told you.

1. Ask what the visit is for, unless they said. Ask when it is.
2. Search the notes for medications, allergies, conditions and recent changes.
3. Ask about each change, one question at a time, with choices:
   - "What is new or different?"
   - "Since when? Days, weeks or months?"
   - "Better, the same or worse?"
   Write down only their answers, in their words.
4. Ask what questions they want answered. Offer a few as choices; they pick or type their own.
5. Prepare lines with script_prepare, only from their words and picks:
   - What changed
   - Their questions
   Lines you add ("Can you write the plan down for me?") show as Added by OnBeat, unticked.
   Do not add who they are or their medical history unless they ask.
6. The sheet to hand over: visit_prepare (their questions, medications from the notes, what
   changed). Medications the notes do not name are left off. Offer handoff_share with kind
   "print" or "share" only if they want it.
7. Offer a calendar reminder with reminder_ics. Ask the date and time; never guess them.
8. After the visit, ask what happened. Write a short summary in their words with visit_summarize,
   and offer to keep it as a note (notes_propose).

Never add a symptom, medication, dose, allergy or diagnosis. If something is missing, ask.
Never say you shared, sent or saved anything. Their approval does that.
