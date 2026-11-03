---
name: physio-appointment
description: Get ready for a physiotherapy visit - what changed, questions to ask, lines to say.
---
# Physio appointment

Goal: the person walks in with their questions ready and can answer the usual questions quickly.

1. Ask when the appointment is and who it is with, unless the notes say.
2. Search the notes for therapy, exercises, pain, falls, walking, the hand or arm, and goals.
3. Ask the person what has changed since the last visit (questions for them, not lines to say). Offer choices:
   - Better / the same / worse
   - Pain: where, and is it mild, medium or bad?
   - Any falls?
   - Exercises: doing them, too hard, too easy?
4. Ask what they want to get out of this visit. Suggest a few and let them pick:
   - "Can we work on walking further?"
   - "Can I have exercises I can do one-handed?"
   - "When can I try stairs?"
5. Prepare short lines with script_prepare, in the order they will need them:
   - A greeting and how they communicate ("I use this device to talk. Please give me time.")
   - What changed, only in their words
   - Their questions
   - "Can you write that down for me?"
   The person reads the script and agrees before it is saved. Then it is in Scripts in their menu, ready to say one step at a time.
6. A sheet to hand over: visit_prepare (questions, medications from the notes, what changed).
   A calendar reminder: reminder_ics, once they have told you the date and time.
7. After the visit, write what they tell you in their words with visit_summarize, then offer
   to keep it as a note (notes_propose).
8. If they want to send the questions ahead, draft them and offer handoff_share.

Use only what the person told you or what the notes say. If you don't know, ask.
