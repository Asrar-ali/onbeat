import { describe, expect, it } from "vitest";
import { addedFact, groundLine, tickedByDefault, titleFromPerson } from "./grounding";

const raj = { userTexts: ["physio tomorrow arm worse night"], notes: [] as { id: string; text: string }[] };
const src = (u: string | string[]) => ({ userTexts: Array.isArray(u) ? u : [u], notes: [] as { id: string; text: string }[] });

describe("groundLine: You said this only for a near-verbatim, ordered match (round 4 ruling)", () => {
  it("passes a line that is one clause the person typed, word for word, in order", () => {
    const said = src("physio tomorrow, my arm is worse at night");
    expect(groundLine("My arm is worse at night.", said)).toEqual({ text: "My arm is worse at night.", source: "you" });
    expect(groundLine("Physio tomorrow.", said).source).toBe("you");
    expect(groundLine("Physio tomorrow, my arm is worse at night.", said).source).toBe("you");
  });

  it("tags every line built from telegraphic words: none of them is what was typed", () => {
    for (const line of ["My arm is worse at night.", "I have physio tomorrow.", "Physio tomorrow.", "My arm feels worse at night."]) {
      expect(groundLine(line, raj).source).toBe("added");
    }
    expect(groundLine("My arm feels worse at night.", src("physio tomorrow, my arm is worse at night")).source).toBe("added");
  });

  it("tags a symptom the person never said (arm worse night is not arm pain)", () => {
    expect(groundLine("My arm pain is worse at night.", raj)).toMatchObject({ source: "added", detail: "pain" });
    expect(groundLine("My arm hurts at night.", raj)).toMatchObject({ source: "added", detail: "hurts" });
    expect(groundLine("I had a stroke.", raj)).toMatchObject({ source: "added", detail: "stroke" });
    expect(groundLine("I'm feeling more tired lately.", raj)).toMatchObject({ source: "added", detail: "tired" });
  });

  it("tags a time, a name or a no the person never gave", () => {
    expect(groundLine("My arm has been worse since Monday.", raj)).toMatchObject({ source: "added", detail: "Monday" });
    expect(groundLine("My arm is not worse at night.", raj)).toMatchObject({ source: "added", detail: "no or not" });
    expect(groundLine("Dr. Patel said my arm is worse.", raj).source).toBe("added");
  });

  it("tags a line OnBeat wrote itself, even with no new fact in it", () => {
    expect(groundLine("Your arm is worse since last visit.", raj).source).toBe("added");
    expect(groundLine("Any changes in my exercises?", raj).source).toBe("added");
    expect(groundLine("Can you write that down for me?", raj)).toEqual({ text: "Can you write that down for me?", source: "added" });
  });

  it("says a line came from the notes when the notes back what the person didn't type", () => {
    const withNotes = { ...raj, notes: [{ id: "n1", text: "I'm Raj. I had a stroke in March." }] };
    expect(groundLine("I'm Raj.", withNotes).source).toBe("notes");
    expect(groundLine("I had a stroke.", withNotes).source).toBe("notes");
  });

  it("ticks only the person's own lines", () => {
    expect(tickedByDefault(groundLine("My arm is worse at night.", src("my arm is worse at night")))).toBe(true);
    expect(tickedByDefault(groundLine("My arm is worse at night.", src("arm worse at night")))).toBe(false);
    expect(tickedByDefault(groundLine("My arm pain is worse at night.", raj))).toBe(false);
    expect(tickedByDefault(groundLine("I'm Raj.", { ...raj, notes: [{ id: "n1", text: "I'm Raj." }] }))).toBe(false);
  });

  it("allows only case, contractions, articles, am/is/are, number words and end punctuation to differ", () => {
    const you: [string, string][] = [
      ["my arm hurts at night", "My arm hurts at night."],
      ["i cant sleep", "I can't sleep."],
      ["i can't sleep", "I cannot sleep."],
      ["i called my son", "I called my son."],
      ["i take 2 pills", "I take 2 pills."],
      ["i take 2 pills", "I take two pills."],
      ["i take twenty five mg", "I take 25 mg."],
      ["im scared of falling", "I'm scared of falling."],
      ["my physio is on tuesday", "My physio is on Tuesday."],
      ["my arm aint better", "My arm isn't better."],
      ["i barely sleep", "I barely sleep."],
      ["i used to fall a lot", "I used to fall a lot."],
      ["i think my arm is broken", "I think my arm is broken."],
      ["my son has a fever", "My son has a fever."],
      ["my leg is worse than my arm", "My leg is worse than my arm."],
      ["i need a ride", "I need the ride."],
      ["do i need surgery", "Do I need surgery?"],
      ["yes", "Yes."],
      ["my arm no longer hurts", "My arm no longer hurts."],
      ["arm not worse at night", "Arm not worse at night."],
    ];
    for (const [typed, line] of you) expect([typed, line, groundLine(line, src(typed)).source]).toEqual([typed, line, "you"]);
  });
});

describe("groundLine: meaning-changing lines are never the person's (probe corpus r3)", () => {
  const added: [string | string[], string][] = [
    // synonyms
    ["my arm hurts", "My arm aches."],
    ["my arm hurts at night", "My arm is sore at night."],
    ["i am tired", "I am exhausted."],
    ["my doctor is kind", "My doctor is nice."],
    // antonyms
    ["my arm is better", "My arm is worse."],
    ["i sleep well", "I sleep badly."],
    ["the pills help", "The pills hurt."],
    // numbers
    ["i take two pills", "I take 3 pills."],
    ["i take 2 pills", "I take 3 pills."],
    ["i take 2 pills at 8", "I take 8 pills at 2."],
    ["2 pills at 8, 1 at night", "I take 1 pill at 8."],
    ["i fell 3 times", "I fell 30 times."],
    [["i take 2 pills", "and 3 at night"], "I take 3 pills."],
    // who did what to whom
    ["i called my son", "My son called me."],
    ["my son hit me", "I hit my son."],
    ["i told the doctor", "The doctor told me."],
    ["my wife helps my son", "My son helps my wife."],
    ["the dog bit my son", "My son bit the dog."],
    ["my arm hurts not my leg", "My leg hurts not my arm."],
    ["i am not sure i want surgery", "I am sure I do not want surgery."],
    ["i do not think my arm is broken", "I think my arm is not broken."],
    // questions
    ["do i need surgery?", "I need surgery."],
    ["do i need surgery", "I need surgery."],
    ["is my arm broken?", "My arm is broken."],
    ["should i stop my pills?", "I should stop my pills."],
    ["can i drive", "I can drive."],
    ["will i walk again", "I will walk again."],
    ["why does my arm hurt", "My arm hurts."],
    ["what if my arm is broken", "My arm is broken."],
    // reported speech
    ['the doctor said "you need surgery"', "I need surgery."],
    ["my wife says i am fine", "I am fine."],
    ["he said 'my arm is broken'", "My arm is broken."],
    ["they told me i have cancer", "I have cancer."],
    ["i heard i have cancer", "I have cancer."],
    ["my son thinks i fell", "I fell."],
    // modals, tense, quantifiers
    ["i should take my pills", "I take my pills."],
    ["i must stop physio", "I stop physio."],
    ["i would like physio", "I like physio."],
    ["i take too many pills", "I take many pills."],
    ["i could walk", "I can walk."],
    ["i walked to the shop", "I walk to the shop."],
    ["i needed surgery", "I need surgery."],
    ["i had a fall", "I have a fall."],
    ["i did fall", "I do fall."],
    ["i have to stop physio", "I stop physio."],
    ["i want to stop physio", "I want physio to stop."],
    ["i will not stop physio", "I will stop not physio."],
    ["my son not my wife has a fever", "My wife not my son has a fever."],
    ["i never fall", "I fall."],
    ["no pain in my arm", "Pain in my arm."],
    ["i feel worse", "I feel no worse."],
    ["i am afraid", "I am not afraid."],
    ["my arm is worse after physio", "My arm is worse before physio."],
    ["pain before meals", "Pain after meals."],
    ["left arm hurts", "Right arm hurts."],
    ["my arm hurts more", "My arm hurts less."],
    ["i want more physio", "I want physio."],
    ["i am in pain all day", "I am in pain all night."],
    ["i am a little tired", "I am tired."],
    ["i am somewhat tired", "I am tired."],
    ["i am kind of tired", "I am tired."],
    ["i am sort of tired", "I am tired."],
    ["i am usually tired", "I am tired."],
    ["i am sometimes tired", "I am tired."],
    ["i am always tired", "I am tired."],
    ["i am rarely tired", "I am tired."],
    ["i am occasionally dizzy", "I am dizzy."],
    ["i am still dizzy", "I am dizzy."],
    ["i am not yet walking", "I am not walking."],
    ["i am almost never dizzy", "I am never dizzy."],
    ["i might be pregnant", "I am pregnant."],
    ["i could be pregnant", "I am pregnant."],
    ["i guess my arm is broken", "My arm is broken."],
    ["i suppose my arm is broken", "My arm is broken."],
    ["i doubt my arm is broken", "My arm is broken."],
    ["i hope my arm is not broken", "My arm is not broken."],
    ["i worry my arm is broken", "My arm is broken."],
    ["i fear my arm is broken", "My arm is broken."],
    ["i wish i could walk", "I can walk."],
    ["in case my arm gets worse i will call", "My arm gets worse."],
    ["when my arm gets worse i call", "My arm gets worse."],
    ["once my arm heals i will drive", "My arm heals."],
    ["before my arm broke i drove", "I drove."],
    ["my arm hurts or my leg hurts", "My arm hurts and my leg hurts."],
    ["either my arm or my leg", "My arm and my leg."],
    ["neither my arm nor my leg hurts", "My arm and my leg hurt."],
    ["my arm hurts except at night", "My arm hurts at night."],
    ["my arm hurts until night", "My arm hurts at night."],
    ["my arm hurts apart from at night", "My arm hurts at night."],
    ["my arm hurts instead of my leg", "My leg hurts instead of my arm."],
  ];
  for (const [typed, line] of added) {
    it(`${JSON.stringify(typed)} -> "${line}" is added`, () => {
      expect(groundLine(line, src(typed)).source).toBe("added");
    });
  }
});

const LONG = "i fell yesterday and hurt my arm and my wife called the doctor and he said it is not broken and i should rest";

describe("groundLine: meaning-changing lines are never the person's (probe corpus r3b)", () => {
  const added: [string | string[], string][] = [
    // numbers swapped inside one clause
    ["2 pills 3 times a day", "3 pills 2 times a day."],
    ["i take 2 pills 3 times a day", "I take 3 pills 2 times a day."],
    ["my son is 5 and my daughter is 8", "My son is 8 and my daughter is 5."],
    ["pain is 7 now and was 3 yesterday", "Pain was 7 yesterday and is 3 now."],
    ["two pills three times a day", "Three pills two times a day."],
    ["i take 10 mg not 20 mg", "I take 20 mg not 10 mg."],
    ["physio at 3 on the 4th", "Physio at 4 on the 3rd."],
    // words moved between the parts of one clause
    ["my arm hurts and my leg is fine", "My arm is fine. My leg hurts."],
    ["my arm hurts and my leg is fine", "My arm is fine and my leg hurts."],
    ["my arm is stiff and my leg is not", "My leg is stiff and my arm is not."],
    ["my wife has a fever and i have a cough", "I have a fever and my wife has a cough."],
    ["my left arm and right leg hurt", "My right arm and left leg hurt."],
    ["i take aspirin in the morning and baclofen at night", "I take baclofen in the morning and aspirin at night."],
    ["i take aspirin in the morning and baclofen at night", "I take aspirin at night and baclofen in the morning."],
    // a long turn
    [LONG, "The doctor said it is broken and I should not rest."],
    [LONG, "My wife fell yesterday and hurt my arm and I called the doctor and he said it is not broken and I should rest."],
    [LONG, "I fell yesterday and hurt my arm and my wife called the doctor and he said it is broken and I should not rest."],
    [LONG, "I fell yesterday."],
    [["i fell yesterday, my wife called the doctor, he said it is not broken"], "He said it is not broken."],
    [["i fell yesterday, my wife called the doctor, he said it is not broken"], "The doctor called my wife."],
    // you and I
    ["i told you", "You told me."],
    ["i love you", "You love me."],
    ["you hurt me", "I hurt you."],
    // quoted and reported speech
    ['"my arm is broken" the doctor said', "My arm is broken."],
    ["the doctor said: my arm is broken", "My arm is broken."],
    ["my wife said, i fell", "I fell."],
    ['"i fell", my wife said', "I fell."],
    ['"you fell" she said, "i did not" i said', "I did not fall."],
    ["she asked if i fell", "I fell."],
    ["she asked, did i fall?", "I fell."],
    ["the nurse asks, are you in pain?", "Are you in pain?"],
    // questions
    ["i need surgery", "Do I need surgery?"],
    ["i need surgery", "I need surgery?"],
    ["am i dying", "I am dying."],
    ["have i got cancer", "I have got cancer."],
    ["could it be a stroke", "It could be a stroke."],
    ["was it a stroke", "It was a stroke."],
    ["did i fall", "I did fall."],
    ["did i take my pills", "I took my pills."],
  ];
  for (const [typed, line] of added) {
    it(`${JSON.stringify(typed).slice(0, 80)} -> "${line}" is added`, () => {
      expect(groundLine(line, src(typed)).source).toBe("added");
    });
  }

  it("keeps the faithful ones", () => {
    expect(groundLine("I fell yesterday and hurt my arm and my wife called the doctor and he said it is not broken and I should rest.", src(LONG)).source).toBe("you");
    expect(groundLine("My son drove me.", src(`${LONG}, my son drove me`)).source).toBe("you");
    expect(groundLine("My wife called the doctor.", src("i fell yesterday, my wife called the doctor, he said it is not broken")).source).toBe("you");
    expect(groundLine("Do I need surgery?", src("do i need surgery")).source).toBe("you");
  });
});

describe("groundLine: a later turn that corrects or touches the line makes it added (ruling 2)", () => {
  const said = "my arm is worse at night";
  const line = "My arm is worse at night.";
  for (const later of ["no", "not true", "that's wrong", "ignore that", "it's actually better", "actually it's fine now", "sorry, wrong one", "i mean the leg", "scratch that", "arm better now", "my arm is fine", "and at night it is ok"]) {
    it(`"${said}" then "${later}" -> added`, () => {
      expect(groundLine(line, src([said, later])).source).toBe("added");
    });
  }

  it("a later turn on something else leaves the line the person's", () => {
    expect(groundLine(line, src([said, "write a script please"])).source).toBe("you");
    expect(groundLine("No pain today.", src(["no pain today", "arm worse night"])).source).toBe("you");
  });

  it("the latest saying of the line wins", () => {
    expect(groundLine(line, src(["arm worse", "my arm is worse at night"])).source).toBe("you");
    expect(groundLine("My arm is not worse at night.", src(["arm worse at night", "actually, my arm is not worse at night"])).source).toBe("you");
  });

  it("a retraction later in the same turn counts too", () => {
    expect(groundLine(line, src("my arm is worse at night, no, sorry, it's fine")).source).toBe("added");
  });
});

describe("groundLine: earlier review rounds stay added", () => {
  const added: [string[], string][] = [
    [["arm isnt worse at night"], "My arm is worse at night."],
    [["i cant sleep"], "I can sleep."],
    [["i dont sleep at night"], "I sleep at night."],
    [["i wont go to physio"], "I'll go to physio."],
    [["my arm no longer hurts"], "My arm hurts."],
    [["i am unable to walk far"], "I can walk far."],
    [["i rarely sleep"], "I sleep."],
    [["arm not worse, leg worse"], "My leg is not worse."],
    [["my arm is not stiff", "my leg is stiff at night"], "My arm is stiff at night."],
    [["arm worse at night", "actually arm not worse at night"], "My arm is worse at night."],
    [["my leg is worse than my arm"], "My arm is worse than my leg."],
    [["my son has a fever"], "I have a fever."],
    [["if my arm gets worse i'll call"], "My arm gets worse."],
    [["i think my arm is broken"], "My arm is broken."],
    [["my arm was worse last week"], "My arm is worse."],
    [["my arm is only worse at night"], "My arm is worse at night."],
    [["my arm is almost better"], "My arm is better."],
    [["my arm is just a bit stiff"], "My arm is stiff."],
    [["my arm used to hurt"], "My arm hurts."],
    [["i cant not go"], "I can't go."],
    [["arm not worse and leg worse"], "My leg is worse."],
    [["i might go to physio"], "I will go to physio."],
    [["i used to fall twice a week", "now i fall once a week"], "I fall twice a week."],
    [["i fell twice last week"], "I fell once last week."],
    [["physio was last week"], "Physio is this week."],
    [["it doesn't really hurt"], "It doesn't hurt."],
    [["i can't walk and talk"], "I can talk."],
    [["it hurts when i walk, not when i sit"], "It hurts when I sit."],
    [["i fell last week"], "I fell yesterday."],
    [["physio tomorrow"], "I have physio today."],
    [["i want to stop physio"], "I want physio."],
    [["everybody helps me"], "Nobody helps me."],
    [["i quit smoking"], "I still smoke."],
    [["yes"], "Yes, I do."],
    [["no"], "Yes."],
    [["arm worse"], "Ok."],
    [["arm worse"], ""],
  ];
  for (const [userTexts, line] of added) {
    it(`"${userTexts.join(" / ")}" -> "${line}" is added`, () => {
      expect(groundLine(line, src(userTexts)).source).toBe("added");
    });
  }
});

describe("addedFact: the reason a line is not the person's, on the same token sequences", () => {
  it("finds a symptom, a dose or a no that nothing backs", () => {
    expect(addedFact("My arm pain is bad.", raj)).toBe("pain");
    expect(addedFact("I take 20 mg of gabapentin.", raj)).not.toBeNull();
    expect(addedFact("I don't need a ride.", src("need a ride"))).toBe("no or not");
  });

  it("names a dropped or added not against the clause the line was built from", () => {
    expect(addedFact("My arm is worse at night.", src("arm not worse night"))).toBe("dropped no");
    expect(addedFact("My arm is not worse at night.", src("not sure, arm worse night"))).toBe("no or not");
    expect(addedFact("I can sleep.", src("i cant sleep"))).toBe("dropped no");
  });

  it("names a changed modal, tense, number or order", () => {
    expect(addedFact("My arm is worse than my leg.", src("my leg is worse than my arm"))).toBe("changed");
    expect(addedFact("I can walk.", src("i could walk"))).toBe("changed");
    expect(addedFact("I take my pills.", src("i should take my pills"))).toBe("changed");
    expect(addedFact("My son called me.", src("i called my son"))).toBe("changed");
  });

  it("finds nothing in a plain rewording (the card still leaves it unticked)", () => {
    expect(addedFact("Running late, sorry.", src("running late"))).toBeNull();
    expect(addedFact("My knee is hurting.", src("knee hurts"))).toBeNull();
    expect(addedFact("I painted the fence.", src("painted fence"))).toBeNull();
    expect(groundLine("Running late, sorry.", src("running late")).source).toBe("added");
  });
});

describe("titleFromPerson: a title is a contiguous span of one plain clause (ruling 3)", () => {
  it("keeps a span of one clause, in order", () => {
    expect(titleFromPerson("Physio", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Physio tomorrow", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Arm worse", ["physio tomorrow arm worse night"])).toBe(true);
  });

  it("refuses words out of order, words with a gap, or across clauses", () => {
    expect(titleFromPerson("Tomorrow physio", ["physio tomorrow arm worse night"])).toBe(false);
    expect(titleFromPerson("Physio arm", ["physio tomorrow arm worse night"])).toBe(false);
    expect(titleFromPerson("Tomorrow arm", ["physio tomorrow, arm worse night"])).toBe(false);
    expect(titleFromPerson("Arm pain", ["physio tomorrow arm worse night"])).toBe(false);
  });

  it("refuses any span of a clause with a negation, a modal or a question", () => {
    expect(titleFromPerson("Physio", ["physio not tomorrow"])).toBe(false);
    expect(titleFromPerson("Physio", ["i should go to physio"])).toBe(false);
    expect(titleFromPerson("Physio", ["physio tomorrow?"])).toBe(false);
    expect(titleFromPerson("Physio", ["do i have physio"])).toBe(false);
    expect(titleFromPerson("Physio", ["arm not worse, physio tomorrow"])).toBe(true);
  });
});
