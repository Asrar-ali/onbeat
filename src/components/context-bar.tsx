"use client";

import { CaretDown, EyeSlash, MapPin, Stethoscope, User } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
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
const nameOfPlace = (p: Props) => {
  const place = p.places.find((x) => x.id === p.placeId);
  return place ? nameOf(place) : "Add a place";
};
const nameOfPerson = (p: Props) => {
  const person = p.people.find((x) => x.id === p.partnerId);
  return person ? nameOf(person) : "Who are you with?";
};
const field = "min-h-12 w-full rounded-control border-2 border-muted bg-raised px-3 text-body text-ink";

/** A name this long needs two lines of the chip's full width: the chip then keeps it (the chips wrap onto a second row of the bar) instead of shrinking until the name is cut. */
const LONG_NAME = 16;

/**
 * A place or person chip in the wide top bar. A select cannot wrap its text, so the name is drawn as text (at most two lines,
 * never cut to "N...") and the real select is laid over it, unseen: a tap, a key or a switch all work as on any select.
 * The full name is in the chip's title and in the select's own name.
 */

function ChipSelect({ label, name, long, icon, children }: { label: string; name: string; long: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <label
      title={`${label}: ${name}`}
      className={`relative flex max-w-chip items-center rounded-full has-[select:focus-visible]:outline-[3px] has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-cue ${long ? "shrink-0" : "min-w-0"}`}
    >
      <span aria-hidden="true" className="pointer-events-none flex min-h-12 w-full min-w-0 items-center gap-2 rounded-full border-2 border-edge-strong bg-raised px-3 text-label font-bold text-ink shadow-lift">
        <span className="shrink-0 text-muted">{icon}</span>
        <span data-chip-name className="line-clamp-2 min-w-min flex-1 leading-5 [overflow-wrap:break-word]">
          {name}
        </span>
        <CaretDown size={16} className="shrink-0 text-muted" />
      </span>
      {children}
    </label>
  );
}

const overSelect = "absolute inset-0 size-full cursor-pointer opacity-0";

function PlaceSelect({ places, placeId, partnerId, onChange, className, ariaLabel }: Props & { className: string; ariaLabel?: string }) {
  return (
    <select aria-label={ariaLabel} className={className} value={placeId ?? ""} onChange={(e) => onChange(e.target.value || undefined, partnerId)}>
      <option value="">Add a place</option>
      {places.map((p) => (
        <option key={p.id} value={p.id}>
          {nameOf(p)}
        </option>
      ))}
    </select>
  );
}

function PersonSelect({ people, placeId, partnerId, onChange, className, ariaLabel }: Props & { className: string; ariaLabel?: string }) {
  return (
    <select aria-label={ariaLabel} className={className} value={partnerId ?? ""} onChange={(e) => onChange(placeId, e.target.value || undefined)}>
      <option value="">Who are you with?</option>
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
export function SituationChip({ packId, onPack, compact = false, stacked = false }: { packId?: string; onPack: (id: string | undefined) => void; compact?: boolean; stacked?: boolean }) {
  const label = packById(packId)?.label;
  return (
    // Alone in the side gutter (compact) it is outside the top bar, so it is its own landmark.
    <div role={compact ? "region" : undefined} aria-label={compact ? "Context shortcuts" : undefined} title={label ? `Situation: ${label}` : "Situation"} className="relative flex shrink-0 items-center rounded-full has-[select:focus-visible]:outline-[3px] has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-cue">
      <div
        aria-hidden="true"
        className={`pointer-events-none flex items-center justify-center border-2 font-bold shadow-lift ${
          stacked ? "min-h-12 w-24 flex-col gap-0.5 rounded-card px-1 py-1.5 text-label leading-5" : "min-h-12 min-w-12 gap-2 rounded-full px-3 text-body"
        } ${label ? "border-ink bg-ink text-ground" : "border-edge-strong bg-raised text-ink"}`}
      >
        <Stethoscope size={22} />
        {stacked ? (
          <span className="max-w-full text-center [overflow-wrap:anywhere]">{label ?? "Situation"}</span>
        ) : (
          label && !compact && <span className="max-w-[8rem] truncate">{label}</span>
        )}
      </div>
      <PackSelect value={packId} onChange={onPack} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </div>
  );
}

/** Wide screens: the place and the person as two chips in the top bar, then the Off the record switch (an icon). */
export function ContextChips(props: Props) {
  // Only a name that was chosen counts: the words shown when nothing is chosen ("Who are you with?") are not a long name.
  const placeLong = props.places.some((p) => p.id === props.placeId) && nameOfPlace(props).length > LONG_NAME;
  const personLong = props.people.some((p) => p.id === props.partnerId) && nameOfPerson(props).length > LONG_NAME;
  return (
    // One row that gives way before the bar wraps (Stop appears, a long name): the chips shrink and cut a name short.
    <div className={`flex min-w-0 items-center gap-2 ${placeLong || personLong ? "flex-wrap" : ""}`}>
      <ChipSelect label="Place" name={nameOfPlace(props)} long={placeLong} icon={<MapPin aria-hidden="true" size={20} />}>
        <PlaceSelect {...props} className={overSelect} ariaLabel="Place" />
      </ChipSelect>
      <ChipSelect label="Talking with" name={nameOfPerson(props)} long={personLong} icon={<User aria-hidden="true" size={20} />}>
        <PersonSelect {...props} className={overSelect} ariaLabel="Talking with" />
      </ChipSelect>
      {props.onPack && <SituationChip packId={props.packId} onPack={props.onPack} />}
      {/* Icon and words: this bar is only shown where there is room (from 72rem), and a bare eye-slash is a guess. While it is on, OffTheRecordStrip says so too. */}
      <button
        type="button"
        aria-pressed={props.offTheRecord}
        aria-label="Off the record"
        title="Off the record"
        aria-describedby="off-the-record-hint"
        onClick={() => props.onOffTheRecord(!props.offTheRecord)}
        className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 px-3 text-label font-bold shadow-lift transition-[border-color] duration-150 ${
          props.offTheRecord ? "border-ink bg-ink text-ground" : "border-edge-strong bg-raised text-ink hover:border-ink"
        }`}
      >
        <EyeSlash aria-hidden="true" size={22} weight={props.offTheRecord ? "fill" : "regular"} />
        <span>Off the record</span>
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
  const placeName = nameOfPlace(props);
  const personName = nameOfPerson(props);
  const packLabel = packById(props.packId)?.label;
  // Nothing picked yet: one line, "Where and who", at every width (two empty prompts read as two buttons). Once something is picked its name shows.
  const blank = !props.places.some((x) => x.id === props.placeId) && !props.people.some((x) => x.id === props.partnerId);
  const nameSpan = blank ? "hidden" : "flex";
  return (
    <>
      <button
        type="button"
        aria-label={`Where and who: ${placeName}, ${personName}${packLabel ? `, ${packLabel}` : ""}${props.offTheRecord ? ", off the record" : ""}`}
        onClick={() => setOpen(true)}
        className="relative flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-control border-2 border-edge-strong bg-raised px-3 py-2 pr-[34px] [html[data-large-text]_&]:pr-2 text-left text-label font-bold shadow-lift sm:px-4 sm:text-body [html[data-large-text]_&]:px-2"
      >
        {/* Each name takes the room it needs and, when the row is short of it, wraps to a second line: never cut to "N...". */}
        <span className={`${nameSpan} max-w-full items-start gap-1.5 [html[data-tight]_&]:hidden`}>
          <MapPin aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
          <span className="line-clamp-2 min-w-min [overflow-wrap:break-word]">{placeName}</span>
        </span>
        <span className={`${nameSpan} max-w-full items-start gap-1.5 [html[data-tight]_&]:hidden`}>
          <User aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
          <span className="line-clamp-2 min-w-min [overflow-wrap:break-word]">{personName}</span>
        </span>
        {/* On a short screen (or with larger text) the two names give way to one short line, so the bar stays at one row of height and the replies keep the room. The sheet, and this button's name, still say who and where. */}
        <span className={`${blank ? "flex" : "hidden"} items-center gap-2 pr-5 [html[data-large-text]_&]:pr-0 whitespace-nowrap [html[data-large-text]_&]:whitespace-normal [html[data-tight]_&]:flex`}>
          <MapPin aria-hidden="true" size={20} className="shrink-0 text-muted max-[24rem]:hidden [html[data-xlarge-text]_&]:hidden" />
          <span>Where and who</span>
        </span>
        {/* One control that opens a sheet, not two buttons: the caret says so. */}
        <CaretDown aria-hidden="true" size={16} className="absolute top-1/2 right-[10px] -translate-y-1/2 text-muted [html[data-large-text]_&]:hidden" />
        {packLabel && (
          <span className="flex max-w-full items-start gap-1.5 [html[data-tight]_&]:hidden">
            <Stethoscope aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-muted" />
            <span className="line-clamp-2 min-w-min [overflow-wrap:break-word]">{packLabel}</span>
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

