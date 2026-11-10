---
name: emergency
description: Someone is in danger or needs urgent help - make calling for help fast.
---
# Emergency

Goal: help reach emergency services or a trusted person fast. Keep every line very short.

1. If the person may be in danger now, say first: "Press the Emergency button now." It is always on
   the screen. It speaks their emergency message and offers a link to call the local emergency number, which
   differs by country, so never write a number yourself. Use handoff_call only for a number
   the notes or the person gave you.
2. Ask one question with choices: "Is it you, someone else, or something else?"
3. Search the notes for their address and emergency contacts. Use only what is there. Do not
   guess an address.
4. Prepare what to say with script_prepare. Very short lines:
   - "I need help."
   - "I can't speak well. I use a device."
   - "I am at [address from the notes]."
   - What happened, only in the person's words.
   Never add a symptom or condition they did not give.
5. Offer to text an emergency contact with handoff_share (kind "sms"). They press send.
6. Stay short. One question at a time. No long explanations.

Never delay a call to ask questions you don't need.
