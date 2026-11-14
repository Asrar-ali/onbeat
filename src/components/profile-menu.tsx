"use client";

import {
  ArrowsClockwise,
  CaretDown,
  ChatCircleDots,
  ChartBar,
  ClockCounterClockwise,
  DownloadSimple,
  Flask,
  GearSix,
  Lightbulb,
  List,
  Notebook,
  PencilSimple,
  Play,
  Scroll,
  SpeakerHigh,
  Trash,
  UploadSimple,
  UserCircle,
  UserPlus,
  UserSwitch,
} from "@phosphor-icons/react";
import { forwardRef, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { getStudy, subscribeStudy } from "@/harness/research/study";
import { getStudyConfig } from "@/harness/research/study-config";
import { NAME_MAX, type ProfileInfo } from "@/lib/profiles/registry";
import type { MenuAction } from "./more-menu";
import { Sheet } from "./sheet";
import { showSettingsSection } from "./settings-sections";
import { dangerButton, dangerQuietButton, fieldLabel, primaryButton, secondaryButton, textField } from "./ui";

interface Props {
  profiles: ProfileInfo[];
  activeId: string | null;
  /** Set while a demo is open. */
  demoName: string | null;
  onSwitch: (id: string) => void;
  onNotes: () => void;
  /** The open profile's voice, shown on its menu item. */
  voiceLabel?: string;
  onVoice?: () => void;
  onNew: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onDemo: () => void;
  /** Suggested notes waiting for review. */
  suggestionCount?: number;
  onSuggestions?: () => void;
  /** Opens Settings at the Research study section. The row shows only when a study can be joined or the person is in one. */
  onResearch?: () => void;
  /** Opens the scripts: things to say, prepared on a good day. */
  onScripts?: () => void;
  /** Your record: what you said and what you let OnBeat do. */
  onRecord?: () => void;
  /** Session summary: numbers about each session, to print or save for a clinician. */
  onSummary?: () => void;
  /** Phones: the toggle shows ☰ only (its name stays the profile's) and the menu rises from the bottom as a sheet. */
  compact?: boolean;
  /** Phones: Settings lives in this menu instead of behind a gear. */
  onSettings?: () => void;
  /** Phones: the entries that sit under "More" in a wider bar (Ask, Read a letter, Share) live at the top of this menu. */
  extras?: MenuAction[];
  /** Something going on that the menu’s button should say in its name and show (sharing on their phone). */
  note?: string;
  /** Phones: New conversation lives in this menu, asked about first. Left out when there is nothing to clear. */
  onNewConversation?: () => void;
}

/** A row of a grouped list: 56 px tall, an icon, its name, and an optional caption at the right. */
const row =
  "relative flex min-h-14 w-full items-center gap-3 border-b border-edge bg-raised px-4 text-left text-body font-bold first:rounded-t-card last:rounded-b-card last:border-b-0 hover:bg-ground active:bg-ground disabled:opacity-60";

const Row = forwardRef<HTMLButtonElement, { icon: ReactNode; caption?: string; captionId?: string; danger?: boolean; children: ReactNode } & Omit<ComponentProps<"button">, "children">>(function Row(
  { icon, caption, captionId, danger, children, ...rest },
  ref,
) {
  return (
    <button ref={ref} type="button" {...rest} className={`${row} ${danger ? "text-danger" : ""}`}>
      <span aria-hidden="true" className="grid shrink-0 place-items-center">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        {children}
        {caption && (
          <span id={captionId} className="text-label font-medium text-muted">
            {caption}
          </span>
        )}
      </span>
    </button>
  );
});

/** One titled group of rows. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-2">
      <h3 aria-hidden="true" className="px-1 text-label font-bold text-muted">
        {title}
      </h3>
      <div className="flex flex-col rounded-card border border-edge">{children}</div>
    </div>
  );
}

/** In em, so the icons grow with the text at a large size. */
const ICON = "1.4em";
/** The entries that are about getting help; the rest of the shortcuts are about talking. */
const HELP_IDS = new Set(["ask", "read"]);

export function ProfileMenu(props: Props) {
  const { profiles, activeId, demoName } = props;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "rename" | "delete" | "clear">("list");
  const [draftName, setDraftName] = useState("");
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const active = profiles.find((p) => p.id === activeId) ?? null;
  const others = profiles.filter((p) => p.id !== activeId || demoName);
  const label = demoName ? `Demo: ${demoName}` : (active?.name ?? "Profiles");
  const count = props.suggestionCount ?? 0;
  const helpExtras = (props.extras ?? []).filter((a) => HELP_IDS.has(a.id));
  const talkExtras = (props.extras ?? []).filter((a) => !HELP_IDS.has(a.id));
  // The Research row is for a person who can join a study (the lab has set it up) or is already in one.
  const inStudy = useSyncExternalStore(subscribeStudy, () => getStudy() !== null, () => false);
  const showResearch = Boolean(props.onResearch) && (inStudy || getStudyConfig() !== null);
  // Named in full here: a visually hidden span next to the name gets a stray space before its comma in Chromium.
  const toggleName = [count > 0 ? `${count} suggested ${count === 1 ? "note" : "notes"}` : null, props.note ?? null].filter(Boolean).join(", ");
  const ariaLabel = toggleName ? `${label}, ${toggleName}` : undefined;

  // Going back from a step puts focus on the button that opened it.
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const backFrom = useRef<"rename" | "delete" | "clear" | null>(null);
  useEffect(() => {
    if (mode !== "list" || backFrom.current === null) return;
    ({ rename: renameButton, delete: deleteButton, clear: clearButton })[backFrom.current].current?.focus();
    backFrom.current = null;
  }, [mode]);
  const back = () => {
    if (mode === "list") return;
    backFrom.current = mode;
    setMode("list");
  };

  const close = (refocus = true) => {
    setOpen(false);
    setMode("list");
    if (refocus) toggleRef.current?.focus();
  };
  const act = (action: () => void) => {
    close();
    action();
  };

  // Clicking elsewhere closes the panel, as with any menu that isn't modal.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      setMode("list");
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className="relative min-w-0 max-w-full"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          if (mode === "list") close();
          else back();
        }
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        // A switch hears "Menu", not the person's name.
        data-scan-label="Menu"
        data-scan-menu-button=""
        onClick={() => (open ? close(false) : setOpen(true))}
        className={`flex min-h-12 max-w-full items-center gap-2 rounded-full border-2 ${props.note ? "border-ink" : "border-edge"} bg-raised px-4 text-label font-bold shadow-lift transition-[border-color] duration-150 hover:border-ink sm:max-w-[16rem] sm:text-body ${props.compact ? "min-w-12 justify-center px-3" : ""}`}
      >
        {props.compact ? <List aria-hidden="true" size="1.4em" className="shrink-0" /> : <UserCircle aria-hidden="true" size="1.4em" className="shrink-0" />}
        <span className={props.compact ? "max-w-[6.5rem] truncate max-[22.5rem]:max-w-[4.5rem]" : "truncate"}>{label}</span>
        {count > 0 && (
          <span aria-hidden="true" className="shrink-0 rounded-full border-2 border-ink bg-ink px-2 text-label text-surface">
            {count}
          </span>
        )}
        {!props.compact && <CaretDown aria-hidden="true" size={18} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />}
      </button>
      {props.compact ? (
        <Sheet
          open={open}
          onClose={() => {
            setOpen(false);
            setMode("list");
          }}
          title={mode === "rename" ? "Rename profile" : mode === "delete" ? "Delete profile" : mode === "clear" ? "New conversation" : label}
          closeLabel="Close menu"
          closeScansLast
        >
          <div
            id={`${id}-panel`}
            className={`flex flex-col gap-3 ${mode === "list" ? "" : "min-h-64"}`}
            onKeyDown={(e) => {
              // Escape in a step goes back to the list, before the sheet sees it and closes.
              if (e.key !== "Escape" || mode === "list") return;
              e.preventDefault();
              e.stopPropagation();
              back();
            }}
          >
            {panel()}
          </div>
        </Sheet>
      ) : (
        open && (
          <div
            id={`${id}-panel`}
            data-scan-menu=""
            className="absolute top-full right-0 z-20 mt-2 flex popover-scroll w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 rounded-card border border-edge bg-surface p-4 shadow-tray"
          >
            {panel()}
            {/* Last in the scan: a switch can always leave the menu. */}
            <button type="button" onClick={() => close()} className={secondaryButton}>
              Close menu
            </button>
          </div>
        )
      )}
    </div>
  );

  /** The menu's contents: the list of actions, or the rename or delete step. */
  function panel() {
    return (
      <>
        {mode === "rename" && active ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draftName.trim()) return;
              props.onRename(draftName);
              close();
            }}
          >
            <label htmlFor={`${id}-name`} className={fieldLabel}>
              Profile name
            </label>
            <input
              id={`${id}-name`}
              type="text"
              maxLength={NAME_MAX}
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              autoFocus
              className={textField}
            />
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={!draftName.trim()} className={primaryButton}>
                Save
              </button>
              <button type="button" onClick={back} className={secondaryButton}>
                Cancel
              </button>
            </div>
          </form>
        ) : mode === "clear" && props.onNewConversation ? (
          <div className="flex flex-col gap-3">
            <p className="text-body font-bold">Clear this conversation? It&apos;s only kept in this tab for 15 minutes, in case the page reloads.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => act(props.onNewConversation!)} className={primaryButton}>
                Clear
              </button>
              <button type="button" onClick={back} autoFocus className={secondaryButton}>
                Cancel
              </button>
            </div>
          </div>
        ) : mode === "delete" && active ? (
          <div className="flex flex-col gap-3">
            <p className="text-body">
              Delete {active.name}? Their notes and phrases will be removed from this browser. This cannot be undone. Export first if you might want them back.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={back} autoFocus className={primaryButton}>
                Keep
              </button>
              <button type="button" onClick={() => act(props.onDelete)} className={dangerButton}>
                Delete {active.name}
              </button>
            </div>
          </div>
        ) : (
          <>
            {demoName && (
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => act(props.onNew)} className={primaryButton}>
                  Set up your own profile
                </button>
                <Group title="Demo">
                  <Row icon={<Play size={ICON} />} onClick={() => act(props.onDemo)}>
                    Try another demo
                  </Row>
                </Group>
              </div>
            )}
            {(helpExtras.length > 0 || (!demoName && active)) && (
              <Group title="Help me">
                {helpExtras.map((a) => (
                  <Row key={a.id} icon={a.icon} onClick={() => {
                      close(false);
                      a.onSelect();
                    }}>
                    {a.label}
                  </Row>
                ))}
                {!demoName && active && props.onScripts && (
                  <Row icon={<Scroll size={ICON} />} onClick={() => act(props.onScripts!)}>
                    Scripts
                  </Row>
                )}
                {!demoName && active && (
                  <Row icon={<ArrowsClockwise size={ICON} />} onClick={() => act(props.onDemo)}>
                    Try a demo
                  </Row>
                )}
              </Group>
            )}
            {(talkExtras.length > 0 || props.onNewConversation || (!demoName && active)) && (
              <Group title="Talk">
                {props.onNewConversation && (
                  <Row ref={clearButton} icon={<ChatCircleDots size={ICON} />} onClick={() => setMode("clear")}>
                    New conversation
                  </Row>
                )}
                {talkExtras.map((a) => (
                  <Row key={a.id} icon={a.icon} onClick={() => {
                      close(false);
                      a.onSelect();
                    }}>
                    {a.label}
                  </Row>
                ))}
                {!demoName && active && (
                  <>
                    <Row icon={<Notebook size={ICON} />} onClick={() => act(props.onNotes)}>
                      Your notes
                    </Row>
                    {props.onSuggestions && (
                      <Row icon={<Lightbulb size={ICON} />} onClick={() => act(props.onSuggestions!)}>
                        Suggested notes{count > 0 ? ` (${count})` : ""}
                      </Row>
                    )}
                    {props.onVoice && (
                      <Row icon={<SpeakerHigh size={ICON} />} caption={props.voiceLabel} aria-label={`Voice: ${props.voiceLabel}`} onClick={() => act(props.onVoice!)}>
                        Voice
                      </Row>
                    )}
                    {props.onRecord && (
                      <Row icon={<ClockCounterClockwise size={ICON} />} onClick={() => act(props.onRecord!)}>
                        Your record
                      </Row>
                    )}
                    {props.onSummary && (
                      <Row icon={<ChartBar size={ICON} />} onClick={() => act(props.onSummary!)}>
                        Session summary
                      </Row>
                    )}
                  </>
                )}
              </Group>
            )}
            {(props.onSettings || (!demoName && active && showResearch)) && (
              <Group title="Settings">
                {props.onSettings && (
                  <Row icon={<GearSix size={ICON} />} onClick={() => act(props.onSettings!)}>
                    Settings
                  </Row>
                )}
                {!demoName && active && showResearch && (
                  <Row
                    icon={<Flask size={ICON} />}
                    onClick={() => {
                      // The Research study part is inside Privacy and data, which opens with it.
                      showSettingsSection("privacy");
                      act(props.onResearch!);
                    }}
                  >
                    Research study
                  </Row>
                )}
              </Group>
            )}
            {(others.length > 0 || (!demoName && active)) && (
              <Group title="Profiles">
                {others.map((p) => (
                  <Row key={p.id} icon={<UserSwitch size={ICON} />} onClick={() => act(() => props.onSwitch(p.id))}>
                    Switch to {p.name}
                  </Row>
                ))}
                {!demoName && active && (
                  <>
                    <Row icon={<UserPlus size={ICON} />} onClick={() => act(props.onNew)}>
                      New profile
                    </Row>
                    <Row
                      ref={renameButton}
                      icon={<PencilSimple size={ICON} />}
                      onClick={() => {
                        setDraftName(active.name);
                        setMode("rename");
                      }}
                    >
                      Rename
                    </Row>
                    <Row
                      icon={<DownloadSimple size={ICON} />}
                      caption="Saves a file you can import later or on another device."
                      captionId={`${id}-export-hint`}
                      aria-label="Export this profile"
                      aria-describedby={`${id}-export-hint`}
                      onClick={() => act(props.onExport)}
                    >
                      Export this profile
                    </Row>
                    <label htmlFor={`${id}-import`} className={`${row} cursor-pointer has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cue`}>
                      <UploadSimple aria-hidden="true" size={ICON} className="shrink-0" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        Import a profile
                        <span className="text-label font-medium text-muted">Opens a file you saved with Export.</span>
                      </span>
                      <input
                        id={`${id}-import`}
                        type="file"
                        accept=".json,application/json"
                        aria-label="Import a profile"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          close();
                          props.onImport(file);
                        }}
                        className="absolute inset-0 size-full cursor-pointer opacity-0"
                      />
                    </label>
                  </>
                )}
              </Group>
            )}
            {!demoName && active && (
              <button ref={deleteButton} type="button" onClick={() => setMode("delete")} className={`${dangerQuietButton} flex items-center justify-center gap-2`}>
                <Trash aria-hidden="true" size={ICON} />
                Delete this profile
              </button>
            )}
          </>
        )}
      </>
    );
  }
}
