/**
 * A small word-to-emoji map, local and offline. Unicode emoji only, drawn by the system's own font: no
 * symbol set, no licence, nothing downloaded. A picture is only ever a cue shown beside its word;
 * the word is always there and is what is read out and what is said.
 */

/** One line per picture: the emoji, then the words it stands for. */
const TABLE = `
✅ yes yeah yep ok okay sure correct agree
❌ no nope wrong
🚫 don't dont never refuse
✋ stop wait halt
➕ more extra again another
🙏 please
😊 thanks thank welcome
👋 hello hi hey goodbye bye
🆘 help emergency
🚑 ambulance
🚨 urgent
🤕 pain hurt hurts sore ache headache injury
🤒 sick ill fever unwell
🤢 nausea nauseous vomit
😴 tired sleepy exhausted sleep nap
🛏️ bed rest lie
🌙 night tonight bedtime
☀️ day morning sun sunny
🌤️ afternoon
🌆 evening
😀 happy glad great
😄 ha haha funny laugh
😢 sad cry crying upset
😠 angry mad
😰 worried anxious nervous scared afraid
😕 confused lost
😌 calm relaxed relief
😐 fine meh
🥶 cold freezing chilly
🥵 hot warm sweating
💧 water drink thirsty wet
🥤 juice drink
🍵 tea
☕ coffee
🥛 milk
🍴 food eat hungry meal dinner lunch breakfast
🍎 apple fruit
🍞 bread toast
🍚 rice
🍲 soup
🍰 cake dessert
🍪 biscuit cookie snack
🧂 salt
🚽 toilet bathroom loo restroom commode wc
🚿 shower wash
🛁 bath
🧼 soap clean
🪥 teeth toothbrush
🧻 tissue
🏠 home house
🏥 hospital clinic ward
👩‍⚕️ doctor nurse gp
💊 medicine medication pills pill tablet tablets drug
💉 injection needle jab
🌡️ temperature thermometer
🩺 check checkup
🦵 leg knee foot feet walk walking
🦾 arm arms
💪 exercise strong
🖐️ hand hands
🧠 brain stroke memory
👁️ eye eyes see
👂 ear ears hear hearing
👃 nose
👄 mouth lips
🗣️ speak speech talk voice say
🦷 tooth
🫀 heart
🫁 lung lungs breathe breathing breath
🦴 bone spine neck
🧑 head face
🏃 physio physiotherapy therapy physiotherapist
🧑‍🦽 wheelchair chair
🦯 cane stick
🚶 stand
🪑 sit seat
🛋️ sofa couch
🚪 door
🪟 window
💡 light lamp
🌬️ air fan breeze
🔥 heater fire
❄️ ice freezing
🔊 loud louder volume
🔇 quiet silent mute
🔈 softer
📞 phone call
📱 mobile text message
📺 tv television
🎵 music song radio
📖 read book
✍️ write pen
💻 computer laptop
🔋 battery charger charge
👪 family
👨 dad father husband
👩 mum mom mother wife
👧 daughter girl
👦 son boy
👶 baby
👵 grandma nan
👴 grandpa
🧑‍🤝‍🧑 friend friends
🐕 dog
🐈 cat
🏫 school
🏢 work office
🛒 shop shopping store
🏦 bank
🚗 car drive
🚌 bus
🚆 train
🚕 taxi
✈️ plane flight
🅿️ parking
🌳 outside garden park walk
🏖️ holiday vacation
⛪ church
🕌 mosque
💈 barber haircut
👕 clothes shirt dress
👟 shoes shoe socks
🧥 coat jacket
🧤 gloves
🧣 scarf
🕐 time clock hour
⏳ later soon minute minutes
📅 today tomorrow yesterday date appointment
⌨️ typing
❓ what question why how when where who which
🤔 maybe think thinking unsure
👍 good ready
👎 bad
❤️ love care
🤗 hug
🙂 smile
💤 dream
🛌 lying
😷 mask cough cold flu
🤧 sneeze
😵 faint
😵‍💫 dizzy dizziness
😫 stress stressed
💬 chat conversation
🔁 repeat
⬆️ up higher
⬇️ down lower
🔄 turn
🎯 here there
🫶 comfortable comfort
🪞 mirror
✂️ cut
🧴 cream lotion
🩹 plaster bandage dressing
🧦 sock
🪒 shave
🧺 laundry
🍳 egg eggs
🥩 meat
🐟 fish
🥔 potato
🥕 vegetables vegetable carrot
🍌 banana
🍊 orange
🧀 cheese
🍷 wine
🍺 beer
🧃 straw
🥄 spoon
🍴 fork knife
🥣 bowl cereal
🔑 key keys
👓 glasses
🦻 hearing-aid
💰 money
💳 card
📝 note notes list
📷 photo picture camera
🎬 film movie
⚽ football sport game
🃏 cards play
🧩 puzzle
🌧️ rain raining
💨 wind windy
🌈 weather
🔔 bell
⏰ alarm
🛑 end finish done
▶️ start begin go
⏸️ pause
🆗 alright
🎉 birthday party celebrate
🎄 christmas
🙌 well
😮 surprised wow
😬 uncomfortable awkward
🥺 lonely miss
😡 furious frustrated
😞 disappointed
🤝 meet meeting
🧘 relax meditation
🏋️ gym
🪜 stairs steps
🛗 lift elevator
🧍 standing
🫳 give
🫴 take
📥 get bring fetch
📤 put
👈 point
🔍 look find search
🤲 want need
🥱 yawn bored
😎 cool
🤞 hope
🙁 sorry
🙇 apologise
`;

const MAP = new Map<string, string>();
for (const line of TABLE.split("\n")) {
  const [emoji, ...words] = line.trim().split(/\s+/);
  if (!emoji) continue;
  // The first picture given for a word is the one it keeps.
  for (const w of words) if (!MAP.has(w)) MAP.set(w, emoji);
}

/** How many words have a picture. */
export const PICTURE_COUNT = MAP.size;

const clean = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** The picture for one word, or null. Case, punctuation and a plural ending do not matter. */
export function pictureForWord(word: string): string | null {
  const w = clean(word);
  if (!w) return null;
  return MAP.get(w) ?? (w.endsWith("es") ? MAP.get(w.slice(0, -2)) : undefined) ?? (w.endsWith("s") ? MAP.get(w.slice(0, -1)) : undefined) ?? null;
}

/** Words that turn a sentence round: a picture of what follows would say the opposite. */
const NEGATIONS = /^(no|not|never|nothing|none|nope|neither|nor|nobody|cannot|without|unable|gone|stopped|stop|less|free|better|eased|easing|improved|improving|reduced|hardly|barely|don't|dont|doesn't|didn't|can't|cant|won't|wont|isn't|aren't|wasn't|couldn't|wouldn't|shouldn't)$/;

/** Words that carry the meaning of a line only through the rest of it, so they do not name it. "help" has its picture as a bare word only. */
const LEADING_ONLY = new Set(["please", "thanks", "thank", "more", "again", "ok", "okay", "sure", "good", "fine", "well", "here", "there", "want", "need", "get", "give", "take", "put", "look", "say", "check", "go", "start", "end", "turn", "sit", "stand", "cold", "hot", "what", "when", "where", "who", "why", "how", "which", "ha", "help", "left", "right", "back"]);

/** What the person is feeling or needing. These name a line before anything else, so a body part never speaks for it. */
const SYMPTOMS = new Set([
  "pain", "hurt", "hurts", "hurting", "sore", "ache", "aches", "aching", "headache", "sick", "ill", "fever", "unwell", "nausea", "nauseous", "vomit",
  "dizzy", "dizziness", "faint", "tired", "sleepy", "exhausted", "toilet", "bathroom", "loo", "restroom", "water", "thirsty", "food", "hungry", "drink", "eat",
  "medicine", "cough", "sneeze", "scared", "afraid", "anxious", "worried", "sad", "cold", "hot",
]);

/** Parts of the body: weaker than any other key word, since they only say where, not what. */
const BODY = new Set(["arm", "arms", "leg", "legs", "knee", "foot", "feet", "hand", "hands", "head", "face", "back", "neck", "eye", "eyes", "ear", "ears", "nose", "mouth", "lips", "tooth", "heart", "lung", "lungs", "bone", "spine", "brain"]);

const RIGHT = /\b(turn right|on the right|to the right|right side)\b/i;
const LEFT = /\b(turn left|on the left|to the left|left side)\b/i;

/**
 * The one picture for a reply or a phrase: the key word that says what is wanted or felt, else the first other
 * key word. Never more than one, and none when the line says no or not (so a picture of "water" is never shown
 * for "I don't want water"). A reply of a single word is the word's own picture.
 */
export function pictureForReply(text: string): string | null {
  const words = text.match(/[\p{L}][\p{L}'’-]*/gu) ?? [];
  if (words.length === 0) return null;
  if (words.length === 1) return pictureForWord(words[0]);
  const lower = words.map(clean);
  if (lower.some((w) => NEGATIONS.test(w) || w.endsWith("n't"))) return null;
  if (RIGHT.test(text)) return "➡️";
  if (LEFT.test(text)) return "⬅️";
  const mapped = lower.filter((w) => pictureForWord(w));
  const pick = mapped.find((w) => SYMPTOMS.has(w)) ?? mapped.find((w) => !LEADING_ONLY.has(w) && !BODY.has(w)) ?? mapped.find((w) => !LEADING_ONLY.has(w));
  return pick ? pictureForWord(pick) : null;
}
