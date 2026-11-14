"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { EmergencyFallback } from "./error-boundary";
import { fieldLabel, primaryButton, textField } from "./ui";

/** Whether the page was told (by the cookie the server sets on a page visit) that an access code is needed. */
const gateCookieSet = () => /(?:^|;\s*)onbeat_gate=1/.test(document.cookie);

/** True for a request to this site's own API. */
function isOwnApi(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

const MESSAGES = {
  empty: "Type the access code.",
  wrong_code: "That code did not work. Check it and try again.",
  rate_limited: "Too many tries. Wait a few minutes, then try again.",
  network: "Could not reach OnBeat. Check your connection and try again.",
} as const;

/**
 * Only used when the deployment sets ACCESS_CODE (a pilot). The pages load as usual; when the server says
 * a code is needed (the page cookie, or any API answer 401 `access_code`), this full-screen card asks for it
 * and the app behind it is made inert. Emergency stays on the card: it speaks with the device's voice and
 * calls the local number, and needs no API. With no code set this renders its children and does nothing else.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const [needed, setNeeded] = useState(false);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<keyof typeof MESSAGES | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (gateCookieSet()) queueMicrotask(() => setNeeded(true));
    // Any API call that answers 401 access_code (the code changed, or an old session) raises the card.
    const original = window.fetch;
    const wrapped: typeof fetch = async (input, init) => {
      const res = await original.call(window, input, init);
      if (res.status === 401 && isOwnApi(input)) {
        void res
          .clone()
          .json()
          .then((body: { error?: unknown } | null) => {
            if (body?.error === "access_code") setNeeded(true);
          })
          .catch(() => {});
      }
      return res;
    };
    window.fetch = wrapped;
    return () => {
      if (window.fetch === wrapped) window.fetch = original;
    };
  }, []);

  useEffect(() => {
    if (needed) input.current?.focus();
  }, [needed]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!code.trim()) {
      setProblem("empty");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      if (res.ok) {
        // A fresh start with the new session: every screen asks the server again.
        window.location.reload();
        return;
      }
      setProblem(res.status === 429 ? "rate_limited" : "wrong_code");
    } catch {
      setProblem("network");
    }
    setBusy(false);
    input.current?.focus();
  }

  return (
    <>
      <div className="contents" inert={needed} aria-hidden={needed || undefined}>
        {children}
      </div>
      {needed && (
        <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 overflow-y-auto bg-ground p-4">
          <div className="mx-auto flex w-full max-w-xl flex-col gap-5 rounded-card border border-edge bg-surface p-5 shadow-tray sm:p-8">
            <h1 id={titleId} className="text-title font-bold">
              Enter your access code
            </h1>
            <p className="text-body">The team gave you a code for this trial. You only need it once on this device.</p>
            <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
              <label htmlFor={`${titleId}-code`} className={fieldLabel}>
                Access code
              </label>
              <input
                ref={input}
                id={`${titleId}-code`}
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                aria-invalid={problem === "wrong_code" || problem === "empty" || undefined}
                aria-describedby={problem ? errorId : undefined}
                className={`${textField} aria-invalid:border-danger`}
              />
              {problem && (
                <p id={errorId} role="alert" className="flex items-start gap-2 text-body font-bold text-danger">
                  <WarningCircle aria-hidden="true" size={24} weight="bold" className="mt-0.5 shrink-0" />
                  {MESSAGES[problem]}
                </p>
              )}
              <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
                Continue
              </button>
            </form>
            <section aria-label="Emergency" className="flex flex-col gap-2">
              <h2 className="text-section font-bold">Emergency</h2>
              <EmergencyFallback autoFocus={false} />
            </section>
          </div>
        </div>
      )}
    </>
  );
}
