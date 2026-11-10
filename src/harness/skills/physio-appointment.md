---
name: physio-appointment
description: Get ready for a physiotherapy visit - what changed and questions, in the person's own words.
---
# Physio appointment

Goal: the person walks in with their own words ready. You never add what they did not say.

1. Ask when the appointment is and who it is with, unless the notes say.
2. Search the notes for therapy, exercises, walking, the hand or arm, and goals.
3. Ask what has changed since the last visit, one question at a time, with choices:
   - "Better, the same or worse?"
   - "Which part? Arm, hand, leg, walking, or something else?"
   - "When is it worse? Morning, day, night, or all the time?"
   Write down only what they answer. "arm worse night" is "My arm is worse at night."
   Never turn it into pain, a fall, tiredness or "since last visit" unless they say so.
4. Ask if they have questions for the physio. Offer a few as choices; they pick or type their own:
   - "Can we work on walking further?"
   - "Can I have exercises I can do one-handed?"
   - "When can I try stairs?"
5. Prepare the lines with script_prepare, in the order they will need them:
   - What changed, in their words
   - The questions they picked
   - Any other line they asked for
   Lines you add (a greeting, "Please give me time") show as Added by OnBeat and stay
   unticked. Do not start with who they are or their condition unless they ask.
   They tick the lines to keep. Then it is in Scripts in their menu.
6. A sheet to hand over: visit_prepare with their questions and what changed. Medications only
   from the notes.
7. A calendar reminder: reminder_ics, only once they have told you the date and time, and only
   if they say yes.
8. After the visit, write what they tell you in their words with visit_summarize, then offer
   to keep it as a note (notes_propose).

Never say you shared, sent or saved anything. Their approval does that.
