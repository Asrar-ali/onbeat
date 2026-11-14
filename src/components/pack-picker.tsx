"use client";

import { PACKS, packById } from "@/harness/packs/packs";
import { Selectable } from "@/harness/input/selectable";

/**
 * Picks the situation the person is in (doctor, physio, pharmacy, front desk, café), or none. The
 * pack changes how replies are made and which phrases are offered; it is never a fact about the person.
 */
export function PackSelect({ value, onChange, className }: { value: string | undefined; onChange: (id: string | undefined) => void; className: string }) {
  return (
    <select aria-label="Situation" className={className} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">No situation</option>
      {PACKS.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
}

/** The pack's one-tap phrases. They are fixed lines with nothing about the person in them. */
export function PackPhrases({ packId, onSpeak }: { packId: string | undefined; onSpeak: (text: string) => void }) {
  const pack = packById(packId);
  if (!pack) return null;
  return (
    <div role="group" aria-label={`Phrases for ${pack.label}`} className="tray-extras flex flex-wrap items-center gap-3">
      <span aria-hidden="true" className="text-label text-muted">
        {pack.label}
      </span>
      {pack.phrases.map((text, i) => (
        <Selectable
          key={text}
          group="floor"
          order={20 + i}
          onSelect={() => onSpeak(text)}
          className="min-h-12 rounded-full border-2 border-edge-strong bg-raised px-5 text-left text-body font-bold shadow-lift transition-[border-color] duration-150 hover:border-ink active:translate-y-px"
        >
          {text}
        </Selectable>
      ))}
    </div>
  );
}
