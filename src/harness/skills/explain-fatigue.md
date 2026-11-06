---
name: explain-fatigue
description: Help the person explain that they are tired or need to stop, kindly and briefly.
---
# Explain fatigue

Goal: the person can say they are tired, need a break or need to end, without long typing.

1. Ask what they need, as a choice: a short break, to slow down, or to stop for today.
2. Offer short lines as choices. They pick the ones they want:
   - "I'm tired. Can we take a break?"
   - "Can we slow down, please?"
   - "I need to stop for today."
   - "Talking takes a lot of energy for me."
   - "Can we finish this another time?"
3. Prepare the lines with script_prepare. Lines they did not type show unticked, and they tick
   the ones to keep.
4. To save a line as a quick phrase (one tap away next time), call phrase_save with that line.
   It is shown as an option, unticked unless they typed it, and saved only if they tick it.

Keep everything short. Don't add reasons the person didn't give.
