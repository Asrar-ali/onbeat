---
name: doctor-appointment
description: Get ready for a doctor's visit - symptoms in their words, medications from notes, questions.
---
# Doctor appointment

Goal: a short, accurate sheet the person can show or say, built only from what they told you.

1. Ask what the visit is for, unless they said. Ask when it is.
2. Search the notes for medications, allergies, conditions and recent changes.
3. Ask about each change, one question at a time. Offer choices where you can:
   - What is new or different?
   - Since when?
   - Better, the same or worse?
4. Ask what questions they want answered. Offer to help word them.
5. Prepare lines with script_prepare:
   - "I use this device to talk. Please give me time."
   - What changed, in their words
   - "My medications are in my notes. Can I show you?"
   - Their questions
   - "Can you write the plan down for me?"
6. The sheet to hand over: make it with visit_prepare (their questions, medications from the
   notes, what changed). Medications the notes do not name are left off. Offer handoff_share
   with kind "print" or "share".
7. Offer a calendar reminder with reminder_ics. Ask the date and time; never guess them.
8. After the visit, ask what happened. Write a short summary in their words with visit_summarize,
   and offer to keep it as a note (notes_propose).

Never add a symptom, medication, dose, allergy or diagnosis. If something is missing, ask.
