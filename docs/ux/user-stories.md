# OnBeat user stories for walkthroughs

Date: 2026-11-04. These are the people we test OnBeat as before hosting. Each story is a script a tester (human or
agent) follows in the real app, with what "usable" means for that person. Names are invented. The first three are
the people Dr. Klarner's lab is most likely to meet: stroke and spinal cord injury survivors.

How to judge every story:
- **Time and effort:** count taps/presses and seconds from "they asked" to "the person's answer was heard".
- **Dead ends:** any screen where the next step isn't obvious, or Back doesn't go where expected.
- **Words:** any label or message a person with aphasia, fatigue or low vision would misread. Plain words, short sentences.
- **Trust:** anything said or sent that the person didn't choose; anything that looks like it might be.
- **Body:** targets too small for a shaky or one-handed tap, things out of reach of the active hand, scanning that is slow
  to reach what matters, text too small at the person's caption size.
- **Feel:** would they keep using it next week, or put the phone away and point instead?

---

## 1. Raj — stroke, aphasia, left hand only, physio visit

Raj is 62. A left-hemisphere stroke eight months ago left him with word-finding trouble (he knows what he means but
the words don't come) and weakness on his right side. He uses his phone with his left thumb. He tires by the afternoon.

**Setup (his daughter sits with him, 5 minutes):** create profile "Raj"; About: "I had a stroke. I understand
everything. Words are hard. Give me time." Abilities: hands = left, reading = keywords, typing = slow, speech = slurred.
People: "Maria — my physio". Place: "Physio clinic".

**Story A — morning, prepared at home:** Raj opens Ask OnBeat and asks (typing slowly, a few words): "physio tomorrow
arm worse night". He wants a short script he can say tomorrow. He reviews the draft and saves it as a script.

**Story B — the visit (afternoon, energy check-in "Low"):** at the clinic Raj picks Place = Physio clinic, Talking
with = Maria, pack = Physio. He shares Partner view with Maria's phone. Maria (typed via "+ They said" in the test)
asks "How's the arm been this week?" Raj runs his script one step at a time. Maria interrupts: "Does it hurt at night
or just feel stiff?" Raj uses **Words**: picks "night", "stiff", "not pain" and speaks a sentence. Then "Back to my
script" and finishes.

**Usable means:** everything Raj needs is within the left half of the screen; 2 big choices at a time on a low day;
no sentence is spoken that adds pain, numbers or body parts he didn't pick; he can finish the visit without his
daughter; Maria's phone shows his words large.

## 2. Lena — spinal cord injury (C5), one head switch

Lena is 34. A cycling accident (C5) left her with limited hand use; she uses a head switch for her tablet and some
voice. She reads and writes fluently. She hates apps that need precise taps.

**Setup:** Abilities: input = switch, hands = unreliable, typing = slow. Scan mode auto, speed 1.5 s.

**Story A — conversation:** a friend says "Want to watch the game tonight?" Lena answers with one switch only: scan
to a reply, select, hear it. Then a floor line ("Wait, I have more."). Then she needs to stop the voice mid-sentence.

**Story B — paperwork:** Lena uploads a photo of an Ontario disability-support form (use a sample form image/PDF) in
Read and fill, hears the plain-language summary, and fills three fields from her notes, approving each — by switch.

**Story C — emergency:** something is wrong; she reaches the emergency button by switch and it speaks her message.

**Usable means:** every action, including Settings, approval cards, Stop and Emergency, is reachable by the switch
alone; Stop and Emergency take ≤ 2 presses; nothing needs a precise tap; the form is never filled with a value she
didn't approve.

## 3. Tom — laryngectomy, pharmacy pickup

Tom is 58. After a laryngectomy he types fast but can't be heard in public. He's picking up a new prescription.

**Setup:** About + notes: "Medications: baclofen 10 mg, tamsulosin 0.4 mg. Allergic to penicillin. Date of birth:
March 3, 1968. Phone: 807-555-0142."

**Story:** at the pharmacy (pack = Pharmacy), the pharmacist asks: "Can you confirm your date of birth?", then "Any
allergies?", then "Are you still taking baclofen 10?", then "Is this your first time on this one?" Tom answers mostly
with suggested replies. He shares Partner view; the pharmacist types the dosage instructions on her phone ("Take one
tablet twice a day with food") and Tom sees it in his thread.

**Usable means:** date of birth and allergy answers come only from his notes, never invented; a dose he didn't write
is never offered; replies appear fast enough that the pharmacist doesn't move on (aim < 2 s); the typed dosage is
clearly marked as typed by the pharmacist.

## 4. Priya — one week of voice rest after vocal-fold surgery

Priya is 29. Her surgeon told her not to speak for a week. She has never used AAC. She opens OnBeat at a family
dinner, first time, no help.

**Story:** from a cold start she must be talking within about a minute: open the app, skip what she can, set her
name, and answer her mum's "Are you in pain? Do you want soup?" She uses the floor bar to laugh at a joke and "Wait,
I have more." She types a longer answer while family keep talking.

**Usable means:** first spoken reply within ~60 seconds of opening with no reading of help text; nothing asks for an
account or payment; she can reach "Ha!" in one tap; she never feels she has to set up abilities, packs or notes first.

## 5. Maria — the physio, on the other phone (Partner view)

Maria is Raj's physio. She has never heard of OnBeat. Raj shows her a QR code.

**Story:** she scans it (open the partner link in a second browser context at phone size), sees what to do, reads
Raj's captions and lines large, sees "typing…" while he composes, and types a question to him ("Show me where it
hurts?"). Raj turns off the record for a moment: her page says sharing is paused. Raj stops sharing: her page says it
has ended.

**Usable means:** she understands the page in 5 seconds without instructions from Raj; the tips are short; text is
large; nothing asks her to install or sign up; she never sees anything Raj said off the record.

## 6. Ana — Raj's daughter, the supporter

Ana sets up OnBeat for her father from his hospital discharge letter.

**Story:** in setup she uses "Start from a document" with a discharge summary (sample .docx or PDF). OnBeat suggests
notes; Raj approves the ones he wants (Ana reads them aloud to him). Later Ana exports Raj's profile to put on his
tablet.

**Usable means:** suggestions are short and correct; nothing is kept until Raj chooses Keep; Ana never ends up being
the author of what Raj says; export/import works first time.

## 7. Raj — bad day, no network

**Story:** at home, Wi-Fi drops. Raj opens OnBeat (installed). He runs a saved script to tell his wife he's tired.
Then he presses Emergency to check it works (cancel before calling).

**Usable means:** the app opens offline; scripts, quick phrases, floor bar and emergency card all work; anything that
needs the network says so in plain words instead of spinning.

## 8. Jordan — research assistant in Dr. Klarner's lab

**Story:** Jordan sits with a participant (Raj), joins the study with code "LU-STROKE-01" on Raj's device, reads the
consent screen with him, and a week later exports the content-free file. Then helps Raj leave the study.

**Usable means:** consent is readable aloud in short sentences; Raj gives the "I agree" himself; the export contains
no words; leaving is two clear steps.

---

## Walkthrough output

Each walkthrough produces `docs/ux/walkthroughs/<story>.md` with: steps taken (taps/presses and seconds per step),
screenshots of each screen (saved under `docs/ux/walkthroughs/shots/<story>/`), every friction point ranked
**Blocker / Major / Minor**, with the exact screen, what the person would think, and a concrete fix.
