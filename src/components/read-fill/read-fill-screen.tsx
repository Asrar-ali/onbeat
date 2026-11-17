"use client";

import { CircleNotch, Warning } from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAgentSession, type AgentSessionDeps } from "@/harness/client/agent-client";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { MemoryStore } from "@/lib/memory/store";
import { fileInputClass } from "@/components/document-import";
import { ScreenHeader } from "@/components/screen-header";
import { useDocumentTitle } from "@/lib/use-document-title";
import { dangerButton, fieldLabel, hint, primaryButton, screenCard, secondaryButton } from "@/components/ui";
import { ApprovalCard } from "@/components/ask/approval-card";
import { FieldReview, type FieldAnswer } from "./field-review";
import { ScanRegion } from "@/harness/input/selectable";
import { FilledPrint } from "./filled-print";
import { chunkPlain, MENTIONS_DOSE } from "./chunks";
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
  useDocumentTitle("Read a letter or form");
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
  // The text that was read, kept for "Show the original" only while this screen is open.
  const [original, setOriginal] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  // Close with answers or a filled copy on screen asks first; Stop (while reading) ignores a late result.
  const [leaving, setLeaving] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The summary is read aloud once, in the current voice, as soon as it is there.
  const plain = results.read?.plain;
  useEffect(() => {
    if (!plain || spoken.current === plain) return;
    spoken.current = plain;
    // Only say so when something is being said.
    announce?.(readAloud(plain) !== false ? "Done. Reading it to you now." : "Done. Here is what it says.");
  }, [plain, readAloud, announce]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++run.current;
    setReading(true);
    setError(null);
    const result = await upload(file, { privateMode });
    if (mine !== run.current) return;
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
    setOriginal(result.text);
    setShowOriginal(false);
    session.send(result.truncated ? `${result.text}\n[Only the first part of the document was read.]` : result.text, { untrusted: true, instruction: READ_FILL_REQUEST });
  };

  const again = () => {
    run.current++;
    setReading(false);
    session.stop();
    stopReading?.();
    session.clear();
    spoken.current = null;
    setStarted(false);
    setOriginal("");
    setStage("review");
    setAnswers([]);
    setError(null);
  };

  const working = session.status === "running";
  const hasWork = started && (stage === "fields" || stage === "print");
  const close = () => {
    stopReading?.();
    onClose();
  };
  const fields = results.fields ?? [];
  // Nothing came of the read: one message, in one voice, and one way to go again.
  const failure = started && stage === "review" && !working && !results.read && fields.length === 0 && results.waiting.length === 0;
  const noteText = (noteId: string) => memory.getNote(noteId)?.text;

  return (
    // Every control on this screen can be reached by a switch, so the form is not out of reach behind the menu.
    <ScanRegion group="composer">
      <section aria-labelledby={`${id}-h`} className={`${screenCard} flex max-w-[54rem] flex-col gap-5`}>
        <ScreenHeader id={`${id}-h`} title="Read a letter or form" headingRef={heading}>
          <button type="button" onClick={() => (hasWork ? setLeaving(true) : close())} className={secondaryButton}>
            Close
          </button>
        </ScreenHeader>
        {leaving && (
          <div role="group" aria-label="Close this?" className="flex flex-col gap-3 rounded-control border-2 border-ink p-4">
            <p className="text-body font-bold">Close and lose your answers? Your filled copy is not kept.</p>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" autoFocus className={secondaryButton} onClick={() => setLeaving(false)}>
                Keep going
              </button>
              <button type="button" className={dangerButton} onClick={close}>
                Close
              </button>
            </div>
          </div>
        )}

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
                className={fileInputClass}
              />
            </div>
          </div>
        )}

        <div role="status" className="flex flex-wrap items-center gap-3 text-body">
          {(reading || (started && working && !results.read)) && (
            <>
              <CircleNotch aria-hidden="true" size={24} weight="bold" className="shrink-0 motion-safe:animate-spin" />
              <span>{reading ? "Reading your document…" : "Working out what it says…"}</span>
              <button type="button" onClick={again} className={secondaryButton}>
                Stop
              </button>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-control border-2 border-danger px-4 py-3 text-body font-bold">
            <Warning aria-hidden="true" size={24} weight="bold" className="mt-0.5 shrink-0 text-danger" />
            <span>{error}</span>
          </p>
        )}

        {started && stage === "review" && (
          <>
            {results.read && (
              <div className="flex flex-col gap-5">
                <h3 className="text-caption font-bold">What it says</h3>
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
                {results.read.keyPoints.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h4 className="text-reply font-bold">Main points</h4>
                    <ul className="flex max-w-[60ch] list-disc flex-col gap-2 pl-6 text-body leading-relaxed">
                      {results.read.keyPoints.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {results.read.deadlines.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h4 className="text-reply font-bold">Dates to know</h4>
                    <ul className="flex max-w-[60ch] list-disc flex-col gap-2 pl-6 text-body font-bold leading-relaxed">
                      {results.read.deadlines.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <ReadingParts plain={results.read.plain} />
                {[results.read.plain, ...results.read.keyPoints].some((t) => MENTIONS_DOSE.test(t)) && (
                  <p className="max-w-[60ch] text-label font-bold">Check any medicine and doses against the original letter.</p>
                )}
                {results.read.leftOut && <p className="max-w-[60ch] text-label text-muted">Some details weren&apos;t shown because I couldn&apos;t find them in the letter.</p>}
                {original && (
                  <div className="flex max-w-[60ch] flex-col gap-2">
                    <button type="button" aria-expanded={showOriginal} onClick={() => setShowOriginal((v) => !v)} className={`${secondaryButton} self-start`}>
                      {showOriginal ? "Hide the original" : "Show the original"}
                    </button>
                    {showOriginal && <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-control border-2 border-edge bg-raised px-4 py-3 font-sans text-label">{original}</pre>}
                  </div>
                )}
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

            {failure && (
              <div role="alert" className="flex flex-col gap-3">
                <p className="text-body font-bold">{results.said.trim() || "OnBeat couldn't make a summary of that. Try again, or choose another file."}</p>
              </div>
            )}

            <button type="button" onClick={again} className={`${failure ? primaryButton : secondaryButton} self-start`}>
              {failure ? "Try again" : "Choose another document"}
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

/** The full reading, a few sentences at a time, so no part is a wall of words. */
function ReadingParts({ plain }: { plain: string }) {
  const parts = chunkPlain(plain);
  return (
    <div className="flex max-w-[60ch] flex-col gap-4">
      {parts.map((part, i) => (
        <div key={i} className="flex flex-col gap-1">
          {parts.length > 1 && <h4 className="text-label font-bold text-muted">{`Part ${i + 1} of ${parts.length}`}</h4>}
          <p className="text-reply leading-relaxed">{part}</p>
        </div>
      ))}
    </div>
  );
}
