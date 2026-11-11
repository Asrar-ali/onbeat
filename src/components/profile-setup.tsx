"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AbilityProfile } from "@/harness/ability/types";
import type { DocumentResult } from "@/lib/profiles/document-client";
import { NOTE_MAX, setupNotes, type DraftNote } from "@/lib/profiles/notes";
import { cleanName, NAME_MAX } from "@/lib/profiles/registry";
import { DEFAULT_VOICE, type VoiceChoice } from "@/lib/voice/choices";
import type { VoiceEngine, VoiceMode } from "@/lib/voice/engine";
import type { Note } from "@/lib/types";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { AbilitySetup } from "./ability-setup";
import { DocumentImport, draftLabel } from "./document-import";
import { NoteForm } from "./note-form";
import { PageLink } from "./site-footer";
import { VoicePicker } from "./voice-picker";
import { fieldLabel, hint, linkButton, primaryButton, screenCard, secondaryButton, textArea, textField } from "./ui";

interface Props {
  /** `ability` is undefined when the abilities step was skipped: the defaults apply and nothing is saved. */
  onDone: (name: string, notes: Note[], voice: VoiceChoice, ability?: AbilityProfile) => void | Promise<void>;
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
];

function AddedList({ items, onRemove }: { items: DraftNote[]; onRemove: (i: number) => void }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((d, i) => (
        <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-control border-2 border-ink/15 bg-surface px-4 py-2">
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
  /** The ability choices so far, over two screens; kept so Back loses nothing. */
  const [draft, setDraft] = useState<AbilityProfile>(DEFAULT_ABILITY);
  /** What the abilities steps saved; undefined until both are done, and again if they are skipped. */
  const [ability, setAbility] = useState<AbilityProfile | undefined>(undefined);
  const [choice, setChoice] = useState<VoiceChoice>(DEFAULT_VOICE);
  const [importing, setImporting] = useState(false);
  const [people, setPeople] = useState<DraftNote[]>([]);
  const [places, setPlaces] = useState<DraftNote[]>([]);
  // A second tap while saving would make a second profile.
  const [finishing, setFinishing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // The first step is the page's start, so focus stays put on load; after that each step's heading takes focus.
  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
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
  // Skip on the first screen drops every choice. Skip on the second keeps how the person presses things
  // (a switch must stay a switch) and leaves only the talk, hear and see questions at their defaults.
  const skipAbilities = () => {
    setDraft(DEFAULT_ABILITY);
    setAbility(undefined);
    setStep(4);
  };
  const skipSenses = () => {
    const kept = { ...draft, speech: DEFAULT_ABILITY.speech, hearing: DEFAULT_ABILITY.hearing, vision: DEFAULT_ABILITY.vision, reading: DEFAULT_ABILITY.reading };
    setDraft(kept);
    setAbility(kept);
    setStep(4);
  };
  // Setup is not a gate: from any step the person can start talking now with what they have given so far, and finish setup later.
  const [starting, setStarting] = useState(false);
  const startNow = async () => {
    setStarting(true);
    voice?.stop();
    try {
      await onDone(clean || "Me", clean ? setupNotes({ name: clean, about, drafts: [...docDrafts, ...people, ...places] }, Date.now()) : [], choice, ability);
    } finally {
      setStarting(false);
    }
  };
  const startNowButton = (
    <button type="button" disabled={starting || finishing} onClick={() => void startNow()} className={`${secondaryButton} self-start`}>
      Start talking now
    </button>
  );
  const leaveVoiceStep = (next: number) => {
    voice?.stop();
    setStep(next);
  };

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
          <p className={hint}>
            Before you start, read about{" "}
            <PageLink href="/privacy" newTab className="font-bold underline underline-offset-4">Privacy</PageLink>,{" "}
            <PageLink href="/safety" newTab className="font-bold underline underline-offset-4">Safety</PageLink> and{" "}
            <PageLink href="/terms" newTab className="font-bold underline underline-offset-4">Terms</PageLink>. OnBeat is not a medical device.
          </p>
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
              className={`${textField} max-w-md`}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={!clean} aria-describedby={clean ? undefined : "setup-name-why"} className={primaryButton}>
              Next
            </button>
            {cancel}
          </div>
          {!clean && (
            <p id="setup-name-why" className={hint}>
              Type your name to continue.
            </p>
          )}
          {onDemo && (
            <button type="button" onClick={onDemo} className={linkButton}>
              Try a demo first
            </button>
          )}
          {onImport && (
            <div className="flex flex-col gap-1">
              <label htmlFor="setup-import" className={fieldLabel}>
                Have an OnBeat export? Import it
              </label>
              <input
                id="setup-import"
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) onImport(file);
                }}
                className="min-h-12 max-w-full text-label file:mr-3 file:min-h-12 file:rounded-control file:border-2 file:border-ink/40 file:bg-surface file:px-4 file:font-bold file:text-ink"
              />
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
              How you communicate and anything people should know. For example: I have ALS, so I type to talk. I can hear fine. Please give me
              time to answer.
            </p>
            <textarea
              id="setup-about"
              rows={4}
              maxLength={aboutLimit}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              aria-describedby="setup-about-hint setup-about-count"
              className={textArea}
            />
            <p id="setup-about-count" className={hint}>
              {aboutLimit - about.length} characters left
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">Or start from a document</h3>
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

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setStep(0)} className={secondaryButton}>
              Back
            </button>
            <button type="button" onClick={() => setStep(2)} className={primaryButton}>
              Next
            </button>
            {cancel}
          </div>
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
            setAbility(draft);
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
          <div className="flex flex-wrap gap-3">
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
            <button type="button" onClick={() => leaveVoiceStep(5)} className={primaryButton}>
              Next
            </button>
            {cancel}
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="flex flex-col gap-6">
          <p className="max-w-[60ch] text-body text-muted">
            Add a few people and places. They&apos;ll appear in the Talking with and Place lists, so replies can fit who you&apos;re with. You
            can skip this.
          </p>
          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">People</h3>
            <AddedList items={people} onRemove={(i) => setPeople(people.filter((_, j) => j !== i))} />
            <NoteForm kind="person" idPrefix="person" submitLabel="Add person" onSave={(d) => setPeople([...people, d])} />
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-reply font-bold">Places</h3>
            <AddedList items={places} onRemove={(i) => setPlaces(places.filter((_, j) => j !== i))} />
            <NoteForm kind="place" idPrefix="place" submitLabel="Add place" onSave={(d) => setPlaces([...places, d])} />
          </div>
          <p className={hint}>OnBeat can suggest notes from your conversations, but only if you turn that on. You choose what to keep.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setStep(4)} className={secondaryButton}>
              Back
            </button>
            <button
              type="button"
              disabled={finishing}
              onClick={async () => {
                setFinishing(true);
                try {
                  await onDone(clean, setupNotes({ name: clean, about, drafts: [...docDrafts, ...people, ...places] }, Date.now()), choice, ability);
                } finally {
                  setFinishing(false);
                }
              }}
              className={primaryButton}
            >
              Finish
            </button>
            {cancel}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1 border-t-2 border-edge pt-4">
        {startNowButton}
        {!clean && <p className={hint}>With no name, your profile is called &quot;Me&quot;. You can rename it from your profile menu.</p>}
        <p className={hint}>Skip the rest. You can change these later: abilities in Settings, notes in your profile menu.</p>
      </div>
    </section>
  );
}
