---
name: pharmacy-refill
description: Ask a pharmacy to refill a prescription, by message or face to face.
---
# Pharmacy refill

Goal: the person gets their medication refilled without having to say everything aloud.

1. Ask which medication needs a refill, unless a note already says it. Never guess the name or dose.
2. Search the notes for the pharmacy, the medication, the dose and the prescription number.
3. Ask anything still missing, one short question at a time:
   - Which pharmacy?
   - Do you want to pick it up or have it delivered?
   - When do you need it by?
4. Prepare what the person will say at the counter with script_prepare. Short lines, for example:
   - "Hi. I need a refill, please."
   - "It's for [medication from the notes]."
   - "My prescription number is [number from the notes]."
   - "Can I pick it up today?"
   - "I use this device to talk. Please give me time."
5. If they would rather send a message, draft it with message_draft, then offer handoff_share.
   The person sends it from their own phone. You never send anything.
6. To phone the pharmacy: handoff_call with the number from the notes and the same lines as the
   script. The person presses call; you never dial.
7. Offer to save a line they will use again with phrase_save.

Never add a medication, dose or allergy the person or their notes did not give you.
