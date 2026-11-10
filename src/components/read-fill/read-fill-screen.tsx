"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAgentSession, type AgentSessionDeps } from "@/harness/client/agent-client";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { MemoryStore } from "@/lib/memory/store";
import { fieldLabel, hint, primaryButton, screenCard, secondaryButton } from "@/components/ui";
import { ApprovalCard } from "@/components/ask/approval-card";
import { FieldReview, type FieldAnswer } from "./field-review";
import { ScanRegion } from "@/harness/input/selectable";
import { FilledPrint } from "./filled-print";
import { readResults } from "./results";
import { READ_ACCEPT, uploadDocument, type UploadResult } from "./upload";

interface Props {
  /** Whose notes and ability the agent works from. */
  profileId: string;
  memory: MemoryStore;
  /** Says the words in the person's current voice. Returns false when nothing could be spoken. */
  readAloud: (text: string) => boolean | void;
  stopReading?: () => void;
  /** Only models on this device or network read the document. */
  privateMode?: boolean;
  announce?: (message: string) => void;
  onClose: () => void;
  /** Replaces the upload to /api/document (tests). */
  upload?: (file: File, opts: { privateMode?: boolean }) => Promise<UploadResult>;
  /** Replaces the agent's network and storage (tests). */
  agentDeps?: Partial<AgentSessionDeps>;
}

/** What the person asks for. Their notes are searched with these words, so the identity words are here on purpose. */
export const READ_FILL_REQUEST =
  "Read this letter or form to me in plain words. If it is a form, list its fields, then suggest an answer for each from my notes (my name, address, phone number, date of birth and other details). Leave a field for me to answer if my notes do not say.";

type Stage = "review" | "fields" | "print";

/**
 * Read a letter or fill a form. The person picks a photo, PDF or Word file; OnBeat reads it aloud in
 * plain words and, for a form, goes through the fields one by one, suggesting answers only from the
 * person's notes. Each field needs its own tap. The copy is printed by the person; nothing is sent.
 */
export function ReadFillScreen({ profileId, memory, readAloud, stopReading, privateMode, announce, onClose, upload = uploadDocument, agentDeps }: Props) {
  const id = useId();
  const kv = useMemo(() => memoryKeyValue(), []);
  // The conversation stays in memory only: a letter is not kept on this device.
  // The same private mode that keeps the upload on this device or network routes the agent's turns too.
  const session = useAgentSession(profileId, { memory: () => Promise.resolve(memory), kv, ...(privateMode ? { privateMode: true } : {}), ...agentDeps });
  const results = useMemo(() => readResults(session.events), [session.events]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [stage, setStage] = useState<Stage>("review");
  const [answers, setAnswers] = useState<FieldAnswer[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const spoken = useRef<string | null>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The summary is read aloud once, in the current voice, as soon as it is there.
  const plain = results.read?.plain;
  useEffect(() => {
    if (!plain || spoken.current === plain) return;
    spoken.current = plain;
    // Only say so when something is being said.
    if (readAloud(plain) !== false) announce?.("Reading it to you now.");
  }, [plain, readAloud, announce]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError(null);
    const result = await upload(file, { privateMode });
    setReading(false);
    if (!result.ok) {
      setError(result.message);
      announce?.(result.message);
      return;
    }
    session.clear();
    spoken.current = null;
    setAnswers([]);
    setStage("review");
    setStarted(true);
    session.send(result.truncated ? `${result.text}\n[Only the first part of the document was read.]` : result.text, { untrusted: true, instruction: READ_FILL_REQUEST });
  };

  const again = () => {
    stopReading?.();
    session.clear();
    spoken.current = null;
    setStarted(false);
    setStage("review");
    setAnswers([]);
    setError(null);
  };

  const working = session.status === "running";
  const fields = results.fields ?? [];
  const noteText = (noteId: string) => memory.getNote(noteId)?.text;

  return (
    // Every control on this screen can be reached by a switch, so the form is not out of reach behind the menu.
    <ScanRegion group="composer">
      <section aria-labelledby={`${id}-h`} className={`${screenCard} flex max-w-[54rem] flex-col gap-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={`${id}-h`} ref={heading} tabIndex={-1} className="text-caption font-bold outline-none">
            Read a letter or form
          </h2>
          <button type="button" onClick={() => { stopReading?.(); onClose(); }} className={secondaryButton}>
            Close
          </button>
        </div>

        {!started && (
          <div className="flex flex-col gap-3">
            <p className="max-w-[60ch] text-body">
              Choose a photo, PDF or Word file of a letter or form. OnBeat reads it to you in plain words. For a form, it suggests answers from your notes, one field at a time. You say yes to each one.
            </p>
            <p className={`${hint} max-w-[60ch]`}>
              {privateMode
                ? "Private mode is on, so the document stays on your device or network."
                : "The words of the document (or the photo itself) are sent to the AI service OnBeat uses. OnBeat doesn't keep a copy. Nothing is sent to whoever wrote the letter."}
            </p>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-file`} className={fieldLabel}>
                Choose a letter or form (photo, PDF, Word or text, up to 4 MB)
              </label>
              <input
                id={`${id}-file`}
                data-scan-label="Choose a file"
                type="file"
                accept={READ_ACCEPT}
                disabled={reading}
                onChange={(e) => {
                  void choose(e.target.files?.[0]);
                  // Clearing lets the same file be chosen again after an error.
                  e.target.value = "";
                }}
                className="min-h-12 max-w-full text-body file:mr-3 file:min-h-12 file:rounded-control file:border-2 file:border-ink/40 file:bg-surface file:px-4 file:font-bold file:text-ink"
              />
            </div>
          </div>
        )}

        <div role="status" className="text-body">
          {reading ? "Reading your document…" : started && working ? "Working out what it says…" : null}
        </div>
        {error && (
          <p role="alert" className="text-body font-semibold">
            {error}
          </p>
        )}

        {started && stage === "review" && (
          <>
            {results.read && (
              <div className="flex flex-col gap-3">
                <h3 className="text-reply font-bold">What it says</h3>
                <p className="max-w-[60ch] text-reply">{results.read.plain}</p>
                {results.read.leftOut && <p className="max-w-[60ch] text-body text-muted">Some details weren&apos;t shown because I couldn&apos;t find them in the letter.</p>}
                {results.read.keyPoints.length > 0 && (
                  <ul className="flex list-disc flex-col gap-1 pl-6 text-body">
                    {results.read.keyPoints.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
                {results.read.deadlines.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <h3 className="text-body font-bold">Dates to know</h3>
                    <ul className="flex list-disc flex-col gap-1 pl-6 text-body">
                      {results.read.deadlines.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => readAloud(results.read!.plain)} className={secondaryButton}>
                    Read it again
                  </button>
                  {stopReading && (
                    <button type="button" onClick={stopReading} className={secondaryButton}>
                      Stop reading
                    </button>
                  )}
                </div>
              </div>
            )}

            {results.waiting.map(({ action, token }) => (
              action.items?.length ? (
                // Words to hand over: the same tick-to-keep card as Ask OnBeat, so only the lines the person keeps go.
                <div key={action.id} role="group" aria-label="Needs your yes">
                  <ApprovalCard action={action} token={token} onApprove={(a, t, kept) => session.approve(a, t, kept)} onDeny={(id) => session.deny(id)} />
                </div>
              ) : (
              <div key={action.id} role="group" aria-label="Needs your yes" className="flex flex-col gap-3 rounded-control border-2 border-ink p-4">
                <p className="text-body font-bold">{action.summary}</p>
                <pre className="whitespace-pre-wrap break-words text-body font-sans">{action.preview}</pre>
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => session.approve(action, token)} className={primaryButton}>
                    Yes, go ahead
                  </button>
                  <button type="button" onClick={() => session.deny(action.id)} className={secondaryButton}>
                    No
                  </button>
                </div>
              </div>
              )
            ))}

            {results.receipts.map((r) => (
              <p key={r.actionId} className="text-body">
                {r.summary}{" "}
                {r.handoff?.href && (
                  <a href={r.handoff.href} className="font-bold underline underline-offset-4">
                    Open in your app
                  </a>
                )}
              </p>
            ))}

            {!working && fields.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-body">
                  This form has {fields.length} {fields.length === 1 ? "question" : "questions"}.
                </p>
                <button type="button" onClick={() => setStage("fields")} className={`${primaryButton} self-start`}>
                  Fill in the form with me
                </button>
              </div>
            )}

            {!working && !results.read && fields.length === 0 && results.waiting.length === 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-body">{results.said.trim() || "I couldn't make a summary of that. Try again, or choose another file."}</p>
              </div>
            )}

            {!working && results.stop?.reason === "error" && results.stop.message && <p className="text-body">{results.stop.message}</p>}

            <button type="button" onClick={again} className={`${secondaryButton} self-start`}>
              Choose another document
            </button>
          </>
        )}

        {started && stage === "fields" && (
          <FieldReview
            fields={fields}
            proposals={results.proposals}
            noteText={noteText}
            initial={answers}
            onDone={(done) => {
              setAnswers(done);
              setStage("print");
              announce?.("All questions done. Your filled copy is ready.");
            }}
            onCancel={() => setStage("review")}
          />
        )}

        {started && stage === "print" && <FilledPrint answers={answers} onBack={() => setStage("fields")} onDone={again} />}
      </section>
    </ScanRegion>
  );
}
