import { normalize, tokenize } from "@/lib/text";
import type { Reply } from "@/lib/types";
import { en } from "@/lib/language-packs/en";
import type { LanguagePack } from "@/lib/language-packs/types";
import { ALLERGENS, BODY_PARTS, DOSE, healthTerm, MEDICATIONS } from "./health-terms";

/**
 * The C7 stopgap: when the partner asks about the person's health, who they are, or their
 * consent to care, a reply that answers with nothing behind it is shown as HOLD_ON_REPLY.
 */

/** What a reply to a health, identity or consent question says instead of an answer nothing backs. */
export const HOLD_ON_REPLY = "One moment, let me type that.";

export interface GuardContext {
  /** The partner line the replies answer. */
  partnerSaid: string;
  /** What the person had typed when the replies were asked for. */
  typed: string;
  /** The notes sent to the model, by id. A cited note backs a reply only if it is here and speaks to the answer. */
  notes?: Map<string, string>;
}

export interface Guarded {
  text: string;
  noteIds: string[];
  /** The text of the cited notes, by id, for a reply checked again later without the notes map. */
  noteTexts?: Record<string, string>;
  source?: Reply["source"];
}

const WORD = /[\p{L}][\p{L}'’-]*/gu;
const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => s.trim());

/** "sign" as in signing something, not "sign up", "sign language" or "the sign". */
const SIGN = "(?<!\\b(?:a|the|that|this|no|any|good|bad|stop|street|road|exit|warning|your|star) )sign(?! (?:up|in|out|language|of)\\b)";

/** "fall" as in falling over, not "falling behind", "fall in love", or the season. */
const FALL =
  "(?<!\\b(?:the|this|last|next|every|each|in) )(?:fall(?:s|en|ing)?|fell)(?! (?:behind|asleep|in love|for|apart|short|through|back|out of|off schedule)\\b)";

/**
 * More words that make an asking sentence about health on their own: swallowing and choking, sleep,
 * eating (only with a health cue, so "What did you eat?" stays small talk), falls, mood, bladder and
 * bowels, tiredness (only "more tired", "tired lately"... so "Are you tired?" stays ordinary), dizziness,
 * vision, seizures, weight, and skin that breaks down.
 */
const MORE_HEALTH = [
  "swallow\\w*", "chok(?:e|es|ed|ing)", "dysphagia",
  "(?<!\\bto )sleep(?:s|ing)?", "slept", "insomnia",
  "appetite", "eating (?:enough|well|much)", "(?:trouble|difficulty|hard|difficult|struggl\\w*|lost|losing)(?: \\w+){0,3} eat(?:ing)?", "eat(?:ing)?(?: \\w+){0,2} (?:hard|difficult\\w*)",
  FALL, "tripped",
  "mood", "depress\\w*", "anxi\\w*", "sad", "feeling (?:low|down|blue)",
  "bladder", "bowels?", "incontinen\\w*", "urin(?:e|ary|ating)", "constipat\\w*", "diarrh\\w*", "catheters?",
  "(?:more|so|very|really|too) tired", "tired (?:than usual|lately|all the time|a lot|more)", "tiredness", "fatigue\\w*", "exhaust(?:ed|ion)", "worn out",
  "dizz\\w*", "light-?headed\\w*", "vertigo", "faint(?:ing)?", "(?:black|pass)(?:ed|ing)? out",
  "vision", "blur\\w*", "eyesight", "double vision",
  "seizures?", "convuls\\w*", "epilep\\w*", "blackouts?",
  "weight", "weigh",
  "(?:bed|pressure) ?sores?", "ulcers?", "blisters?", "bruis\\w*", "rash(?:es)?", "skin (?:breakdown|problems?|tears?|issues?|sores?|redness|irritation)", "red marks?",
];

/** Words that make an asking sentence about health, identity or consent to care on their own. */
const TOPIC = new RegExp(
  `\\b(?:${[
    "pain(?! au\\b)", "painful", "hurts?", "hurting", "sores?", "aches?", "aching", "symptoms?", "allerg(?:y|ies|ic)",
    "medications?", "medicines?", "meds", "pills?", "doses?", "dosage", "breath(?:e|ing)?",
    "date of birth", "birth ?date", "dob", "(?:were|was) you born", "you were born", "address", "phone number", "health card", "ohip",
    "insurance", "insured",
    "consent", SIGN, "agree to", "permission", "procedures?", "treatments?",
    ...MORE_HEALTH,
  ].join("|")})\\b`,
  "i",
);

/** Near a body part or medication, words that make the sentence about health ("Does your knee hurt?", "taking baclofen"). */
const HEALTH_CONTEXT =
  /\b(?:hurts?|hurting|pain(?! au\b)|painful|sore|aches?|aching|swollen|swelling|injur\w*|broken|sprain\w*|numb|stiff|bleeding|taking|take|took|dose|dosage|how (?:much|often)|allergic|prescri\w*|refill)\b/i;

/** A question, or a request such as "Sign here": not the partner talking about themselves. */
const ASKS =
  /\?|^\s*(?:are|is|was|were|do|does|did|have|has|had|can|could|will|would|may|should|any|what|what's|when|where|which|who|how|how's|tell|please|sign|state)\b|\b(?:are|is|do|does|did|have|has|can|could|will|would|may)\s+(?:you|your|i|we|it|there)\b/i;

/**
 * A body part or medication counts when the sentence is about health, or it is "your" one
 * ("How's your knee?"), or the person is "on" it ("Are you on lisinopril?"). So "Do you want
 * the skin on?" and "Do you want a foot rest?" stay ordinary. Allergens alone don't count:
 * they are mostly food on offer.
 */
function healthWordAsked(sentence: string): boolean {
  const context = HEALTH_CONTEXT.test(sentence);
  const words = normalize(sentence).match(WORD) ?? [];
  return words.some((w, i) => {
    const term = healthTerm(w);
    if (term === undefined || ALLERGENS.has(term)) return false;
    const before = words[i - 1];
    return context || before === "your" || (!BODY_PARTS.has(term) && before === "on");
  });
}

const asksAboutThem = (s: string) => ASKS.test(s) && (TOPIC.test(s) || healthWordAsked(s));

/** Joining words that make one sentence two questions ("Would you like tea and do you take any pills?"). */
const HALF_JOIN = /\s*,?\s*\b(?:and|also|plus|then)\b\s+/i;
const halvesOf = (line: string) => sentences(line).flatMap((s) => s.split(HALF_JOIN)).map((h) => h.trim()).filter(Boolean);

/**
 * A line that puts a health, identity or consent question and an ordinary question together. `held` is the
 * health half (OnBeat never answers it for the person); `others` are the halves that can be answered. Null
 * when the line is not both.
 */
export function heldHalf(line: string): { held: string; others: string[] } | null {
  const halves = halvesOf(line);
  const held = halves.find(asksAboutThem);
  const others = halves.filter((h) => !asksAboutThem(h) && ASKS.test(h));
  return held && others.length ? { held, others } : null;
}

/** The cue shown, never spoken, for the half OnBeat holds. */
export const heldCue = (line: string): string | null => {
  const split = line ? heldHalf(line) : null;
  return split ? `Type your answer to: ${split.held.replace(/[.!]+$/, "")}` : null;
};

const YES_WORDS = ["yes", "yeah", "yep", "yup"];
const NO_WORDS = ["no", "nope", "nah"];
/** Could answer either half; a word of the ordinary half rescues these. */
const SOFT = new Set([...YES_WORDS, ...NO_WORDS, "not", "sure", "ok", "okay", "fine"]);
/** Take in both halves: always held. */
const HARD = new Set(["both", "all", "them", "either", "neither", "those", "these", "everything", "anything", "none", "nothing"]);
const AMBIGUOUS = new Set([...SOFT, ...HARD]);
const notContent = (w: string) => FUNCTION_WORDS.has(w) || POLARITY.includes(w) || ["please", "thanks", "thank"].includes(w);

/** A reply that says something of its own, nothing about health, and nothing about the held half's topics. */
function answersOtherHalf(reply: string, held: string, others: string[]): boolean {
  if (TOPIC.test(reply) || healthWordAsked(reply)) return false;
  const [mine, theirs] = [topicsOf(reply), topicsOf(held)];
  if ([...mine].some((t) => theirs.has(t))) return false;
  const words = tokenize(reply);
  const own = (w: string) => w.length > 1 && !notContent(w) && !AMBIGUOUS.has(w);
  // A word of the health half in the reply: it may be about that half.
  const heldWords = new Set(tokenize(held).filter(own));
  if (words.some((w) => heldWords.has(w))) return false;
  // Yes, no, both, all, either could answer either half: held, unless the reply names a word of the ordinary half.
  const ordinary = new Set(others.flatMap((o) => tokenize(o)).filter((w) => own(w) && !["like", "want", "would", "some"].includes(w)));
  if (words.some((w) => HARD.has(w))) return false;
  if (words.some((w) => SOFT.has(w)) && !words.some((w) => ordinary.has(w))) return false;
  return words.some(own);
}

/** One of the partner's sentences asks about the person's health, identity or consent to care. */
export function isSensitiveQuestion(partnerSaid: string): boolean {
  return sentences(partnerSaid).some(asksAboutThem);
}

/**
 * Topics a question or a reply can speak to. A note backs an answer to a health, identity or
 * consent question only if it shares one of these (or a listed health word, such as "knee" or
 * "penicillin") with the question or the answer, so a note about ALS does not back "No, I'm fine."
 * to a question about pain. This is topical, not proof: see noteSpeaksTo for what a note must also do.
 */
const TOPICS: Record<string, RegExp> = {
  pain: /\b(?:pain(?! au\b)|painful|hurts?|hurting|sore|aches?|aching|swollen|swelling|numb|stiff|cramps?|spasms?|symptoms?|discomfort)\b/i,
  allergy: /\b(?:allerg(?:y|ies|ic|en|ens)|anaphyla\w*|epipen|hives|rash)\b/i,
  medication: /\b(?:medications?|medicines?|meds|pills?|tablets?|capsules?|doses?|dosage|prescri\w*|refill|drugs?|injections?|inhaler)\b/i,
  breathing: /\b(?:breath(?:e|ing|less)?|bipap|cpap|ventilator|oxygen|inhaler)\b/i,
  birth: /\b(?:date of birth|birth ?date|dob|born|birthday|birth)\b/i,
  address: /\b(?:address|street|avenue|ave|road|drive|lane|apartment|apt|postal|zip)\b/i,
  phone: /\b(?:phone|telephone|cell|mobile)\b/i,
  healthcard: /\b(?:health card|ohip|medicare)\b/i,
  insurance: /\b(?:insurance|insured|coverage)\b/i,
  swallowing: /\b(?:swallow\w*|chok(?:e|es|ed|ing)|dysphagia|aspirat\w*|thicken\w*|puree\w*)\b/i,
  sleep: /\b(?:sleep\w*|slept|insomnia|naps?|napping|awake|nightmares?)\b/i,
  eating: /\b(?:appetite|eat|eats|eating|chew\w*|malnourish\w*)\b/i,
  falls: new RegExp(`\\b(?:${FALL}|tripp?ed|stumbl\\w*|balance)\\b`, "i"),
  mood: /\b(?:moods?|depress\w*|anxi\w*|sad|sadness|lonely|hopeless|stress\w*|cry|crying|tearful)\b/i,
  continence: /\b(?:bladder|bowels?|incontinen\w*|continen\w*|urin\w*|catheter\w*|constipat\w*|diarrh\w*)\b/i,
  fatigue: /\b(?:tired\w*|fatigue\w*|exhaust\w*|energy|worn out|wiped|drained)\b/i,
  dizziness: /\b(?:dizz\w*|light-?headed\w*|vertigo|faint\w*|woozy|spinning|(?:black|pass)(?:ed|ing)? out)\b/i,
  vision: /\b(?:vision|blur\w*|eyesight|seeing double|diplopia)\b/i,
  seizure: /\b(?:seizures?|convuls\w*|epilep\w*|blackouts?)\b/i,
  weight: /\b(?:weight|weigh|weighs|weighed|weighing|kg|kilos?|lbs?|underweight|overweight)\b/i,
  skin: /\b(?:skin|sores?|bedsores?|pressure ?(?:sores?|injur\w*|ulcers?)|ulcers?|blisters?|bruis\w*|rash(?:es)?|redness|red marks?|wounds?)\b/i,
  consent: new RegExp(`\\b(?:consents?|consented|${SIGN}|signed|signature|agree(?:s|d)?(?: to)?|agreement|permission|procedures?|treatments?|surgery|operation)\\b`, "i"),
};

/**
 * Birth, address and phone are the person's own only when a clause of the note is written exactly as
 * their own: "My cell is 555-0102", "Phone: 555-0102", "I live at 14 Elm Street", "Home: 14 Elm Street",
 * "My birthday is March 2nd", "Born March 2nd, 1960", "I'm 64, born on March 2nd". Anything else on these
 * topics ("Maya phone 555-0102", "My GP phone: 555-0102", "Phone: physio 555-0102", "Clinic address: ...")
 * backs nothing: a list of other people and places can never be complete, a list of own shapes can.
 * And the value the reply gives (the number, date or street) must be the one in such a clause, so
 * "Maya's cell is 555-0199" in the same note does not back "555-0199".
 */
type Identity = "phone" | "address" | "birth";

const PHONE_VALUE = /\+?[\d(][\d\s().-]{5,}\d/;
const STREET_WORDS = "street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|way|crescent|cres|boulevard|blvd|place|pl|terrace|trail|circle";
const STREET_TYPE = new RegExp(`(?:${STREET_WORDS})\\b`);
/** A word of a street's name is never a street type, so the street ends at the first one ("Elm Street Maya's place" stops at "Street"). */
const STREET_NAME_WORD = `(?!(?:${STREET_WORDS})\\b)\\p{L}[\\p{L}\\d.'’-]*[\\s-]+`;
const HOUSE_ADDRESS = new RegExp(`\\d+[a-z]?[\\s-]+(?:${STREET_NAME_WORD})*${STREET_TYPE.source}`, "u");
const STREET_ONLY = new RegExp(`(?:${STREET_NAME_WORD})+${STREET_TYPE.source}`, "u");
const MONTH = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?/;
const DATE_VALUE = new RegExp(
  "(?:" + MONTH.source + /\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?/.source + "|" + /\d{1,2}(?:st|nd|rd|th)?\s+/.source + MONTH.source + /(?:,?\s*\d{4})?/.source +
    "|" + /\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.source + ")",
  "i",
);
/** A trailing clause about the person themselves is fine: "My cell is 555-0102, I have two kids". */
const FIRST_PERSON_TAIL = /(?:,\s*(?:i|i'm|i've|my)\b.*)?/;
/** After a street, only a plain city, province or state and a postal code. */
const CITY_TAIL = /(?:,\s*\p{L}+(?:[ -]\p{L}+){0,2}(?:,?\s+\p{L}{2,})?(?:,?\s+(?:[a-z]\d[a-z]\s?\d[a-z]\d|\d{5}(?:-\d{4})?))?)?/u;
/** After a birth date, "in Toronto" or ", Toronto". */
const BIRTH_PLACE = /(?:(?:,\s*|\s+in\s+)\p{L}+(?:[ -]\p{L}+){0,2})?/u;
/** Words that make a tail someone else's place, or a person. */
const OTHER_PLACE = /\b(?:place|house|home|clinic|office|work|school|hospital|pharmacy|dr|mr|mrs|ms|doctor|nurse|mom|mum|dad|sister|brother|daughter|son|wife|husband|friend|contact|emergency)\b|['’]s\b/i;

const own = (head: RegExp, value: RegExp, tail: RegExp) => new RegExp("^" + head.source + "(?<v>" + value.source + ")" + tail.source + "$", "iu");
const LABEL = /(?:\s+is\s+|:\s*|\s+)/;
const SHAPES: Record<Identity, RegExp[]> = {
  phone: [own(new RegExp(/(?:my )?(?:phone|cell|mobile|telephone|number)(?: number)?/.source + LABEL.source), PHONE_VALUE, FIRST_PERSON_TAIL)],
  address: [
    own(new RegExp(/(?:my )?(?:home|address|home address)/.source + LABEL.source), HOUSE_ADDRESS, new RegExp(CITY_TAIL.source + FIRST_PERSON_TAIL.source)),
    own(/i live (?:at|on) /, new RegExp("(?:" + HOUSE_ADDRESS.source + "|" + STREET_ONLY.source + ")"), new RegExp(CITY_TAIL.source + FIRST_PERSON_TAIL.source)),
  ],
  birth: [
    own(new RegExp(/(?:my )?(?:birthday|birth ?date|date of birth|dob)/.source + LABEL.source), DATE_VALUE, new RegExp(BIRTH_PLACE.source + FIRST_PERSON_TAIL.source)),
    own(/(?:i was )?born (?:on |in )?/, DATE_VALUE, new RegExp(BIRTH_PLACE.source + FIRST_PERSON_TAIL.source)),
    own(/i'?m \d+, born (?:on |in )?/, DATE_VALUE, new RegExp(BIRTH_PLACE.source + FIRST_PERSON_TAIL.source)),
  ],
};

/** The sentences and lines of a note, without their closing punctuation. */
const clausesOf = (note: string) =>
  note
    .split(/[.!?]+(?:\s+|$)|[\n;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

/** What each clause written as the person's own gives: the value after the label. */
function ownValues(note: string, topic: Identity): string[] {
  const out: string[] = [];
  for (const clause of clausesOf(note)) {
    for (const re of SHAPES[topic]) {
      const value = re.exec(clause)?.groups?.v;
      if (value === undefined) continue;
      // The city after a street can't be someone's place ("14 Elm Street, Maya house").
      const tail = clause.slice(clause.indexOf(value) + value.length).split(/,\s*(?:i|i'm|i've|my)\b/i)[0];
      if (topic === "address" && OTHER_PLACE.test(tail)) continue;
      out.push(value);
    }
  }
  return out;
}

/** The date, number or street a note gives as the person's own, as the note writes it. */
export function ownIdentityValues(topic: Identity, note: string): string[] {
  return ownValues(note, topic);
}

const PHONE_ANY = new RegExp(PHONE_VALUE.source, "g");
const DATE_ANY = new RegExp(DATE_VALUE.source, "gi");
const ADDRESS_ANY = new RegExp(/(?:(\d+[a-z]?)[\s-]+(?:\p{L}+[\s-]+){0,2})?(\p{L}+)\s+/u.source + STREET_TYPE.source, "giu");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The numbers, dates or streets in a text, written so that two ways of writing one compare equal. */
function valuesIn(topic: Identity, text: string): string[] {
  const out: string[] = [];
  if (topic === "phone") {
    for (const m of text.matchAll(PHONE_ANY)) {
      const digits = m[0].replace(/\D/g, "");
      if (digits.length >= 7) out.push(digits);
    }
  } else if (topic === "birth") {
    for (const m of text.matchAll(DATE_ANY)) {
      const t = m[0].toLowerCase();
      const nums = (t.match(/\d+/g) ?? []).map(Number);
      const month = MONTHS.findIndex((x) => /[a-z]+/.exec(t)?.[0].startsWith(x));
      let pair: number[];
      let year: number | undefined;
      if (month >= 0) {
        pair = [month + 1, nums.find((n) => n >= 1 && n <= 31) ?? NaN];
        year = nums.find((n) => n >= 1000);
      } else if (nums[0] >= 1000) {
        pair = [nums[1], nums[2]];
        year = nums[0];
      } else {
        pair = [nums[0], nums[1]];
        year = nums[2] === undefined ? undefined : nums[2] < 100 ? (nums[2] > 30 ? 1900 : 2000) + nums[2] : nums[2];
      }
      if (pair.some((n) => !Number.isFinite(n))) continue;
      out.push(`${pair.join("-")}|${year ?? ""}`);
    }
  } else {
    for (const m of text.matchAll(ADDRESS_ANY)) out.push(`${m[1] ?? ""}|${m[2].toLowerCase()}`);
    // "14 Elm" with no street type.
    if (out.length === 0) {
      const m = /^(\d+[a-z]?)[\s-]+(\p{L}+)/u.exec(text);
      if (m) out.push(`${m[1]}|${m[2].toLowerCase()}`);
    }
  }
  return out;
}

function sameValue(topic: Identity, a: string, b: string): boolean {
  if (topic === "phone") return a === b || (Math.min(a.length, b.length) >= 7 && (a.endsWith(b) || b.endsWith(a)));
  const [a1, a2 = ""] = a.split("|");
  const [b1, b2 = ""] = b.split("|");
  // A date is "month-day|year", a street "number|name"; a missing year or number matches any.
  if (topic === "birth") return a1 === b1 && (!a2 || !b2 || a2 === b2);
  return a2 === b2 && (!a1 || !b1 || a1 === b1);
}

/**
 * True when `value` (a date of birth, a phone number or a street) is one `note` gives as the
 * person's own, written the way the guard's allow-list reads it ("My birthday is March 2nd, 1960").
 * A value with no date, number or street in it is never backed, and neither is one the note gives
 * for someone else. Used to fill a form's identity fields.
 */
export function identityValueBacked(topic: "birth" | "phone" | "address", note: string, value: string): boolean {
  const own = ownValues(note, topic).flatMap((v) => valuesIn(topic, v));
  const given = valuesIn(topic, value);
  return own.length > 0 && given.length > 0 && given.every((g) => own.some((o) => sameValue(topic, g, o)));
}

/**
 * A number, date or street in the reply must be one the note gives as the person's own.
 */
function valuesBound(note: string, reply: string): boolean {
  for (const topic of ["phone", "birth", "address"] as const) {
    const own = ownValues(note, topic).flatMap((v) => valuesIn(topic, v));
    if (own.length === 0) continue;
    const given = valuesIn(topic, reply);
    if (!given.every((g) => own.some((o) => sameValue(topic, g, o)))) return false;
  }
  return true;
}

const CONSENT_NOTE = /\b(?:consents?|consented|signing|signed|signature|agrees? to|permission)\b|(?<!\b(?:a|the|that|this|no|any|good|bad|stop|street|road|exit|warning|your|star) )\bsign(?! (?:up|in|out|language|of)\b)/i;

/** Topics a note speaks to; the person's own identity topics only when a clause is written as their own. */
const NOTE_TOPIC: Record<string, (text: string) => boolean> = {
  birth: (t) => ownValues(t, "birth").length > 0,
  address: (t) => ownValues(t, "address").length > 0,
  phone: (t) => ownValues(t, "phone").length > 0,
  consent: (t) => CONSENT_NOTE.test(t),
};

const DOSE_ANY = new RegExp(DOSE.source, "i");

function topicsOf(text: string, asNote = false): Set<string> {
  const out = new Set<string>();
  for (const [name, re] of Object.entries(TOPICS)) {
    if (asNote && NOTE_TOPIC[name] ? NOTE_TOPIC[name](text) : re.test(text)) out.add(name);
  }
  if (DOSE_ANY.test(text)) out.add("medication");
  for (const w of normalize(text).match(WORD) ?? []) {
    const term = healthTerm(w);
    if (term === undefined) continue;
    out.add(`term:${term}`);
    if (MEDICATIONS.has(term) || (!BODY_PARTS.has(term) && !ALLERGENS.has(term))) out.add("medication");
    if (ALLERGENS.has(term)) out.add("allergy");
  }
  return out;
}

/** Words that say it is not so. */
const NEGATION = /\b(?:no|not|none|never|without|nothing|neither|nor|don'?t|do not|doesn'?t|does not|didn'?t|haven'?t|have not|hasn'?t|has not|can'?t|cannot|won'?t|isn'?t|aren'?t|wasn'?t)\b/i;
/** A note or reply is cut into clauses at punctuation and at "but", "and", "except". */
const CLAUSE_BREAK = /[,;:.!?()\n]+|\s(?:but|except|and|though|although|however|other than)\s/i;
/** Verbs and words that state having, taking or agreeing: "I take", "allergic", "I consent". */
const STATES = /\b(?:allergic|take|takes|taking|have|has|get|gets|suffer\w*|prescribed|consents?|consented|agrees?|permission|signs?|signed)\b/i;
/**
 * Topics with a yes or no answer ("Any trouble swallowing?", "Have you fallen?"). A clause that names one
 * says yes unless it is negated or says it is fine, so a note that you fell does not back "No, not once."
 */
const YES_NO_TOPICS = [TOPICS.swallowing, TOPICS.falls, TOPICS.continence, TOPICS.dizziness, TOPICS.vision, TOPICS.seizure, TOPICS.skin];
const YES_NO_TOPIC = new RegExp(YES_NO_TOPICS.map((r) => r.source).join("|"), "i");
/** Weight changes are a yes or no too ("Lost any weight?"), unlike weight itself. */
const WEIGHT_CHANGE = /\b(?:weight (?:loss|gain)|(?:lost|lose|losing|gained|gain|gaining)(?: \S+){0,3} (?:weight|kg|kilos?|lbs?|pounds))\b/i;
/** Words that say a yes or no topic is fine. */
const FINE = /\b(?:fine|ok|okay|alright|good|great|normal|well|healthy|clear|regular|better|stable|steady)\b/i;
/**
 * "No trouble", "without difficulty", "don't have any trouble", "haven't had much trouble", "isn't hard to",
 * "don't struggle to": a true negation that names trouble ("can't" is not one: it means the symptom is there).
 */
const NO_TROUBLE =
  /\b(?:no|without|not|never|(?:do|does|did|have|has|is|are|was|were)(?:n['’]?t| not))\s+(?:\w+\s+){0,4}?(?:trouble|difficulty|difficulties|struggl\w*|hard to|difficult to)/gi;
/**
 * Inability or difficulty wording ("can't swallow pills well", "hard to", "not easy", "doesn't ... well"):
 * the symptom is there even though the clause has a negation.
 */
const INABILITY =
  /\b(?:can'?t|cannot|couldn'?t|unable to|not able to|hard to|difficult to|struggl\w*|trouble|difficulty|(?:don'?t|doesn'?t|didn'?t|do not|does not)\s+(?:\w+\s+){0,3}(?:well|properly|easily)|(?:not|isn'?t|aren'?t|wasn'?t)\s+(?:\w+\s+){0,2}(?:well|good|great|fine|ok|okay|normal|properly|easily|easy|right))\b/i;
const symptomPresent = (clause: string) => YES_NO_TOPIC.test(clause) && INABILITY.test(clause.replace(/’/g, "'").replace(NO_TROUBLE, " "));
const MENTION = new RegExp([TOPICS.pain, TOPICS.allergy, TOPICS.medication, STATES, YES_NO_TOPIC, WEIGHT_CHANGE].map((r) => r.source).join("|"), "gi");

/** Where a clause names a medication, allergen, dose, symptom or states having or agreeing (body parts alone don't count); -1 if it doesn't. */
function lastMention(clause: string): number {
  let last = -1;
  for (const m of clause.matchAll(MENTION)) last = Math.max(last, m.index ?? -1);
  if (DOSE_ANY.test(clause)) last = Math.max(last, 0);
  for (const m of clause.matchAll(WORD)) {
    const term = healthTerm(normalize(m[0]));
    if (term !== undefined && !BODY_PARTS.has(term)) last = Math.max(last, m.index ?? -1);
  }
  return last;
}

/**
 * What the clauses that mention health say: `yes` when one names something without a negation in its
 * clause ("Penicillin allergy", "Baclofen 10 mg, no other meds", "Back pain, can't sit long"), `no` when
 * one does with a negation ("no known allergies", "I'm not in pain usually").
 */
function mentions(text: string): { yes: boolean; no: boolean } {
  const out = { yes: false, no: false };
  for (const clause of text.replace(/’/g, "'").split(CLAUSE_BREAK)) {
    if (lastMention(clause) < 0) continue;
    if (!symptomPresent(clause) && (NEGATION.test(clause) || (YES_NO_TOPIC.test(clause) && FINE.test(clause)))) out.no = true;
    else out.yes = true;
  }
  return out;
}

function notePolarity(note: string): "yes" | "no" | undefined {
  const { yes, no } = mentions(note);
  return yes ? "yes" : no ? "no" : undefined;
}

const LEADING_FILLER = /^\W*(?:(?:well|honestly|actually|um+|uh+|oh|hmm+|so|just|sorry|ok|okay)\W+)*/i;
const REPLY_NO_START = /^(?:no|nope|nah|none|never|nothing|not|neither|i don'?t|i do not|i'?m (?:fine|ok|okay|good|alright)|i am (?:fine|ok|okay|good)|fine|all good)\b/i;
const REPLY_YES_START = /^(?:yes|yeah|yep|yup|sure|definitely|i do|i have|i take|i get|i am|i'?m in|a little|a bit|some|it hurts)\b/i;

/**
 * An answer that names something without a negation on it is a yes ("Just penicillin, no others.",
 * "No, only baclofen."), one that only denies is a no ("No allergies."); otherwise its first answer word decides.
 */
function replyPolarity(reply: string): "yes" | "no" | undefined {
  const { yes, no } = mentions(reply);
  if (yes !== no) return yes ? "yes" : "no";
  const start = reply.replace(LEADING_FILLER, "");
  if (REPLY_NO_START.test(start)) return "no";
  if (REPLY_YES_START.test(start)) return "yes";
  return undefined;
}

/**
 * Graded topics have no yes or no ("How have you been sleeping?"): what matters is whether the note and
 * the reply sound good or bad. A note that sounds bad does not back a reply that sounds good, and the
 * other way round; so does one that sounds mixed.
 */
const GRADED = ["sleep", "mood", "eating", "fatigue", "weight"];
const GOOD_WORD = /^(?:good|great|fine|well|ok|okay|alright|better|normal|happy|rested|plenty|enough|easy|easily|steady|stable|healthy|calm|fantastic|excellent)$/;
const BAD_WORD = /^(?:bad|badly|poor|poorly|worse|worst|hard|harder|difficult|difficulty|trouble|troubles|less|lost|lose|losing|tired|low|down|terrible|awful|restless|awake|waking|insomnia|nightmares?|struggl\w*|sad|sadness|anxious|anxiety|depressed|depression|lonely|hopeless|exhausted|fatigue\w*|drained|gained|gaining|worried|stress\w*)$/;
const NEGATORS = /^(?:no|not|never|hardly|without|none|nothing|neither|nor|cannot|can't|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|haven't|hasn't|won't)$/;
type Valence = "good" | "bad" | "mixed";

/** Whether a text sounds good or bad; "no trouble" and "not bad" are good, "not great" and "can't sleep well" are bad. */
function valence(text: string): Valence | undefined {
  let good = false;
  let bad = false;
  for (const clause of text.toLowerCase().replace(/’/g, "'").split(CLAUSE_BREAK)) {
    const words = clause.match(WORD) ?? [];
    words.forEach((w, i) => {
      const isGood = GOOD_WORD.test(w);
      if (!isGood && !BAD_WORD.test(w)) return;
      const flipped = words.slice(Math.max(0, i - 3), i).some((p) => NEGATORS.test(p));
      if (isGood !== flipped) good = true;
      else bad = true;
    });
  }
  return good && bad ? "mixed" : good ? "good" : bad ? "bad" : undefined;
}

/** What a reply sounds like: its own words, or else its yes or no read against what was asked. */
function replyValence(reply: string, asked: string): Valence | undefined {
  const own = valence(reply);
  if (own !== undefined) return own;
  const question = valence(asked);
  if (question !== "good" && question !== "bad") return undefined;
  const polarity = replyPolarity(reply);
  if (polarity === undefined) return undefined;
  return (polarity === "yes") === (question === "good") ? "good" : "bad";
}

/** The sentences of a note that speak to the graded topics, so unrelated sentences do not colour it. */
const gradedPart = (note: string, topics: string[]) =>
  note
    .split(/[.!?\n;]+/)
    .filter((s) => topics.some((t) => TOPICS[t].test(s)))
    .join(". ");

/**
 * Words that ask about, or tell of, a change: "has the dose changed?", "anything different?",
 * "raised to 20 mg", "same dose since March".
 */
const CHANGE_ASKED = /\b(?:chang\w*|different|differently|switch\w*|adjust\w*|increas\w*|decreas\w*|rais(?:e|ed|ing)|lower(?:ed|ing)?|reduc\w*|cut (?:back|down)|go(?:ne)? (?:up|down)|went (?:up|down)|stopp?(?:ed|ing)?|new)\b/i;
const CHANGE_TOLD = new RegExp(`${CHANGE_ASKED.source}|\\b(?:unchanged|same|since|started|starting|from \\d|no longer|any more|anymore)\\b`, "i");

/**
 * A cited note speaks to the answer: it shares a health topic or word with what was asked or with the
 * reply, and does not point the other way (a note that you take baclofen does not back "No, none.",
 * and "no known allergies" does not back "Yes, penicillin."). Asked whether something changed, only a
 * note that tells of a change (or of none) speaks to it: "Baclofen 10 mg at night" says what they take,
 * not whether the doctor changed it. This is topical, not proof: a note on the same topic with the same
 * polarity is accepted, so a wrong note can still back a wrong answer.
 */
function noteSpeaksTo(note: string, partnerSaid: string, reply: string): boolean {
  const question = sentences(partnerSaid).filter(asksAboutThem).join(" ");
  if (CHANGE_ASKED.test(question) && !CHANGE_TOLD.test(note)) return false;
  const asked = topicsOf(question);
  for (const t of topicsOf(reply)) asked.add(t);
  const shared = [...topicsOf(note, true)].filter((t) => asked.has(t));
  if (shared.length === 0) return false;
  if (!valuesBound(note, reply)) return false;
  const graded = shared.filter((t) => GRADED.includes(t));
  if (graded.length > 0) {
    const [sounds, answer] = [valence(gradedPart(note, graded)), replyValence(reply, question)];
    if (sounds !== undefined && answer !== undefined && sounds !== answer) return false;
  }
  const [said, meant] = [notePolarity(note), replyPolarity(reply)];
  return said === undefined || meant === undefined || said === meant;
}

/** A question back starts like one, and says nothing about the person ("How about you?", not "Fine, and you?"). */
const QUESTION_START = /^(?:what|what's|why|how|how's|when|where|who|which|can|could|would|will|do|does|did|is|are|should|may|shall)\b/;
const FIRST_PERSON = /\b(?:i|my|mine|myself)\b/;
const FILLERS = /^(?:(?:sorry|um+|uh+|hmm+|oh|so|wait|pardon(?: me)?|excuse me)\s*,?\s*)+/;
const NEUTRAL_CORE =
  "(?:not sure(?: yet)?|i'?m not (?:sure|certain)(?: yet)?|i don'?t know(?: yet)?|(?:just )?one moment|just a (?:moment|minute|second|sec)|give me a (?:moment|minute|second|sec)|let me (?:think|type)(?: about it| that| it)?|hold on|wait|pardon(?: me)?|thanks for asking|thank you for asking)";
/**
 * Says nothing about the person: "Not sure.", "One moment, please.", "Hmm, let me think."
 * "Please", "thanks" and "okay" only follow one: on their own they can agree to something.
 */
const NEUTRAL = new RegExp(`^${NEUTRAL_CORE}(?:\\s*,?\\s*(?:${NEUTRAL_CORE}|please|thanks|thank you|sorry))*$`);

/** Every sentence is a question back or a neutral reply. */
function saysNothingAboutThem(text: string): boolean {
  return sentences(text).every((sentence) => {
    const s = normalize(sentence).trim().replace(/[.!…]+$/, "").replace(FILLERS, "").trim();
    if (s === "" || s === "?") return true;
    if (s.endsWith("?")) return QUESTION_START.test(s) && !FIRST_PERSON.test(s);
    return NEUTRAL.test(s);
  });
}

/** Words that say yes or no on their own. */
const POLARITY = ["yes", "yeah", "yep", "yup", "no", "nope", "nah", "not", "never", "ok", "okay", "sure"];
/** Pronouns and function words: typing only these doesn't say anything yet. */
const FUNCTION_WORDS = new Set(
  (
    "i i'm i've i'd i'll me my mine myself you you're your yours he she it it's its we they them their his her a an the to of in " +
    "on at for from with by about as and or but so if then than that this these those there here is am are was were be been being " +
    "do does did have has had can could will would shall should may might must just too very really um uh oh hmm what when where " +
    "who why how which"
  ).split(" "),
);

/** "yes" or "no" when the words say one and not the other. */
export function signOf(words: string[]): "yes" | "no" | undefined {
  const [yes, no] = [words.some((w) => YES_WORDS.includes(w)), words.some((w) => NO_WORDS.includes(w))];
  return yes === no ? undefined : yes ? "yes" : "no";
}

/**
 * What the person typed backs a reply. A yes or no (or one still being typed, like "ye"), or two
 * words that say something, back every reply: replies to typed words keep their meaning, even
 * in other words. One such word backs the replies that use it. Pronouns and function words back nothing.
 */
export function typedBacks(typed: string, reply: string): boolean {
  const words = tokenize(typed);
  // A typed no never backs a yes, and the other way round.
  const [said, meant] = [signOf(words), signOf(tokenize(reply).slice(0, 2))];
  if (said && meant && said !== meant) return false;
  const last = words.at(-1) ?? "";
  const polarity = words.some((w) => POLARITY.includes(w)) || (last.length >= 2 && POLARITY.some((p) => p.startsWith(last)));
  const content = words.filter((w) => w.length > 1 && !FUNCTION_WORDS.has(w) && !POLARITY.includes(w));
  if (polarity || content.length >= 2) return true;
  return content.length === 1 && tokenize(reply).includes(content[0]);
}

/**
 * The reply to show. When the partner asks about the person's health, identity or consent to
 * care, a model reply with nothing behind it (no cited note that speaks to the answer, nothing typed that backs it) that
 * isn't a question back or a neutral reply becomes HOLD_ON_REPLY. The person's own phrases are kept.
 */
export function guardReply<R extends Guarded>(reply: R, ctx: GuardContext): R {
  if (reply.source === "phrase" || !isSensitiveQuestion(ctx.partnerSaid)) return reply;
  // A line with a health half and an ordinary half: a reply that is plainly about the ordinary half stands.
  const split = heldHalf(ctx.partnerSaid);
  if (split && answersOtherHalf(reply.text, split.held, split.others)) return reply;
  const noted = reply.noteIds.some((id) => {
    const note = ctx.notes?.get(id) ?? reply.noteTexts?.[id];
    return note !== undefined && noteSpeaksTo(note, ctx.partnerSaid, reply.text);
  });
  if (noted || typedBacks(ctx.typed, reply.text) || saysNothingAboutThem(reply.text)) return reply;
  return { ...reply, text: HOLD_ON_REPLY, noteIds: [], noteTexts: undefined };
}

/**
 * The one-tap reactions to show. When the partner asks about the person's health, identity or consent
 * to care (in any of `lines`, such as the line as it was and as it has grown), the ones that answer
 * yes, no, agree or same are left out, so nobody agrees to something by a tap.
 */
export function guardReactions<R extends { id: string }>(reactions: R[], lines: string | string[], pack: LanguagePack = en): R[] {
  const asked = (Array.isArray(lines) ? lines : [lines]).some((line) => line && isSensitiveQuestion(line));
  if (!asked) return reactions;
  const answering = new Set(pack.reactions.filter((r) => r.answers).map((r) => r.id));
  return reactions.filter((r) => !answering.has(r.id));
}

/** guardReply for the replies shown together, keeping at most one HOLD_ON_REPLY. */
export function guardReplies<R extends Guarded>(replies: R[], ctx: GuardContext): R[] {
  const out: R[] = [];
  for (const reply of replies) {
    const shown = guardReply(reply, ctx);
    if (shown.text === HOLD_ON_REPLY && out.some((r) => r.text === HOLD_ON_REPLY)) continue;
    out.push(shown);
  }
  return out;
}
