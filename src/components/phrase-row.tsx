import { PictureCue } from "@/lib/pictures/picture-cue";
import type { Phrase } from "@/lib/types";
import { chip, chipGap } from "./chip";

/** A phrase this long is a few lines, so it is a rounded box (at most two lines shown) rather than a long pill. */
const LONG_PHRASE = 28;

/** Quick phrases for who the user is talking with or where, one tap to say. */
export function PhraseRow({ phrases, onSpeak }: { phrases: Phrase[]; onSpeak: (text: string) => void }) {
  if (phrases.length === 0) return null;
  return (
    <div role="group" aria-labelledby="phrases-label" className={`tray-extras phrase-row flex flex-wrap items-center ${chipGap}`}>
      <span className="text-label text-muted">
        <span id="phrases-label">Your phrases</span>
        <span aria-hidden="true" className="phrase-count"> ({phrases.length})</span>
      </span>
      {phrases.map((p) => (
        <button key={p.id} type="button" onClick={() => onSpeak(p.text)} className={`${chip} text-left ${p.text.length > LONG_PHRASE ? "rounded-control! py-2" : ""}`}>
          <span className="line-clamp-2 [overflow-wrap:anywhere]">
            <PictureCue text={p.text} line className="mr-2 inline-block" />
            {p.text}
          </span>
        </button>
      ))}
    </div>
  );
}
