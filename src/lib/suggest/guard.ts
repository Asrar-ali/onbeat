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

/** Words that make an asking sentence about health, identity or consent to care on their own. */
const TOPIC = new RegExp(
  `\\b(?:${[
    "pain(?! au\\b)", "painful", "hurts?", "hurting", "sore", "aches?", "aching", "symptoms?", "allerg(?:y|ies|ic)",
    "medications?", "medicines?", "meds", "pills?", "doses?", "dosage", "breath(?:e|ing)?",
    "date of birth", "birth ?date", "dob", "(?:were|was) you born", "you were born", "address", "phone number", "health card", "ohip",
    "insurance", "insured",
    "consent", SIGN, "agree to", "permission", "procedures?", "treatments?",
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
  consent: new RegExp(`\\b(?:consents?|consented|${SIGN}|signed|signature|agree(?:s|d)?(?: to)?|agreement|permission|procedures?|treatments?|surgery|operation)\\b`, "i"),
};

/**
 * Birth, address and phone are the person's own only when the note says so: it is first-person (my, I,
 * I'm) or starts with a bare label ("Phone:", "Home:", "DOB:", "Born"), and it names no one else. A
 * relation or other party (kid, baby, contact, clinic, work...), a possessive, or a name (a capital
 * letter that is not a sentence start, month, weekday or address) means it is someone else's:
 * "Maya phone 555-0102" and "Clinic address: 14 Elm Street" do not back the person's answer.
 */
const FIRST_PERSON_NOTE = /\b(?:my|i|i'm|i am|mine)\b/i;
const BARE_LABEL = /^\s*(?:phone|cell|mobile|telephone|home|address|home address|dob|date of birth|birth ?date|born|birthday)\b/i;
const OTHER_PARTY = /\b(?:mom|mum|mother|dad|father|daughter|son|wife|husband|partner|sister|brother|friend|caregiver|nurse|doctor|dr|grand\w+|aunt|uncle|cousin|neighbou?r|kids?|child|children|baby|niece|nephew|girlfriend|boyfriend|contact|emergency|clinic|pharmacy|hospital|office|work|school|his|her|their)\b/i;
const POSSESSIVE = /\b(?!(?:it|that|here|there|what|let|who|where|how|when)['’]s\b)\p{L}+['’]s\b/iu;
const CAP_OK = new Set(
  "i i'm i'll i've i'd january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday".split(" "),
);
const STREET_TYPE = "street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|way|crescent|cres|boulevard|blvd|place|pl|terrace|trail|circle";
/** "14 Elm Street", "Cedar Street" and "12 Main": the capitals in an address are not a name. */
const ADDRESS_RUN = new RegExp(`(?:\\d+[a-z]?\\s+(?:\\p{Lu}\\p{L}*\\.?\\s*)+|(?:\\p{Lu}\\p{L}*\\s+)+(?:${STREET_TYPE})\\b\\.?)(?:,\\s*\\p{Lu}\\p{L}*(?:\\s+\\p{Lu}\\p{L}*)*)*`, "giu");

function namesAName(text: string): boolean {
  const rest = text.replace(ADDRESS_RUN, " ");
  for (const m of rest.matchAll(/\p{Lu}[\p{L}'’]*/gu)) {
    const word = m[0];
    const at = m.index ?? 0;
    if (word.length > 1 && word === word.toUpperCase()) continue;
    if (CAP_OK.has(word.toLowerCase()) || /(?:^|[.!?]\s+)$/.test(rest.slice(0, at))) continue;
    return true;
  }
  return false;
}

/** A birth, address or phone note that is the person's own. */
function ownIdentityNote(text: string): boolean {
  if (!FIRST_PERSON_NOTE.test(text) && !BARE_LABEL.test(text)) return false;
  return !OTHER_PARTY.test(text) && !POSSESSIVE.test(text) && !namesAName(text);
}
const CONSENT_NOTE = /\b(?:consents?|consented|signing|signed|signature|agrees? to|permission)\b|(?<!\b(?:a|the|that|this|no|any|good|bad|stop|street|road|exit|warning|your|star) )\bsign(?! (?:up|in|out|language|of)\b)/i;

/** Topics a note speaks to; the person's own identity topics only when the note is theirs. */
const NOTE_TOPIC: Record<string, (text: string) => boolean> = {
  birth: (t) => TOPICS.birth.test(t) && ownIdentityNote(t),
  address: (t) => TOPICS.address.test(t) && ownIdentityNote(t),
  phone: (t) => (TOPICS.phone.test(t) || /\bmy number\b/i.test(t)) && ownIdentityNote(t),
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
const MENTION = new RegExp([TOPICS.pain, TOPICS.allergy, TOPICS.medication, STATES].map((r) => r.source).join("|"), "gi");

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
  for (const clause of text.split(CLAUSE_BREAK)) {
    if (lastMention(clause) < 0) continue;
    if (NEGATION.test(clause)) out.no = true;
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
 * A cited note speaks to the answer: it shares a health topic or word with what was asked or with the
 * reply, and does not point the other way (a note that you take baclofen does not back "No, none.",
 * and "no known allergies" does not back "Yes, penicillin."). This is topical, not proof: a note on the
 * same topic with the same polarity is accepted, so a wrong note can still back a wrong answer.
 */
function noteSpeaksTo(note: string, partnerSaid: string, reply: string): boolean {
  const asked = topicsOf(sentences(partnerSaid).filter(asksAboutThem).join(" "));
  for (const t of topicsOf(reply)) asked.add(t);
  if (![...topicsOf(note, true)].some((t) => asked.has(t))) return false;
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

/**
 * What the person typed backs a reply. A yes or no (or one still being typed, like "ye"), or two
 * words that say something, back every reply: replies to typed words keep their meaning, even
 * in other words. One such word backs the replies that use it. Pronouns and function words back nothing.
 */
function typedBacks(typed: string, reply: string): boolean {
  const words = tokenize(typed);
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
