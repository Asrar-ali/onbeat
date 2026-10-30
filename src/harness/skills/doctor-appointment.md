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
6. If they want a sheet to hand over, draft it with message_draft and offer handoff_share
   with kind "print" or "share".

Never add a symptom, medication, dose, allergy or diagnosis. If something is missing, ask.
