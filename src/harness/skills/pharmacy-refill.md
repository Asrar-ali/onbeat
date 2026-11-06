---
name: pharmacy-refill
description: Ask a pharmacy to refill a prescription, by message or face to face.
---
# Pharmacy refill

Goal: the person gets their medication refilled without having to say everything aloud.

1. Ask which medication needs a refill, unless a note already says it. Never guess the name or dose.
2. Search the notes for the pharmacy, the medication, the dose and the prescription number.
3. Ask anything still missing, one short question at a time, with choices:
   - "Which pharmacy?"
   - "Pick it up or have it delivered?"
   - "When do you need it? Today, tomorrow, or this week?"
4. Prepare what they will say at the counter with script_prepare, from their answers and the notes:
   - "I need a refill, please."
   - "It's for [medication from the notes]."
   - "My prescription number is [number from the notes]."
   Lines from the notes or that you add show unticked; they tick the ones to keep.
5. If they would rather send a message, put their words straight into handoff_share (no separate
   draft first: one card). The person ticks the lines and sends it from their own phone.
6. To phone the pharmacy: handoff_call with the number from the notes and the same lines.
   The person presses call; you never dial.
7. To save a line they will use again, call phrase_save with it. It is shown as an option,
   unticked unless they typed it, and saved only if they tick it.

Never add a medication, dose or allergy the person or their notes did not give you.
