import { normalize } from "@/lib/text";

/**
 * Health words a reply must not invent (C7): medication names, allergens and body parts.
 * A reply that uses one needs a source that mentions it, like a name or a number does.
 * Words with everyday meanings ("back", "hand", "heart", "nuts", "milk") are left out on
 * purpose, so ordinary talk ("I'll be back", "my heart goes out to you") isn't blocked.
 * All entries are lowercase and singular.
 */

export const MEDICATIONS: ReadonlySet<string> = new Set([
  // Pain, fever and inflammation
  "acetaminophen", "paracetamol", "tylenol", "ibuprofen", "advil", "motrin", "naproxen", "aleve", "aspirin", "excedrin",
  "celebrex", "celecoxib", "diclofenac", "voltaren", "tramadol", "morphine", "codeine", "fentanyl", "methadone",
  "hydromorphone", "dilaudid", "percocet", "vicodin", "norco", "oxycontin", "suboxone", "buprenorphine", "naloxone", "narcan",
  // Nerves, muscles and ALS care
  "gabapentin", "neurontin", "pregabalin", "lyrica", "baclofen", "lioresal", "tizanidine", "zanaflex", "cyclobenzaprine",
  "flexeril", "dantrolene", "riluzole", "rilutek", "edaravone", "radicava", "relyvrio", "tofersen", "qalsody", "nuedexta",
  "glycopyrrolate", "robinul", "botox", "sumatriptan", "imitrex", "topiramate", "topamax",
  // Mood, sleep and seizures
  "sertraline", "zoloft", "prozac", "paxil", "citalopram", "celexa", "escitalopram", "lexapro", "venlafaxine", "effexor",
  "cymbalta", "bupropion", "wellbutrin", "mirtazapine", "remeron", "trazodone", "amitriptyline", "nortriptyline",
  "quetiapine", "seroquel", "olanzapine", "zyprexa", "risperidone", "risperdal", "abilify", "haloperidol", "haldol",
  "lithium", "lamotrigine", "lamictal", "levetiracetam", "keppra", "valproate", "depakote", "carbamazepine", "tegretol",
  "phenytoin", "dilantin", "xanax", "valium", "ativan", "klonopin", "restoril", "zolpidem", "ambien", "lunesta",
  "melatonin", "hydroxyzine", "buspirone", "donepezil", "aricept", "memantine", "namenda", "levodopa", "carbidopa",
  "sinemet", "ropinirole", "pramipexole", "adderall", "ritalin", "methylphenidate", "vyvanse", "concerta",
  // Heart, blood and blood pressure
  "warfarin", "coumadin", "heparin", "enoxaparin", "lovenox", "apixaban", "eliquis", "rivaroxaban", "xarelto",
  "dabigatran", "pradaxa", "clopidogrel", "plavix", "ticagrelor", "brilinta", "digoxin", "lanoxin", "amiodarone",
  "nitroglycerin", "diltiazem", "cardizem", "verapamil", "hydralazine", "clonidine", "furosemide", "lasix",
  "hydrochlorothiazide", "spironolactone", "amlodipine", "norvasc", "lipitor", "crestor", "zocor", "pravachol",
  "zestril", "cozaar", "diovan", "lopressor", "toprol", "tenormin", "carvedilol", "coreg",
  // Diabetes and hormones
  "metformin", "glucophage", "januvia", "sitagliptin", "ozempic", "wegovy", "semaglutide", "mounjaro", "tirzepatide",
  "trulicity", "victoza", "liraglutide", "jardiance", "farxiga", "glipizide", "glyburide", "insulin", "lantus",
  "humalog", "novolog", "synthroid", "levothyroxine", "prednisone", "prednisolone", "dexamethasone", "hydrocortisone",
  "estradiol", "progesterone", "testosterone", "tamoxifen",
  // Breathing and allergy
  "albuterol", "salbutamol", "ventolin", "advair", "symbicort", "flovent", "spiriva", "singulair", "montelukast",
  "zyrtec", "cetirizine", "claritin", "loratadine", "benadryl", "diphenhydramine", "allegra", "flonase", "epipen",
  "epinephrine", "adrenaline", "benzonatate", "guaifenesin", "mucinex", "robitussin", "sudafed", "pseudoephedrine",
  "nyquil", "dayquil",
  // Stomach and bladder
  "prilosec", "nexium", "protonix", "famotidine", "pepcid", "ranitidine", "zantac", "tums", "imodium", "loperamide",
  "ondansetron", "zofran", "metoclopramide", "reglan", "senna", "docusate", "colace", "miralax", "dulcolax",
  "bisacodyl", "lactulose", "tamsulosin", "flomax", "finasteride", "oxybutynin", "sildenafil", "viagra", "tadalafil",
  "cialis", "allopurinol", "colchicine", "methotrexate", "humira", "enbrel", "hydroxychloroquine", "plaquenil",
  // Infections
  "penicillin", "amoxicillin", "augmentin", "zithromax", "doxycycline", "cephalexin", "keflex", "ciprofloxacin",
  "cipro", "levofloxacin", "bactrim", "flagyl", "nitrofurantoin", "macrobid", "valacyclovir", "valtrex", "acyclovir",
  "oseltamivir", "tamiflu", "paxlovid",
]);

/**
 * Endings of generic drug names: ACE inhibitors, beta blockers, statins, antifungals and
 * proton pump inhibitors, penicillins, macrolides, ARBs, SSRIs, opioids and benzodiazepines.
 * Only words of at least MIN_SUFFIX_WORD letters count, so "April", "spam" and "slam" don't.
 */
const MEDICATION_SUFFIXES = ["pril", "olol", "statin", "azole", "prazole", "cillin", "mycin", "sartan", "oxetine", "codone", "pam", "lam"];
const MIN_SUFFIX_WORD = 7;

export const ALLERGENS: ReadonlySet<string> = new Set([
  "peanut", "almond", "cashew", "walnut", "pecan", "pistachio", "hazelnut", "macadamia", "sesame", "soy", "soya",
  "gluten", "wheat", "lactose", "dairy", "casein", "shellfish", "shrimp", "prawn", "crab", "lobster", "mussel",
  "scallop", "latex", "pollen", "ragweed", "dander", "mold", "mould", "sulfa", "sulfite", "wasp", "hornet", "celery",
  "lupin",
]);

export const BODY_PARTS: ReadonlySet<string> = new Set([
  "elbow", "wrist", "shoulder", "neck", "throat", "chest", "stomach", "belly", "tummy", "abdomen", "hip", "pelvis",
  "knee", "kneecap", "ankle", "shin", "calf", "thigh", "hamstring", "heel", "foot", "jaw", "tooth", "tongue",
  "eardrum", "eyelid", "eyeball", "nose", "nostril", "sinus", "forehead", "scalp", "skull", "spine", "rib",
  "collarbone", "bladder", "bowel", "colon", "kidney", "liver", "lung", "brain", "spleen", "pancreas", "gallbladder",
  "prostate", "uterus", "ovary", "groin", "armpit", "skin", "muscle", "tendon", "ligament", "vein", "artery", "bone",
  "tonsil",
]);

const IRREGULAR = new Map([
  ["feet", "foot"],
  ["teeth", "tooth"],
  ["calves", "calf"],
]);

const known = (w: string) => MEDICATIONS.has(w) || ALLERGENS.has(w) || BODY_PARTS.has(w);

/**
 * The listed form of a health word, so "knees" and "knee" or "peanuts" and "peanut" back
 * each other; undefined for any other word. Takes a normalized (lowercase) word.
 */
export function healthTerm(word: string): string | undefined {
  const w = word.replace(/'s$/, "");
  if (known(w)) return w;
  const singular = IRREGULAR.get(w) ?? [w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, "")].find((s) => s !== w && known(s));
  if (singular) return singular;
  if (w.length >= MIN_SUFFIX_WORD && MEDICATION_SUFFIXES.some((s) => w.endsWith(s))) return w;
  return undefined;
}

/** The word names a medicine (not a body part or an allergen). */
export function isMedicineWord(word: string): boolean {
  const t = healthTerm(word);
  return t !== undefined && (MEDICATIONS.has(t) || (!BODY_PARTS.has(t) && !ALLERGENS.has(t)));
}

/** A dose with its unit, such as "10 mg", "2.5mg" or "3 tablets". */
export const DOSE = /(?<![\d.])(\d+(?:\.\d+)?)\s?(mg|mcg|µg|μg|ml|mL|g|units?|tablets?|pills?|puffs?|drops?)\b/g;
const ONE_DOSE = new RegExp(`^${DOSE.source}$`);

/** "2.5 mg" and "2.5mg" are the same dose, as are "3 tablets" and "3 tablet". */
function doseKey(amount: string, unit: string): string {
  const u = unit.toLowerCase().replace(/^[µμ]g$/, "mcg").replace(/s$/, "");
  return `${amount} ${u}`;
}

/** Doses in a reply, written the same way each time: the amount, one space, the unit. */
export function doseClaims(text: string): string[] {
  return [...text.matchAll(DOSE)].map((m) => `${m[1]} ${m[2]}`);
}

/** True when `claim` is a dose (from doseClaims) that the source also gives. */
export function isDose(claim: string): boolean {
  return ONE_DOSE.test(claim);
}

/** A claim (from extractClaims) about health: a dose, or a medication, allergen or body part. */
export function isHealthClaim(claim: string): boolean {
  return isDose(claim) || healthTerm(normalize(claim)) !== undefined;
}

export function doseSupported(claim: string, sourceText: string): boolean {
  const m = claim.match(ONE_DOSE);
  if (!m) return false;
  const key = doseKey(m[1], m[2]);
  return [...sourceText.matchAll(DOSE)].some((s) => doseKey(s[1], s[2]) === key);
}
