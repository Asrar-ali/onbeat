"use client";

import { EyeSlash, MapPin, Stethoscope, User } from "@phosphor-icons/react";
import { useState } from "react";
import { packById } from "@/harness/packs/packs";
import type { Note } from "@/lib/types";
import { PackSelect } from "./pack-picker";
import { OFF_THE_RECORD_HINT, OFF_THE_RECORD_ON } from "./privacy-copy";
import { Sheet } from "./sheet";
import { primaryButton } from "./ui";

interface Props {
  places: Note[];
  people: Note[];
  placeId?: string;
  partnerId?: string;
  onChange: (placeId?: string, partnerId?: string) => void;
  /** For this page only: nothing is queued for suggested notes and Clearer captions are off. */
  offTheRecord: boolean;
  onOffTheRecord: (on: boolean) => void;
  /** The situation pack picked (see src/harness/packs), and what picks it. Without onPack there is no picker. */
  packId?: string;
  onPack?: (id: string | undefined) => void;
}

const nameOf = (n: Note) => n.entities[0] ?? n.text;
const chip = "min-h-12 w-full min-w-0 max-w-[20rem] truncate rounded-full border-2 border-edge bg-raised pr-3 pl-10 text-body font-semibold text-ink shadow-lift";
const field = "min-h-12 w-full rounded-control border-2 border-muted bg-raised px-3 text-body text-ink";

function PlaceSelect({ places, placeId, partnerId, onChange, className }: Props & { className: string }) {
  return (
    <select className={className} value={placeId ?? ""} onChange={(e) => onChange(e.target.value || undefined, partnerId)}>
      <option value="">No place set</option>
      {places.map((p) => (
        <option key={p.id} value={p.id}>
          {nameOf(p)}
        </option>
      ))}
    </select>
  );
}

function PersonSelect({ people, placeId, partnerId, onChange, className }: Props & { className: string }) {
  return (
    <select className={className} value={partnerId ?? ""} onChange={(e) => onChange(placeId, e.target.value || undefined)}>
      <option value="">Someone new</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {nameOf(p)}
        </option>
      ))}
    </select>
  );
}

/**
 * The situation (doctor, pharmacy, ...) as a chip that is an icon until one is picked, then the icon and its name
 * (the icon alone when `compact`, in a gutter too narrow for the name; it is filled once one is picked, and its title names it).
 * The select itself is laid over it, unseen, so a tap, a key or a switch all work as on any select.
 */
export function SituationChip({ packId, onPack, compact = false }: { packId?: string; onPack: (id: string | undefined) => void; compact?: boolean }) {
  const label = packById(packId)?.label;
  return (
    <div title={label ? `Situation: ${label}` : "Situation"} className="relative flex shrink-0 items-center rounded-full has-[select:focus-visible]:outline-[3px] has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-cue">
      <div
        aria-hidden="true"
        className={`pointer-events-none flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full border-2 px-3 text-body font-semibold shadow-lift ${
          label ? "border-ink bg-ink text-ground" : "border-edge bg-raised text-ink"
        }`}
      >
        <Stethoscope size={22} />
        {label && !compact && <span className="max-w-[8rem] truncate">{label}</span>}
      </div>
      <PackSelect value={packId} onChange={onPack} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </div>
  );
}

/** Wide screens: the place and the person as two chips in the top bar, then the Off the record switch (an icon). */
export function ContextChips(props: Props) {
  return (
    // One row that gives way before the bar wraps (Stop appears, a long name): the chips shrink and cut a name short.
    <div className="flex min-w-0 items-center gap-2">
      <label className="relative flex min-w-0 items-center">
        <span className="sr-only">Place</span>
        <MapPin aria-hidden="true" size={20} className="pointer-events-none absolute left-3.5 text-muted" />
        <PlaceSelect {...props} className={chip} />
      </label>
      <label className="relative flex min-w-0 items-center">
        <span className="sr-only">Talking with</span>
        <User aria-hidden="true" size={20} className="pointer-events-none absolute left-3.5 text-muted" />
        <PersonSelect {...props} className={chip} />
      </label>
      {props.onPack && <SituationChip packId={props.packId} onPack={props.onPack} />}
      {/* An icon, so the top bar stays one row; while it is on, OffTheRecordStrip says so in words. */}
      <button
        type="button"
        aria-pressed={props.offTheRecord}
        aria-label="Off the record"
        title="Off the record"
        aria-describedby="off-the-record-hint"
        onClick={() => props.onOffTheRecord(!props.offTheRecord)}
        className={`grid size-12 shrink-0 place-items-center rounded-full border-2 shadow-lift transition-[border-color] duration-150 ${
          props.offTheRecord ? "border-ink bg-ink text-ground" : "border-edge bg-raised text-ink hover:border-ink"
        }`}
      >
        <EyeSlash aria-hidden="true" size={22} weight={props.offTheRecord ? "fill" : "regular"} />
      </button>
      <span id="off-the-record-hint" className="sr-only">
        {OFF_THE_RECORD_HINT}
      </span>
    </div>
  );
}

/** Under the top bar on wide screens while the conversation is off the record. Phones show the same line under their chip. */
export function OffTheRecordStrip() {
  return (
    <p className="mx-auto flex w-full max-w-[90rem] items-center gap-2 px-4 pb-3 text-label font-bold lg:px-8">
      <EyeSlash aria-hidden="true" size={20} weight="fill" className="shrink-0" />
      {OFF_THE_RECORD_ON}
    </p>
  );
}

/** Phones: one chip naming both, which opens a sheet to change them. */
export function ContextButton(props: Props) {
  const [open, setOpen] = useState(false);
  const place = props.places.find((p) => p.id === props.placeId);
  const person = props.people.find((p) => p.id === props.partnerId);
  const placeName = place ? nameOf(place) : "No place set";
  const personName = person ? nameOf(person) : "Someone new";
  const packLabel = packById(props.packId)?.label;
  return (
    <>
      <button
        type="button"
        aria-label={`Where and who: ${placeName}, ${personName}${packLabel ? `, ${packLabel}` : ""}${props.offTheRecord ? ", off the record" : ""}`}
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-x-3 rounded-control border-2 border-edge bg-raised px-3 py-2 text-left text-label font-semibold shadow-lift sm:px-4 sm:text-body"
      >
        {/* Each name takes the room it needs and, when the row is short of it, wraps to a second line: never cut to "N...". */}
        <span className="flex min-w-0 items-start gap-1.5">
          <MapPin aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
          <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{placeName}</span>
        </span>
        <span className="flex min-w-0 items-start gap-1.5">
          <User aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
          <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{personName}</span>
        </span>
        {packLabel && (
          <span className="flex min-w-0 items-start gap-1.5">
            <Stethoscope aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
            <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{packLabel}</span>
          </span>
        )}
      </button>
      {props.offTheRecord && (
        <p className="mt-2 flex items-center gap-2 text-label font-bold">
          <EyeSlash aria-hidden="true" size={20} weight="fill" className="shrink-0" />
          {OFF_THE_RECORD_ON}
        </p>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Where and who" closeLabel="Close where and who">
        <label className="flex flex-col gap-1 text-label text-muted">
          Place
          <PlaceSelect {...props} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-label text-muted">
          Talking with
          <PersonSelect {...props} className={field} />
        </label>
        {props.onPack && (
          <div className="flex flex-col gap-1 text-label text-muted">
            <span aria-hidden="true">Situation</span>
            <PackSelect value={props.packId} onChange={props.onPack} className={field} />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
            <input
              type="checkbox"
              checked={props.offTheRecord}
              onChange={(e) => props.onOffTheRecord(e.target.checked)}
              aria-describedby="off-the-record-sheet-hint"
              className="size-6 shrink-0 accent-ink"
            />
            Off the record
          </label>
          <p id="off-the-record-sheet-hint" className="text-label text-muted">
            {OFF_THE_RECORD_HINT}
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className={primaryButton}>
          Done
        </button>
      </Sheet>
    </>
  );
}

