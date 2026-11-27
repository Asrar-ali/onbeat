"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AbilityProfile } from "@/harness/ability/types";
import type { DocumentResult } from "@/lib/profiles/document-client";
import { DEFAULT_PACK_IDS, PHRASE_MAX, STARTER_PACKS, chosenPhrases, phraseRecords } from "@/data/starter-phrases";
import { HEALTH_MAX, NOTE_MAX, TONES, healthDrafts, setupNotes, toneDrafts, type AllergyAnswer, type DraftNote, type Tone } from "@/lib/profiles/notes";
import { cleanName, NAME_MAX } from "@/lib/profiles/registry";
import { DEFAULT_VOICE, type VoiceChoice } from "@/lib/voice/choices";
import type { VoiceEngine, VoiceMode } from "@/lib/voice/engine";
import type { Note, Phrase } from "@/lib/types";
import { ABILITY_FIELDS, DEFAULT_ABILITY } from "@/harness/ability/profile";
import { ABILITY_PARTS, AbilitySetup, StepActions } from "./ability-setup";
import { ChoiceChip } from "./choice-chip";
import { DocumentImport, draftLabel } from "./document-import";
import { NoteForm } from "./note-form";
import { SiteLinks } from "./site-footer";
import { VoicePicker } from "./voice-picker";
import { fieldLabel, hint, linkButton, primaryButton, screenCard, secondaryButton, textArea, textField } from "./ui";

interface Props {
  /** `ability` is undefined when the abilities step was skipped: the defaults apply and nothing is saved. */
  onDone: (name: string, notes: Note[], voice: VoiceChoice, ability?: AbilityProfile, phrases?: Phrase[]) => void | Promise<void>;
  /** Shown on the first step when there is a demo to try. */
  onDemo?: () => void;
  /** Given when there is a profile or demo to go back to. */
  onCancel?: () => void;
  /** Restoring an export, e.g. on a new device. Shown on the first step. */
  onImport?: (file: File) => void;
  readDocument?: (file: File) => Promise<DocumentResult>;
  /** For hearing a sample on the voice step. */
  voice?: VoiceEngine | null;
  voiceMode?: VoiceMode;
  voiceProgress?: number;
  /** The Emergency button, so it is in reach on every step. */
  emergency?: ReactNode;
}

const HEADINGS = [
  "Set up OnBeat",
  "Tell OnBeat about you",
  "How do you use your phone or computer?",
  "How do you talk, hear and see?",
  "How should your voice sound?",
  "Who do you talk to, and where?",
  "Anything a doctor or pharmacy should know?",
  "Things you say a lot",
];
const HEALTH_STEP = 6;
const LAST_STEP = HEADINGS.length - 1;
const RELATIONS = ["Wife", "Husband", "Partner", "Mum", "Dad", "Son", "Daughter", "Friend", "Carer", "Doctor", "Physio"] as const;

function AddedList({ items, onRemove }: { items: DraftNote[]; onRemove: (i: number) => void }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((d, i) => (
        <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-control border-2 border-edge-strong bg-surface px-4 py-2">
          <span className="text-body break-words">{draftLabel(d)}</span>
          <button type="button" aria-label={`Remove ${draftLabel(d)}`} onClick={() => onRemove(i)} className={secondaryButton}>
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ProfileSetup({ onDone, onDemo, onCancel, onImport, readDocument, voice = null, voiceMode = "loading", voiceProgress = 0, emergency }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [docDrafts, setDocDrafts] = useState<DraftNote[]>([]);
  /** The ability answers so far, over two screens; kept so Back loses nothing. Nothing is answered until the person picks it. */
  const [draft, setDraft] = useState<Partial<AbilityProfile>>({});
  /** What the abilities steps saved; undefined until both are done, and if nothing was answered. */
  const [ability, setAbility] = useState<AbilityProfile | undefined>(undefined);
  const [choice, setChoice] = useState<VoiceChoice>(DEFAULT_VOICE);
  const [importing, setImporting] = useState(false);
  const [people, setPeople] = useState<DraftNote[]>([]);
  const [places, setPlaces] = useState<DraftNote[]>([]);
  // One form at a time: they open from a button, so the step is not twelve empty fields.
  const [addingPerson, setAddingPerson] = useState(false);
  const [addingPlace, setAddingPlace] = useState(false);
  /** Typed in a form but not added when Finish was pressed: the person decides. */
  const [unadded, setUnadded] = useState<DraftNote[] | null>(null);
  const [allergy, setAllergy] = useState<AllergyAnswer | undefined>(undefined);
  const [allergyText, setAllergyText] = useState("");
  const [medicines, setMedicines] = useState("");
  const [tone, setTone] = useState<Tone | undefined>(undefined);
  const [packs, setPacks] = useState<string[]>([...DEFAULT_PACK_IDS]);
  const [custom, setCustom] = useState<string[]>([]);
  const [customText, setCustomText] = useState("");
  /** Phrases are only saved once the person has reached the phrases step. */
  const [seenPhrases, setSeenPhrases] = useState(false);
  const [phraseUnadded, setPhraseUnadded] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  // A second tap while saving would make a second profile.
  const [finishing, setFinishing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // The first step is the page's start, so focus stays put on load; after that each step's heading takes focus,
  // and the step opens from its top ("Step 7 of 8" and Emergency in view), not wherever the last step was scrolled to.
  useEffect(() => {
    if (moved.current) {
      const heading = headingRef.current;
      heading?.focus({ preventScroll: true });
      heading?.parentElement?.scrollIntoView?.({ block: "start" });
    }
    moved.current = true;
  }, [step]);

  const clean = cleanName(name);
  // Setup starts the main note with "I'm <name>. " when the text doesn't say the name.
  const aboutLimit = NOTE_MAX - clean.length - 6;
  // Leaving the voice step (or setup) stops a sample that is still playing.
  const cancel = onCancel && (
    <button
      type="button"
      onClick={() => {
        voice?.stop();
        onCancel();
      }}
      className={secondaryButton}
    >
      Cancel
    </button>
  );
  // "Skip abilities" on the first screen leaves both screens unanswered (the defaults apply) and goes to the voice.
  // "Skip" on the second leaves that screen's questions unanswered and keeps how the person presses things (a switch must stay a switch).
  const without = (fields: readonly string[]) => {
    const kept: Partial<AbilityProfile> = { ...draft };
    for (const f of fields) delete (kept as Record<string, unknown>)[f];
    return kept;
  };
  /** The saved abilities: the answers given over the defaults, or none when nothing was answered. */
  const abilityFrom = (answers: Partial<AbilityProfile>): AbilityProfile | undefined =>
    ABILITY_FIELDS.some((f) => answers[f] !== undefined) ? { ...DEFAULT_ABILITY, ...answers } : undefined;
  const skipAbilities = () => {
    setDraft({});
    setAbility(undefined);
    setStep(4);
  };
  const skipSenses = () => {
    const kept = without(ABILITY_PARTS.senses);
    setDraft(kept);
    setAbility(abilityFrom(kept));
    setStep(4);
  };
  const extraDrafts = [...healthDrafts({ allergy, allergyText, medicines }), ...toneDrafts(tone)];
  const phraseTexts = chosenPhrases(packs, custom);
  const noteCount = 1 + docDrafts.length + people.length + places.length + extraDrafts.length;
  // Setup is not a gate: from any step the person can start talking now with what they have given so far, and finish setup later.
  const [starting, setStarting] = useState(false);
  const startNow = async () => {
    setStarting(true);
    voice?.stop();
    try {
      const now = Date.now();
      await onDone(
        clean || "Me",
        clean ? setupNotes({ name: clean, about, drafts: [...docDrafts, ...people, ...places, ...extraDrafts] }, now) : [],
        choice,
        ability,
        clean && seenPhrases ? phraseRecords(phraseTexts, now) : [],
      );
    } finally {
      setStarting(false);
    }
  };
  // Not shown on the last step, where Finish does the same.
  const startNowLink = (
    <div className="flex flex-col gap-1">
      <button type="button" disabled={starting || finishing} onClick={() => void startNow()} className={linkButton}>
        Start talking now
      </button>
      <p className={hint}>{clean ? "Skip the rest of setup. Finish it later." : "Skip the rest of setup. With no name, your profile is called \"Me\"."}</p>
    </div>
  );
  /** What is typed in the person and place forms but not added yet (read from the fields, which the forms own). */
  const typedNotAdded = (): DraftNote[] => {
    const read = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)?.value.trim() ?? "";
    const out: DraftNote[] = [];
    for (const kind of ["person", "place"] as const) {
      const name = read(`${kind}-name`);
      if (name) out.push({ kind, name, text: read(`${kind}-text`) });
    }
    return out;
  };
  /** Leaving the people and places step: what is typed but not added can be added first. */
  const toHealth = (extra: DraftNote[]) => {
    setPeople([...people, ...extra.filter((d) => d.kind === "person")]);
    setPlaces([...places, ...extra.filter((d) => d.kind === "place")]);
    setUnadded(null);
    setStep(HEALTH_STEP);
  };
  const addCustom = () => {
    const text = customText.trim().replace(/\s+/g, " ");
    if (!text) return;
    setCustom([...custom, text.slice(0, PHRASE_MAX)]);
    setCustomText("");
    setPhraseUnadded(false);
  };
  const finish = async (withTyped: boolean) => {
    setFinishing(true);
    try {
      const now = Date.now();
      const typed = customText.trim().replace(/\s+/g, " ").slice(0, PHRASE_MAX);
      const texts = chosenPhrases(packs, withTyped && typed ? [...custom, typed] : custom);
      await onDone(clean, setupNotes({ name: clean, about, drafts: [...docDrafts, ...people, ...places, ...extraDrafts] }, now), choice, ability, phraseRecords(texts, now));
    } finally {
      setFinishing(false);
    }
  };
  const leaveVoiceStep = (next: number) => {
    voice?.stop();
    setStep(next);
  };

  const nameAtLimit = name.length >= NAME_MAX;
  const nameHint = !clean ? "Type your name to continue." : nameAtLimit ? `${NAME_MAX} letters at most.` : null;

  return (
    <section aria-labelledby="setup-heading" className={`${screenCard} flex max-w-2xl flex-col gap-6`}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className={hint}>Step {step + 1} of {HEADINGS.length}</p>
          {emergency}
        </div>
        <h2 id="setup-heading" ref={headingRef} tabIndex={-1} className="text-caption font-bold text-balance break-words">
          {HEADINGS[step]}
        </h2>
      </div>

      {step === 0 && (
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean) setStep(1);
          }}
        >
          <p className="max-w-[60ch] text-body text-muted">
            OnBeat suggests replies from what it knows about you. This takes a minute, and you can change everything later. It all stays in
            this browser.
          </p>
          <p className="max-w-[60ch] text-body">A family member or carer can help you fill this in.</p>
          <div className="flex flex-col gap-1">
            <p className={hint}>Before you start, read these. OnBeat is not a medical device.</p>
            <SiteLinks newTab />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="setup-name" className={fieldLabel}>
              What&apos;s your name?
            </label>
            <input
              id="setup-name"
              type="text"
              autoComplete="given-name"
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-describedby={nameHint ? "setup-name-why" : undefined}
              className={`${textField} max-w-md`}
            />
            {nameHint && (
              <p id="setup-name-why" className={hint}>
                {nameHint}
              </p>
            )}
          </div>
          <StepActions
            next={
              <button type="submit" disabled={!clean} className={primaryButton}>
                Next
              </button>
            }
            others={cancel}
          />
          {onDemo && (
            <button type="button" onClick={onDemo} className={linkButton}>
              Try a demo first
            </button>
          )}
          {onImport && (
            <div className="flex flex-col gap-1">
              <input
                ref={importRef}
                id="setup-import"
                type="file"
                accept=".json,application/json"
                aria-label="Have an OnBeat export? Import it"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) onImport(file);
                }}
              />
              <button type="button" onClick={() => importRef.current?.click()} className={`${secondaryButton} self-start`}>
                Restore from an export
              </button>
              <p className={hint}>Already use OnBeat on another device? Choose its export file.</p>
            </div>
          )}
        </form>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <label htmlFor="setup-about" className={fieldLabel}>
              About you
            </label>
            <p id="setup-about-hint" className={hint}>
              How you communicate, and anything people should know.
            </p>
            <textarea
              id="setup-about"
              rows={4}
              maxLength={aboutLimit}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="For example: I have ALS, so I type to talk. Please give me time to answer."
              aria-describedby="setup-about-hint setup-about-count"
              className={textArea}
            />
            <p id="setup-about-count" className={hint}>
              {aboutLimit - about.length} characters left
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className={fieldLabel}>Or start from a document</h3>
            {docDrafts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-body">
                  {docDrafts.length} {docDrafts.length === 1 ? "note" : "notes"} from your document will be added.
                </p>
                <button type="button" onClick={() => setDocDrafts([])} className={secondaryButton}>
                  Remove them
                </button>
              </div>
            ) : importing ? (
              <DocumentImport
                readDocument={readDocument}
                onSave={(drafts) => {
                  setDocDrafts(drafts);
                  setImporting(false);
                }}
                onCancel={() => setImporting(false)}
              />
            ) : (
              <>
                <p className={hint}>A care plan, an &quot;about me&quot; page or a letter. OnBeat suggests notes from it and you choose which to keep.</p>
                <button type="button" onClick={() => setImporting(true)} className={`${secondaryButton} self-start`}>
                  Start from a document
                </button>
              </>
            )}
          </div>

          <StepActions
            next={
              <button type="button" onClick={() => setStep(2)} className={primaryButton}>
                Next
              </button>
            }
            others={
              <>
                <button type="button" onClick={() => setStep(0)} className={secondaryButton}>
                  Back
                </button>
                {cancel}
              </>
            }
          />
        </div>
      )}

      {step === 2 && (
        <AbilitySetup
          part="use"
          value={draft}
          onChange={setDraft}
          onBack={() => setStep(1)}
          onNext={() => setStep(3)}
          onSkip={skipAbilities}
          cancel={cancel}
        />
      )}

      {step === 3 && (
        <AbilitySetup
          part="senses"
          value={draft}
          onChange={setDraft}
          onBack={() => setStep(2)}
          onNext={() => {
            setAbility(abilityFrom(draft));
            setStep(4);
          }}
          onSkip={skipSenses}
          cancel={cancel}
        />
      )}

      {step === 4 && (
        <div className="flex flex-col gap-6">
          <p className="max-w-[60ch] text-body text-muted">
            Pick how your replies will sound. You can change this any time from your profile menu or Settings.
          </p>
          <VoicePicker value={choice} onChange={setChoice} name={clean} voice={voice} mode={voiceMode} progress={voiceProgress} />
          <StepActions
            next={
              <button type="button" onClick={() => leaveVoiceStep(5)} className={primaryButton}>
                Next
              </button>
            }
            others={
              <>
                <button type="button" onClick={() => leaveVoiceStep(3)} className={secondaryButton}>
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChoice(DEFAULT_VOICE);
                    leaveVoiceStep(5);
                  }}
                  className={secondaryButton}
                >
                  Skip
                </button>
                {cancel}
              </>
            }
          />
        </div>
      )}

      {step === 5 && (
        <div className="flex flex-col gap-6">
          <p className="max-w-[60ch] text-body text-muted">
            Add the 2 or 3 people you talk to most. Add places too if you like. Later, choose them from &ldquo;Where and who&rdquo; on the main
            screen. You can skip this.
          </p>
          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">People</h3>
            <AddedList items={people} onRemove={(i) => setPeople(people.filter((_, j) => j !== i))} />
            {addingPerson ? (
              <>
                <p className={hint}>Type a name, then press Add person.</p>
                <NoteForm
                  kind="person"
                  idPrefix="person"
                  submitLabel="Add person"
                  relationChips={RELATIONS}
                  autoFocus
                  onSave={(d) => {
                    setPeople([...people, d]);
                    setAddingPerson(false);
                    setUnadded(null);
                  }}
                  onCancel={() => setAddingPerson(false)}
                />
              </>
            ) : (
              <button type="button" onClick={() => setAddingPerson(true)} className={`${secondaryButton} self-start`}>
                {people.length ? "Add another person" : "Add a person"}
              </button>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">Places</h3>
            <AddedList items={places} onRemove={(i) => setPlaces(places.filter((_, j) => j !== i))} />
            {addingPlace ? (
              <>
                <p className={hint}>Type a name, then press Add place.</p>
                <NoteForm
                  kind="place"
                  idPrefix="place"
                  submitLabel="Add place"
                  autoFocus
                  onSave={(d) => {
                    setPlaces([...places, d]);
                    setAddingPlace(false);
                    setUnadded(null);
                  }}
                  onCancel={() => setAddingPlace(false)}
                />
              </>
            ) : (
              <button type="button" onClick={() => setAddingPlace(true)} className={`${secondaryButton} self-start`}>
                {places.length ? "Add another place" : "Add a place"}
              </button>
            )}
          </div>
          {unadded && (
            <div role="alert" className="flex flex-col gap-3 rounded-control border-2 border-edge-strong bg-raised p-4">
              <p className="text-body font-bold">
                You typed {unadded.map((d) => ("name" in d ? d.name : "")).join(" and ")} but did not add {unadded.length > 1 ? "them" : "it"}.
              </p>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => toHealth(unadded)} className={primaryButton}>
                  Add, then continue
                </button>
                <button type="button" onClick={() => toHealth([])} className={secondaryButton}>
                  Continue without adding
                </button>
              </div>
            </div>
          )}
          <StepActions
            next={
              <button
                type="button"
                onClick={() => {
                  const typed = typedNotAdded();
                  if (typed.length) setUnadded(typed);
                  else toHealth([]);
                }}
                className={primaryButton}
              >
                Next
              </button>
            }
            others={
              <>
                <button type="button" onClick={() => setStep(4)} className={secondaryButton}>
                  Back
                </button>
                {cancel}
              </>
            }
          />
        </div>
      )}

      {step === HEALTH_STEP && (
        <div className="flex flex-col gap-6">
          <p className="max-w-[60ch] text-body text-muted">This helps at the doctor or pharmacy. Fill in only what you want. You can skip this.</p>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-body font-bold">Allergies</legend>
            <div className="flex flex-wrap gap-2">
              <ChoiceChip
                pressed={allergy === "none"}
                onClick={() => {
                  setAllergy(allergy === "none" ? undefined : "none");
                  setAllergyText("");
                }}
              >
                No allergies
              </ChoiceChip>
              <ChoiceChip
                pressed={allergy === "unsure"}
                onClick={() => {
                  setAllergy(allergy === "unsure" ? undefined : "unsure");
                  setAllergyText("");
                }}
              >
                Not sure
              </ChoiceChip>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="setup-allergy" className={fieldLabel}>
                Allergic to&hellip;
              </label>
              <input
                id="setup-allergy"
                type="text"
                autoComplete="off"
                maxLength={HEALTH_MAX}
                value={allergyText}
                onChange={(e) => {
                  setAllergyText(e.target.value);
                  setAllergy(e.target.value.trim() ? "some" : undefined);
                }}
                aria-describedby="setup-allergy-hint"
                className={textField}
              />
              <p id="setup-allergy-hint" className={hint}>
                For example: penicillin.
              </p>
            </div>
          </fieldset>
          <div className="flex flex-col gap-1">
            <label htmlFor="setup-medicines" className={fieldLabel}>
              Medicines
            </label>
            <input
              id="setup-medicines"
              type="text"
              autoComplete="off"
              maxLength={HEALTH_MAX}
              value={medicines}
              onChange={(e) => setMedicines(e.target.value)}
              aria-describedby="setup-medicines-hint"
              className={textField}
            />
            <p id="setup-medicines-hint" className={hint}>
              For example: Baclofen at night.
            </p>
          </div>
          <StepActions
            next={
              <button
                type="button"
                onClick={() => {
                  setSeenPhrases(true);
                  setStep(LAST_STEP);
                }}
                className={primaryButton}
              >
                Next
              </button>
            }
            others={
              <>
                <button type="button" onClick={() => setStep(5)} className={secondaryButton}>
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAllergy(undefined);
                    setAllergyText("");
                    setMedicines("");
                    setSeenPhrases(true);
                    setStep(LAST_STEP);
                  }}
                  className={secondaryButton}
                >
                  Skip
                </button>
                {cancel}
              </>
            }
          />
        </div>
      )}

      {step === LAST_STEP && (
        <div className="flex flex-col gap-6">
          <p className="max-w-[60ch] text-body text-muted">Choose how replies sound, and phrases to keep ready. All of this is optional.</p>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-body font-bold">How should your replies sound?</legend>
            <div className="flex flex-wrap gap-2">
              {TONES.map((t) => (
                <ChoiceChip key={t.id} pressed={tone === t.id} onClick={() => setTone(tone === t.id ? undefined : t.id)}>
                  {t.label}
                </ChoiceChip>
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-body font-bold">Phrases to keep ready</legend>
            <p className={hint}>Tap a group to turn it on or off.</p>
            <div className="flex flex-wrap gap-2">
              {STARTER_PACKS.map((pack) => (
                <ChoiceChip
                  key={pack.id}
                  pressed={packs.includes(pack.id)}
                  onClick={() => setPacks(packs.includes(pack.id) ? packs.filter((id) => id !== pack.id) : [...packs, pack.id])}
                >
                  {pack.label}
                </ChoiceChip>
              ))}
            </div>
            <p role="status" className="text-body font-bold">
              {phraseTexts.length} {phraseTexts.length === 1 ? "phrase is" : "phrases are"} on.
            </p>
          </fieldset>
          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">Add your own</h3>
            {custom.length > 0 && (
              <ul className="flex flex-col gap-2">
                {custom.map((text, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-control border-2 border-edge-strong bg-surface px-4 py-2">
                    <span className="text-body break-words">{text}</span>
                    <button type="button" aria-label={`Remove ${text}`} onClick={() => setCustom(custom.filter((_, j) => j !== i))} className={secondaryButton}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                addCustom();
              }}
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="setup-phrase" className={fieldLabel}>
                  A phrase you say a lot
                </label>
                <input
                  id="setup-phrase"
                  type="text"
                  autoComplete="off"
                  maxLength={PHRASE_MAX}
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  className={textField}
                />
              </div>
              <button type="submit" disabled={!customText.trim()} className={`${secondaryButton} self-start`}>
                Add phrase
              </button>
            </form>
          </div>
          {phraseUnadded && (
            <div role="alert" className="flex flex-col gap-3 rounded-control border-2 border-edge-strong bg-raised p-4">
              <p className="text-body font-bold">You typed a phrase but did not add it.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" disabled={finishing} onClick={() => void finish(true)} className={primaryButton}>
                  Add, then finish
                </button>
                <button type="button" disabled={finishing} onClick={() => void finish(false)} className={secondaryButton}>
                  Finish without adding
                </button>
              </div>
            </div>
          )}
          <p role="status" className="max-w-[60ch] text-body">
            OnBeat will remember {noteCount} {noteCount === 1 ? "note" : "notes"} and {phraseTexts.length} {phraseTexts.length === 1 ? "phrase" : "phrases"}. You
            can change them any time in Your notes.
          </p>
          <StepActions
            next={
              <button
                type="button"
                disabled={finishing}
                onClick={() => {
                  if (customText.trim()) setPhraseUnadded(true);
                  else void finish(false);
                }}
                className={primaryButton}
              >
                Finish
              </button>
            }
            others={
              <>
                <button type="button" onClick={() => setStep(HEALTH_STEP)} className={secondaryButton}>
                  Back
                </button>
                {cancel}
              </>
            }
          />
        </div>
      )}
      {step < HEADINGS.length - 1 && <div className="border-t-2 border-edge pt-4">{startNowLink}</div>}
    </section>
  );
}
