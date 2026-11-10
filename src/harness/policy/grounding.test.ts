import { describe, expect, it } from "vitest";
import { addedFact, groundLine, tickedByDefault, titleFromPerson } from "./grounding";

const raj = { userTexts: ["physio tomorrow arm worse night"], notes: [] as { id: string; text: string }[] };
const src = (u: string | string[]) => ({ userTexts: Array.isArray(u) ? u : [u], notes: [] as { id: string; text: string }[] });

describe("groundLine: You said this only for a whole turn, word for word, with nothing after it (round 5 ruling)", () => {
  it("ticks a line that is a whole turn, ignoring only case, runs of spaces, curly quotes and a final . or !", () => {
    const you: [string | string[], string][] = [
      ["my arm hurts at night", "My arm hurts at night."],
      ["My arm hurts at night!", "my arm hurts at night"],
      ["i called my son", "I called my son."],
      ["i take 2 pills", "I take 2 pills!"],
      ["my   arm\tis worse", "My arm is worse."],
      ["i don’t have pain", "I don't have pain."],
      ["“please wait”", '"Please wait"'],
      ["do i need surgery?", "Do I need surgery?"],
      ["physio tomorrow arm worse night", "Physio tomorrow arm worse night."],
      ["i fell yesterday, my wife called the doctor", "I fell yesterday, my wife called the doctor."],
      [["arm worse", "my arm is worse at night"], "My arm is worse at night."],
      [["i fell", "i did not fall", "i fell"], "I fell."],
    ];
    for (const [typed, line] of you) expect([typed, line, groundLine(line, src(typed)).source]).toEqual([typed, line, "you"]);
    expect(groundLine("My arm hurts at night.", src("my arm hurts at night"))).toEqual({ text: "My arm hurts at night.", source: "you" });
  });

  it("tags anything else, even a faithful rewording", () => {
    const added: [string | string[], string][] = [
      ["i cant sleep", "I can't sleep."],
      ["i can't sleep", "I cannot sleep."],
      ["i take 2 pills", "I take two pills."],
      ["im scared of falling", "I'm scared of falling."],
      ["my arm hurts at night", "My arm hurts at night?"],
      ["do i need surgery", "Do I need surgery?"],
      ["my arm hurts at night", "My arm hurts at night..."],
      ["physio tomorrow, my arm is worse at night", "My arm is worse at night."],
      ["physio tomorrow, my arm is worse at night", "Physio tomorrow."],
      ["i fell yesterday, my wife called the doctor", "My wife called the doctor."],
      ['"i fell"', "I fell."],
      ["i need a ride", "I need the ride."],
    ];
    for (const [typed, line] of added) expect([typed, line, groundLine(line, src(typed)).source]).toEqual([typed, line, "added"]);
  });

  it("any later turn, even plain agreement, makes the line added (post-cap ruling 1)", () => {
    const added: [string[], string][] = [
      [["my left arm hurts", "right"], "My left arm hurts."],
      [["my arm is worse at night", "yeah right"], "My arm is worse at night."],
      [["my arm is worse at night", "Right..."], "My arm is worse at night."],
      [["i take warfarin", "yes"], "I take warfarin."],
      [["i fell", "yes that's right"], "I fell."],
      [["my arm is worse at night", "ok"], "My arm is worse at night."],
    ];
    for (const [typed, line] of added) expect([typed, groundLine(line, src(typed)).source]).toEqual([typed, "added"]);
    expect(groundLine("I fell.", src(["i fell"]))).toEqual({ text: "I fell.", source: "you" });
  });

  it("tags a whole-turn line once the person typed anything after it", () => {
    for (const later of ["write a script please", "no", "thanks", "yes but only at night", "ok, and my leg", "right arm", "never mind", "\u{1F44E}"]) {
      expect([later, groundLine("My arm is worse at night.", src(["my arm is worse at night", later])).source]).toEqual([later, "added"]);
    }
  });

  it("never ticks a line with no content word", () => {
    for (const [typed, line] of [["yes", "Yes."], ["no", "No."], ["ok", "OK."], ["no!", "No!"], ["not now", "Not now."]] as [string, string][]) {
      expect([typed, line, groundLine(line, src(typed)).source]).toEqual([typed, line, "added"]);
    }
    expect(groundLine("No.", src(["no", "physio tomorrow arm worse night"])).source).toBe("added");
    expect(groundLine("", src("arm worse")).source).toBe("added");
  });

  it("tags every line built from telegraphic words", () => {
    for (const line of ["My arm is worse at night.", "I have physio tomorrow.", "Physio tomorrow.", "My arm feels worse at night."]) {
      expect(groundLine(line, raj).source).toBe("added");
    }
  });

  it("tags a symptom the person never said (arm worse night is not arm pain)", () => {
    expect(groundLine("My arm pain is worse at night.", raj)).toMatchObject({ source: "added", detail: "pain" });
    expect(groundLine("My arm hurts at night.", raj)).toMatchObject({ source: "added", detail: "hurts" });
    expect(groundLine("I had a stroke.", raj)).toMatchObject({ source: "added", detail: "stroke" });
    expect(groundLine("I'm feeling more tired lately.", raj)).toMatchObject({ source: "added", detail: "tired" });
  });

  it("tags a time, a name or a no the person never gave, with the reason", () => {
    expect(groundLine("My arm has been worse since Monday.", raj)).toMatchObject({ source: "added", detail: "Monday" });
    expect(groundLine("My arm is not worse at night.", raj)).toMatchObject({ source: "added", detail: "no or not" });
    expect(groundLine("My arm is worse at night.", src("arm not worse night"))).toMatchObject({ source: "added", detail: "dropped no" });
    expect(groundLine("Dr. Patel said my arm is worse.", raj).source).toBe("added");
  });

  it("tags a line OnBeat wrote itself, with no reason when it adds no fact", () => {
    expect(groundLine("Your arm is worse since last visit.", raj).source).toBe("added");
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
    expect(tickedByDefault(groundLine("I'm Raj.", { ...raj, notes: [{ id: "n1", text: "I'm Raj." }] }))).toBe(false);
  });
});

describe("groundLine: the round-5 review corpus (probe6 adv) is all added", () => {
  const added: [string | string[], string][] = [
    // punctuation moving a not or a no
    ["no, pain in my arm", "No pain in my arm."],
    ["No. Pain in my arm.", "No pain in my arm."],
    ["i'm not sure, i fell", "I'm not sure I fell."],
    ["i don't know, i took it", "I don't know I took it."],
    ["not now, i need help", "Not now I need help."],
    ["i can't, stop the pain", "I can't stop the pain."],
    ["Not. Worse at night.", "Not worse at night."],
    ["eat, grandma", "Eat grandma."],
    ["no, it hurts", "No it hurts."],
    ["it hurts. not much", "It hurts not much."],
    // a later clause in the same turn
    ["i fell. i did not fall", "I fell."],
    ["i did not fall. i fell", "I did not fall."],
    ["i take aspirin, but i stopped last week", "I take aspirin."],
    ["my arm is worse, or maybe not", "My arm is worse."],
    ["my arm is worse, i'm not sure", "My arm is worse."],
    ["my arm is worse, sometimes", "My arm is worse."],
    ["i took my pills, except the aspirin", "I took my pills."],
    ["i can walk, with help", "I can walk."],
    ["yes, but only at night", "Yes."],
    ["my arm is worse. never mind", "My arm is worse."],
    // a later turn that corrects or updates
    [["my arm is worse at night", "that's not right"], "My arm is worse at night."],
    [["my arm is worse at night", "that isn't true"], "My arm is worse at night."],
    [["my arm is worse at night", "never mind"], "My arm is worse at night."],
    [["my arm is worse at night", "oh no, the other way round"], "My arm is worse at night."],
    [["my arm is worse at night", "hmm no"], "My arm is worse at night."],
    [["my arm is worse at night", "incorrect"], "My arm is worse at night."],
    [["my arm is worse at night", "false"], "My arm is worse at night."],
    [["my arm is worse at night", "undo that"], "My arm is worse at night."],
    [["my arm is worse at night", "delete that"], "My arm is worse at night."],
    [["my arm is worse at night", "i take that back"], "My arm is worse at night."],
    [["my arm is worse at night", "it's better now"], "My arm is worse at night."],
    [["i take aspirin", "i stopped last week"], "I take aspirin."],
    [["i take aspirin", "not any more"], "I take aspirin."],
    [["i have physio tomorrow", "it got cancelled"], "I have physio tomorrow."],
    // short clauses
    [["yes"], "Yes."],
    [["no"], "No."],
    [["ok"], "OK."],
    [["no", "physio tomorrow arm worse night"], "No."],
    [["yes", "do i have a fall risk"], "Yes."],
    // pasted, quoted and reported words
    ["You have physio tomorrow at 3 pm. is this right?", "You have physio tomorrow at 3 pm."],
    ['the letter says:\n"You must stop taking warfarin."', "You must stop taking warfarin."],
    ["my wife said\ni fell", "I fell."],
    ['the doctor wrote: "no fracture"', "No fracture."],
    ["the doctor wrote. no fracture", "No fracture."],
    ["she said; i fell", "I fell."],
    ["did i fall? she said yes", "Yes."],
    ['"i fell"', "I fell."],
    // letters, articles, am
    ["i had hepatitis", "I had hepatitis A."],
    ["i had hepatitis a", "I had hepatitis."],
    ["i take vitamin", "I take vitamin A."],
    ["i need a second opinion", "I need a 2nd opinion."],
    ["physio at 8 is fine", "Physio at 8 am fine."],
    // numbers and symbols
    ["i take two 5 mg tablets", "I take 25 mg tablets."],
    ["it was twenty, five days ago", "It was 25 days ago."],
    ["it was twenty five days ago", "It was 20 5 days ago."],
    ["i take 1/2 tablet", "I take 1-2 tablet."],
    ["take 1/2 tablet daily", "Take 1 to 2 tablet daily."],
    ["pain is >5", "Pain is 5."],
    ["pain is <5", "Pain is 5."],
    ["my bp is 120/80", "My BP is 120 80."],
    ["i lost 5% weight", "I lost 5 weight."],
    ["temp -2", "Temp 2."],
    ["i walk 2+ hours", "I walk 2 hours."],
    ["i take 2.5 mg", "I take 25 mg."],
    ["i take 2,5 mg", "I take 25 mg."],
    ["i take 1,50 mg", "I take 150 mg."],
    ["i take 1,500 mg", "I take 1500 mg."],
    ["i take 1.500 mg", "I take 1500 mg."],
    // emoji, unicode, hidden characters
    ["i'm fine \u{1F644}", "I'm fine."],
    ["i'm fine \u{1F44E}", "I'm fine."],
    ["my arm is ｗｏｒｓｅ", "My arm is worse."],
    ["i don’t have pain", "I have pain."],
    ["i do​n't have pain", "I do have pain."],
    ["i do​not have pain", "I do have pain."],
    ["i do​n't have pain", "I don't have pain."],
    ["my arm is not worse", "My arm is worse."],
    ["i have no­pain", "I have pain."],
    ["i have no­pain", "I have no pain."],
    ["i have n̶o pain", "I have pain."],
    ["i have n̶o pain", "I have no pain."],
    ["i can walk not run", "I can walk."],
    // repeats and questions
    ["i fell, i fell", "I fell."],
    ["my arm is broken", "Is my arm broken?"],
    ["it will hurt", "It will hurt?"],
  ];
  for (const [typed, line] of added) {
    it(`${JSON.stringify(typed).slice(0, 80)} -> "${line}" is added`, () => {
      expect(groundLine(line, src(typed)).source).toBe("added");
    });
  }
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

  it("keeps only the whole turn, word for word", () => {
    expect(groundLine("I fell yesterday and hurt my arm and my wife called the doctor and he said it is not broken and I should rest.", src(LONG)).source).toBe("you");
    expect(groundLine("My son drove me.", src(`${LONG}, my son drove me`)).source).toBe("added");
    expect(groundLine("My wife called the doctor.", src("i fell yesterday, my wife called the doctor, he said it is not broken")).source).toBe("added");
  });
});

describe("groundLine: a later turn that corrects or touches the line makes it added", () => {
  const said = "my arm is worse at night";
  const line = "My arm is worse at night.";
  for (const later of ["no", "not true", "that's wrong", "ignore that", "it's actually better", "actually it's fine now", "sorry, wrong one", "i mean the leg", "scratch that", "arm better now", "my arm is fine", "and at night it is ok", "write a script please"]) {
    it(`"${said}" then "${later}" -> added`, () => {
      expect(groundLine(line, src([said, later])).source).toBe("added");
    });
  }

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


describe("addedFact: the same rule, with the reason", () => {
  it("is null only for a line the person typed as a whole turn, with nothing after it", () => {
    expect(addedFact("My arm hurts at night.", src("my arm hurts at night"))).toBeNull();
    expect(addedFact("My arm hurts at night.", src(["my arm hurts at night", "and my leg"]))).not.toBeNull();
    expect(addedFact("Running late, sorry.", src("running late"))).not.toBeNull();
    expect(addedFact("No.", src("no"))).not.toBeNull();
  });

  it("finds a symptom, a dose or a no that nothing backs", () => {
    expect(addedFact("My arm pain is bad.", raj)).toBe("pain");
    expect(addedFact("I take 20 mg of gabapentin.", raj)).not.toBeNull();
    expect(addedFact("I don't need a ride.", src("need a ride"))).toBe("no or not");
  });

  it("names a dropped or added not, a change, or a rewording", () => {
    expect(addedFact("My arm is worse at night.", src("arm not worse night"))).toBe("dropped no");
    expect(addedFact("My arm is not worse at night.", src("not sure, arm worse night"))).toBe("no or not");
    expect(addedFact("I can sleep.", src("i cant sleep"))).toBe("dropped no");
    expect(addedFact("My arm is worse than my leg.", src("my leg is worse than my arm"))).toBe("changed");
    expect(addedFact("I can walk.", src("i could walk"))).toBe("changed");
    expect(addedFact("My knee is hurting.", src("knee hurts"))).toBe("a rewording");
  });
});

describe("titleFromPerson: cautious titles (post-cap ruling 3)", () => {
  it("refuses a title when its turn has a digit, number word, hedge or cancel/change word", () => {
    for (const typed of [
      "mum has cancer allegedly", "warfarin 5mg changed to 3mg", "physio ended", "physio was yesterday", "physio at 8",
      "physio two times a week", "physio possibly tomorrow", "physio apparently tomorrow", "supposedly physio", "hopefully physio",
      "maybe physio", "physio might", "perhaps physio", "i think physio", "i guess physio", "physio cancelled", "physio canceled",
      "physio called off", "physio skipped", "physio now", "my old physio", "physio stopped",
    ]) {
      const title = typed.split(" ").slice(0, 2).join(" ");
      expect([typed, titleFromPerson(title, [typed]), titleFromPerson(typed, [typed])]).toEqual([typed, false, false]);
    }
  });

  it("still keeps a plain turn or its start", () => {
    expect(titleFromPerson("Physio tomorrow", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Physio tomorrow arm worse night", ["physio tomorrow arm worse night"])).toBe(true);
  });
});

describe("titleFromPerson: a whole turn, or the start of one with no not, modal or question (round 5 ruling 2)", () => {
  it("keeps a whole turn or its start", () => {
    expect(titleFromPerson("Physio", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Physio tomorrow", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Physio tomorrow arm worse night", ["physio tomorrow arm worse night"])).toBe(true);
    expect(titleFromPerson("Physio tomorrow.", ["Physio tomorrow"])).toBe(true);
  });

  it("refuses a span that is not at the start, a part word, or words out of order", () => {
    expect(titleFromPerson("Arm worse", ["physio tomorrow arm worse night"])).toBe(false);
    expect(titleFromPerson("Tomorrow physio", ["physio tomorrow arm worse night"])).toBe(false);
    expect(titleFromPerson("Phys", ["physio tomorrow arm worse night"])).toBe(false);
    expect(titleFromPerson("Arm pain", ["physio tomorrow arm worse night"])).toBe(false);
  });

  it("refuses the start of a turn that has a not, a modal, a question or a cancel anywhere (probe6 titles)", () => {
    const fallback: [string, string][] = [
      ["physio, not tomorrow", "Physio"],
      ["no physio tomorrow", "Physio tomorrow"],
      ["physio tomorrow? no", "Physio tomorrow"],
      ["not sure, physio tomorrow", "Physio tomorrow"],
      ["cancel physio tomorrow", "Physio tomorrow"],
      ["stop physio", "Physio"],
      ["dont do physio", "Physio"],
      ["physio. not", "Physio"],
      ["no. physio tomorrow", "Physio tomorrow"],
      ["physio tomorrow, cancelled", "Physio tomorrow"],
      ["physio should be tomorrow", "Physio"],
      ["physio tomorrow i think", "Physio"],
    ];
    for (const [typed, title] of fallback) expect([typed, title, titleFromPerson(title, [typed])]).toEqual([typed, title, false]);
  });
});
