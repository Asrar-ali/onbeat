"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { ClockCounterClockwise, FileText, QrCode, Sparkle, UsersThree } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import { personas, type Persona } from "@/data/personas";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { useEmergencyCard } from "@/harness/emergency/use-emergency";
import { packById } from "@/harness/packs/packs";
import { forgetAgentSession } from "@/harness/client/forget-session";
import { ScanProvider } from "@/harness/input/use-scanning";
import { saveAbility } from "@/harness/ability/store";
import { usePartnerRoom } from "@/harness/partner/use-partner-room";
import type { AbilityProfile } from "@/harness/ability/types";
import { useAbilityState } from "@/harness/ability/use-ability-state";
import { useStudyCapacityLog } from "@/harness/research/use-study-capacity-log";
import { conversationReducer, initialConversation, lastPlayedLine } from "@/lib/conversation/reducer";
import { clearGaps, GapTimer, loadGaps, saveGap } from "@/lib/conversation/response-gap";
import { clearSession } from "@/lib/conversation/restore";
import { useSessionRestore } from "@/lib/conversation/use-session-restore";
import { NO_INTERNET_NOTICE, useOnline } from "@/lib/conversation/use-online";
import { ledgerHow, useSpokenLedger } from "@/lib/conversation/use-ledger";
import { appendLedgerEvent } from "@/harness/ledger/events";
import { useReplyShortcuts } from "@/lib/conversation/use-shortcuts";
import { focusWhenPresent } from "@/lib/focus-when-present";
import { trace } from "@/lib/perf/trace";
import { GUTTER, useMedia, WIDE } from "@/lib/use-media";
import { useTightScreen } from "@/lib/use-tight-screen";
import { useStableTargets } from "@/lib/conversation/use-stable-targets";
import { repliesPausedNotice } from "@/lib/limit-wording";
import { currentLine, OFFLINE_NOTICE, useSuggestions } from "@/lib/conversation/use-suggestions";
import { getBrowserHearing } from "@/lib/hearing/browser";
import type { Hearing, HearingStatus } from "@/lib/hearing/engine";
import { en } from "@/lib/language-packs/en";
import { ShownReplies } from "@/lib/metrics/classify";
import { logEvent, metricsActive } from "@/lib/metrics/log";
import { useMetricsSummary } from "@/lib/metrics/use-metrics";
import { PendingStore } from "@/lib/learning/pending";
import { clearQueues } from "@/lib/learning/queue";
import type { PendingSuggestion } from "@/lib/learning/types";
import { useLearningSession } from "@/lib/learning/use-learning";
import { getBrowserRegistry, openDemoMemory, openProfileMemory } from "@/lib/memory/browser";
import type { MemoryStore } from "@/lib/memory/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { buildNote, type DraftNote } from "@/lib/profiles/notes";
import type { Script } from "@/harness/scripts/store";
import { ProfileRegistry, profileVoice } from "@/lib/profiles/registry";
import {
  cloudCaptionsActive,
  confirmPrivacyChoices,
  getServerSettings,
  getSettings,
  learningTold,
  markLearningTold,
  setAutoHold,
  setBuzz,
  buzzNow,
  setCaptionSize,
  setCloudCaptions,
  setDigitKeys,
  setFloorTone,
  setJoinLines,
  applyPicturesDefault,
  setLearning,
  setMetricsLog,
  setOffTheRecord,
  setTheme,
  subscribeSettings,
} from "@/lib/settings";
import { SuggestClient } from "@/lib/suggest/client";
import { guardReactions } from "@/lib/suggest/guard";
import type { Note, Phrase, Reply } from "@/lib/types";
import { warmLanguageModel } from "@/lib/llm-warm";
import { getBrowserVoice, noteVoiceActivity, setCurrentVoice, setHearingOn } from "@/lib/voice/browser";
import { describeVoice, engineOf, speakVoice, speedValue, type VoiceChoice } from "@/lib/voice/choices";
import type { VoiceEngine, VoiceMode } from "@/lib/voice/engine";
import type { VoiceSource } from "@/lib/voice/messages";
import type { AgentHostState } from "./ask/agent-host";
import { HandoffBanner } from "./ask/handoff-banner";
import { subscribeSpeechStarted } from "@/harness/input/sound-state";
import { OpeningAsk } from "./ask/opening-ask";
import { ScanRegion } from "@/harness/input/selectable";
import { StopButton } from "./ask/stop-button";
import { AnnouncerProvider, useAnnounce } from "./announcer";
import { Composer } from "./composer";
import { usePredict } from "@/lib/predict/use-predict";
import { usePredictOn } from "@/lib/predict/setting";
import { ContextButton, ContextChips, OffTheRecordStrip, SituationChip } from "./context-bar";
import { DemoChip, DemoStrip, useIsLargeText } from "./demo-chip";
import { ConversationHistory, EARLIER_LABEL } from "./conversation-history";
import { EmergencyButton } from "./emergency-card";
import { EnergyCheckIn } from "./energy-check-in";
import { FloorBar, holdLine, useAutoHold } from "./floor-bar";
import { importedNotice, Notice } from "./notice-banner";
import { PackPhrases } from "./pack-picker";
import { cloudCaptionsLabel, OFF_THE_RECORD_ON, voiceMaker } from "./privacy-copy";
import { useStandInVoice } from "@/lib/voice/stand-in";
import { useCaptionService } from "@/lib/hearing/caption-service";
import { PrivacySheet, type PrivacyChoices } from "./privacy-sheet";
import { KeywordsComposer, useWordsOpen, WordsToggle } from "./keywords-composer";
import { ListenControl } from "./listen-control";
import { MoreMenu, type MenuAction } from "./more-menu";
import { PartnerShareSheet, SharingBar, SHARE_LABEL, SHARING_LABEL } from "./partner-share";
import { ProfileMenu } from "./profile-menu";
import { ProfilePicker } from "./profile-picker";
import { ProfileSetup } from "./profile-setup";
import { PhraseRow } from "./phrase-row";
import { ReactionBar } from "./reaction-bar";
import { HeldCue } from "./held-cue";
import { ReplyList } from "./reply-list";
import { SettingsButton, SettingsDrawer } from "./settings-drawer";
import { useEverTrue } from "@/lib/use-ever-true";
import { VoiceScreen } from "./voice-picker";
import { TheySaidButton, TheySaidForm } from "./they-said";
import { Thread } from "./thread";
import { TopBar } from "./top-bar";
import { ErrorBoundary } from "./error-boundary";
// Scripts are said with no network and must be there at once, so they are in the first page.
import { ScriptEditor } from "./scripts/script-editor";
import { ScriptRunner } from "./scripts/script-runner";
import { Tray, TrayComposer } from "./tray";
import { VoiceStatus } from "./voice-status";

// Loaded when the first suggestion is shown, not with the first page.
const PredictionStrip = dynamic(() => import("./prediction-strip").then((m) => m.PredictionStrip), { ssr: false });

// Ask OnBeat is only loaded when someone opens it, so it adds nothing to a first visit.
const AgentHost = dynamic(() => import("./ask/agent-host").then((m) => m.AgentHost), { ssr: false });
const AskScreen = dynamic(() => import("./ask/ask-screen").then((m) => m.AskScreen), { ssr: false });
const LedgerView = dynamic(() => import("./ask/ledger-view").then((m) => m.LedgerView), { ssr: false });
const SessionSummaryView = dynamic(() => import("./summary/session-summary").then((m) => m.SessionSummaryView), { ssr: false });
// Only needed when someone exports or imports a profile: fetched then, so its schema library is not in the first page.
const loadTransfer = () => import("@/lib/profiles/transfer");
/** Export and import load when first used; with no network before that, say so instead of doing nothing. */
const TRANSFER_UNAVAILABLE = "Export and import need the internet the first time. Connect and try again.";

// Screens behind a menu: fetched when first opened (or once the app has been idle, see lazy-screens.ts), not with the first page.
const ReadFillScreen = dynamic(() => import("./read-fill/read-fill-screen").then((m) => m.ReadFillScreen), { ssr: false });
const NotesEditor = dynamic(() => import("./notes-editor").then((m) => m.NotesEditor), { ssr: false });
const SuggestedNotes = dynamic(() => import("./suggested-notes").then((m) => m.SuggestedNotes), { ssr: false });
const ShowToPartner = dynamic(() => import("./show-to-partner").then((m) => m.ShowToPartner), { ssr: false });

const subscribeNever = () => () => {};
// A round icon until 90rem, where there is room for its name: the top bar stays one row. The name is always there for a screen reader.
const askButton = "flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full border-2 border-ink bg-raised px-3 text-label font-bold shadow-lift min-[90rem]:px-4 sm:text-body";
const noVoice = (): VoiceEngine | null => null;
const noHearing = (): Hearing | null => null;

function isTextField(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/** Set while a demo is open, so a reload can say that the demo ended. */
const DEMO_RUNNING_KEY = "onbeat:demo-running";
const SWITCH_INTRO_KEY = "onbeat:switch-intro-seen";
const SWITCH_INTRO = "Switch scanning is on. The highlight moves by itself or with Next. Press your switch, or Select, to choose what is lit.";
/** What the person is told when a demo has ended: what happened, and how to have notes that stay. */
const demoEndedText = (name: string | undefined) =>
  name ? `The demo ended. Nothing in it was saved. Now using ${name}.` : "The demo ended. Nothing in it was saved. To keep your notes, make your own profile below.";

export function ConversationScreen() {
  return (
    <AnnouncerProvider>
      <Screen />
    </AnnouncerProvider>
  );
}

/** What fills the page. The conversation stays mounted underneath the others. */
type View = "loading" | "setup" | "demo-picker" | "notes" | "suggestions" | "voice" | "ask" | "record" | "summary" | "read-fill" | "scripts" | "conversation";

/** Offline, replies cannot be made; the banner says what to do instead (the reply list says it too). */
const REPLIES_PAUSED = "Suggestions are paused. You can still type or use your phrases.";
/** A phone on its side. */
const SIDE_BY_SIDE = "(min-width: 40rem) and (max-height: 30rem)";
const SAVE_FAILED = "Couldn't save. Your browser's storage may be full.";
/** The "won't be saved" notice is one line that hides itself after this long (UX-25). */
const UNSAVED_NOTICE_MS = 8000;
/** "Deleted Dana. Now using Sam." stays this long: long enough to read, and it can be closed. */
const PROFILE_NOTICE_MS = 6000;
const UNSAVED_NOTICE = "Profiles and notes won't be saved in this window.";
// Short and calm: it happens now and then on a slow connection, and nothing is wrong.
const VOICE_BACKUP = "Said in the backup voice this time.";
const VOICE_FALLBACK = "Said in this device's voice this time.";
const VOICE_BACKUP_USED_UP = "Said in the backup voice: your voice is used up for today.";
const VOICE_FALLBACK_USED_UP = "Said in your device's voice: your voice is used up for today.";

function Screen() {
  const announce = useAnnounce();
  const [registry, setRegistry] = useState<ProfileRegistry | null>(null);
  // The registry is mutable; this counter re-renders after it changes.
  const [profilesVersion, setProfilesVersion] = useState(0);
  const [view, setView] = useState<View>("loading");
  const [demo, setDemo] = useState<Persona | null>(null);
  const [memory, setMemory] = useState<MemoryStore | null>(null);
  /** Whose notes `memory` holds (a profile id, or demo:<id>); set in the same update as `memory`, so a saved conversation is never filed under another profile. */
  const [memoryOwner, setMemoryOwner] = useState<string | null>(null);
  const [notesVersion, setNotesVersion] = useState(0);
  const [voiceProgress, setVoiceProgress] = useState(0);
  /** On while a line waits for its clip in the chosen voice. */
  const [voiceWaiting, setVoiceWaiting] = useState(false);
  const [state, dispatch] = useReducer(conversationReducer, initialConversation);
  // Short for its text size (a small phone, a phone with the keyboard up, larger text): lets the layout give the replies the room.
  useTightScreen();
  const largeText = useIsLargeText();
  const wide = useMedia(WIDE);
  const online = useOnline();
  /** Room at each side of the conversation column: the emergency button and the situation sit there. */
  const gutter = useMedia(GUTTER);
  /** The top bar has room for the chips, Listen, Ask and More in its one row; narrower, Listen goes under it beside Where and who. */
  const roomy = gutter;
  /** A phone on its side (wide, but under 30rem tall): thread and tray sit side by side and the bar keeps to one row, so a reply is on screen. */
  const side = useMedia(SIDE_BY_SIDE, false);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-side", side);
    return () => root.removeAttribute("data-side");
  }, [side]);
  const [theySaidOpen, setTheySaidOpen] = useState(false);
  /** The sheet with every line of this conversation. */
  const [earlierOpen, setEarlierOpen] = useState(false);
  /** What changed after switching to another profile or deleting one, so the screen never changes without saying so. */
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  // A reload ends a demo (nothing in it is saved): the page says so, once, instead of dropping back to setup without a word.
  const demoWasRunning = useRef(false);
  /** A demo has ended (by a reload, or by switching to or making a real profile): the notice says so until it is closed. */
  const [demoEnded, setDemoEnded] = useState(false);
  useEffect(() => {
    try {
      if (sessionStorage.getItem(DEMO_RUNNING_KEY) === "1") {
        sessionStorage.removeItem(DEMO_RUNNING_KEY);
        setDemoEnded(true);
      }
    } catch {}
  }, []);
  useEffect(() => {
    try {
      if (demo) sessionStorage.setItem(DEMO_RUNNING_KEY, "1");
      else if (demoWasRunning.current) sessionStorage.removeItem(DEMO_RUNNING_KEY);
    } catch {}
    demoWasRunning.current = demo !== null;
  }, [demo]);
  const demoEndedSaid = useRef(false);
  const demoEndedNow = demoEnded && view !== "loading" ? demoEndedText(registry?.active()?.name) : null;
  useEffect(() => {
    if (demoEndedNow && !demoEndedSaid.current) announce(demoEndedNow);
    demoEndedSaid.current = demoEndedNow !== null;
  }, [demoEndedNow, announce]);
  /** The "Share on their phone" sheet, opened from More (or the phone menu). */
  const [shareOpen, setShareOpen] = useState(false);
  /** The last spoken line, full screen and very large, for a person sitting opposite. */
  const [partnerScreenOpen, setPartnerScreenOpen] = useState(false);
  /** The script being said, one step at a time; kept while other screens are open. */
  const [runningScript, setRunningScript] = useState<Script | null>(null);
  /** Bumped on every Run, so a script run again starts at its first step, whatever it was doing. */
  const [scriptRun, setScriptRun] = useState(0);
  /** Where Scripts goes back to: the conversation, or Ask OnBeat when it was opened from a saved script's receipt. */
  const [scriptsFromAsk, setScriptsFromAsk] = useState(false);
  /** The big step is showing, so the conversation is put away until the other person speaks. */
  const [scriptStepping, setScriptStepping] = useState(false);
  /** The situation pack picked (doctor, pharmacy, ...): replies are asked for in that setting. */
  const [packId, setPackId] = useState<string | undefined>(undefined);
  /** Set when "+ They said" closes, so focus goes back to the reply box once it is shown again. */
  const refocusComposer = useRef(false);
  useEffect(() => {
    if (theySaidOpen || !refocusComposer.current) return;
    refocusComposer.current = false;
    document.getElementById("composer")?.focus();
  }, [theySaidOpen]);
  const closeTheySaid = (refocus = true) => {
    refocusComposer.current = refocus;
    setTheySaidOpen(false);
  };
  /** The "won't be saved in this window" notice, once read and dismissed. */
  const [unsavedDismissed, setUnsavedDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let reg: ProfileRegistry;
      try {
        reg = await getBrowserRegistry();
      } catch (err) {
        // A failed load (e.g. IndexedDB blocked) must not leave the page blank:
        // profiles then live in memory for this visit.
        console.error("Loading profiles failed, keeping them for this visit only", err);
        reg = await ProfileRegistry.open(memoryKeyValue(), { durable: false });
      }
      const active = reg.active();
      const store = active ? await openProfileMemory(reg, active.id).catch(() => null) : null;
      if (cancelled) return;
      setRegistry(reg);
      setMemory(store);
      setMemoryOwner(store && active ? active.id : null);
      setView(store ? "conversation" : "setup");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The voice engine is an external store: read it (and its mode) with
  // useSyncExternalStore rather than copying it into state inside an effect.
  // The server snapshot is null/"loading", so the engine is only created in the browser.
  const voice = useSyncExternalStore(subscribeNever, getBrowserVoice, noVoice);
  const subscribeMode = useCallback((cb: () => void) => (voice ? voice.on("mode", cb) : () => {}), [voice]);
  const voiceMode = useSyncExternalStore<VoiceMode>(subscribeMode, () => voice?.mode ?? "loading", () => "loading");
  const subscribeSource = useCallback((cb: () => void) => (voice ? voice.on("source", cb) : () => {}), [voice]);
  const voiceSource = useSyncExternalStore<VoiceSource>(subscribeSource, () => voice?.source ?? "waking", () => "waking");
  // Hearing is an external store like the voice (spec 4, hearing unit).
  const hearing = useSyncExternalStore(subscribeNever, getBrowserHearing, noHearing);
  const subscribeHearing = useCallback((cb: () => void) => (hearing ? hearing.on("status", cb) : () => {}), [hearing]);
  const hearingStatus = useSyncExternalStore<HearingStatus>(subscribeHearing, () => hearing?.status ?? "off", () => "off");
  const [hearingProgress, setHearingProgress] = useState(0);
  // The partner paused and the words so far were just read: their turn may be over (replies are asked for now).
  const [paused, setPaused] = useState(false);
  // The language model is woken together with the voice (which warms itself when the engine loads), so the first reply does not wait for it.
  useEffect(() => {
    warmLanguageModel();
  }, []);
  // The voice server is kept awake while hearing is on (and for a while after typing or a line said).
  useEffect(() => {
    setHearingOn(hearingStatus === "listening");
  }, [hearingStatus]);
  /** The floor-bar line or reaction being said now, if that is what it is (see the effect that pauses hearing). */
  const overTheirTalk = useRef<string | null>(null);
  /** The line being spoken now, and lines the device voice is saying in place of a voice clip. */
  const speakingNow = useRef("");
  const fellBack = useRef(new Set<string>());
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getServerSettings);
  const [gaps, setGaps] = useState<number[]>(() => (typeof window === "undefined" ? [] : loadGaps()));
  // The response gap is a timing like the rest of the measurement log: kept only while that is on.
  /** Words of the replies shown this turn, in memory only and only while logging is on: so an edit can be told from a new line. */
  const [shown] = useState(() => new ShownReplies());
  /** When the partner's last line ended, until the first reply to it is said (for the session summary: a time, never words). */
  const partnerEndedAt = useRef<number | null>(null);
  const [gapTimer] = useState(() => new GapTimer((ms) => (metricsActive() ? setGaps(saveGap(ms)) : undefined)));

  useEffect(() => {
    if (!voice) return;
    const offs = [
      voice.on("progress", setVoiceProgress),
      voice.on("start", (text) => {
        speakingNow.current = text;
        dispatch({ type: "speakStart", id: crypto.randomUUID(), text, at: Date.now() });
        navigator.vibrate?.(40);
      }),
      voice.on("audioStart", () => logEvent({ type: "audio_start", at: Date.now() })),
      voice.on("end", (text) => dispatch({ type: "speakEnd", text })),
      // A voice clip counts as started when its audio does, unless the device voice is saying it instead; the device voice says so itself.
      voice.on("fallback", (text) => fellBack.current.add(text)),
      voice.on("audioStart", (text) => {
        if (!fellBack.current.delete(text)) dispatch({ type: "speakConfirmed", text });
      }),
      subscribeSpeechStarted(() => dispatch({ type: "speakConfirmed", text: speakingNow.current })),
      voice.on("waiting", setVoiceWaiting),
      // When the day's allowance is gone, "wasn't ready in time" would be wrong: say that it is used up.
      voice.on("fallback", (text) => dispatch({ type: "lineNote", text, note: voice.capped ? VOICE_FALLBACK_USED_UP : VOICE_FALLBACK })),
      voice.on("backup", (text) => dispatch({ type: "lineNote", text, note: voice.capped ? VOICE_BACKUP_USED_UP : VOICE_BACKUP })),
    ];
    return () => offs.forEach((off) => off());
  }, [voice]);

  // The microphone would hear the app's own voice: pause while it speaks and a moment after.
  // A floor-bar line or a reaction is said over the other person, who is usually still talking: those
  // only mute the microphone, so what they have said so far is kept and their turn completes after.
  // Listening carries on under the setup and voice views, where samples play.
  useEffect(() => {
    if (!voice || !hearing) return;
    const quiet = (text: string) => overTheirTalk.current === text;
    const pause = (text: string) => (quiet(text) ? hearing.mute() : hearing.pause());
    const resume = () => hearing.resume(400);
    // While a line waits for the chosen voice nothing is playing, so the other person is still heard.
    const waiting = (on: boolean) => {
      const soft = overTheirTalk.current !== null;
      if (on) return soft ? hearing.unmute(0) : hearing.resume(0);
      return soft ? hearing.mute() : hearing.pause();
    };
    const offs = [
      voice.on("start", pause),
      voice.on("waiting", waiting),
      voice.on("end", resume),
      voice.on("sampleStart", () => hearing.pause()),
      voice.on("sampleEnd", resume),
    ];
    return () => offs.forEach((off) => off());
  }, [voice, hearing]);

  useEffect(() => {
    if (!hearing) return;
    // When the speech being heard started, so the reducer can tell whether it carries the last line on.
    let speechStartedAt: number | undefined;
    // The setting is read at each event, so turning it off stops joining straight away.
    const offs = [
      hearing.on("progress", setHearingProgress),
      hearing.on("speechStart", (at) => {
        speechStartedAt = at;
        setPaused(false);
        gapTimer.speechStarted(at);
      }),
      hearing.on("partial", (text) => {
        // A pause is announced right after its words, so this only clears the pause of earlier words.
        setPaused(false);
        dispatch({ type: "partnerPartial", text, startedAt: speechStartedAt, join: getSettings().joinLines });
      }),
      hearing.on("pause", () => setPaused(true)),
      hearing.on("turnEnd", ({ text, startedAt, endedAt }) => {
        speechStartedAt = undefined;
        trace("screen.turnEnd");
        setPaused(false);
        partnerEndedAt.current = Date.now();
        dispatch({ type: "partnerSaid", id: crypto.randomUUID(), text, at: Date.now(), heard: { startedAt, endedAt }, join: getSettings().joinLines });
        gapTimer.turnEnded(endedAt);
        shown.reset();
        logEvent({ type: "partner_turn_end", at: endedAt });
      }),
      hearing.on("turnRevised", ({ from, to }) => dispatch({ type: "partnerRevised", from, to })),
    ];
    return () => {
      offs.forEach((off) => off());
      hearing.stop();
    };
  }, [hearing, gapTimer, shown]);

  // Read at each request, so a change of capacity mode applies to the next one.
  const [replyLimit] = useState(() => {
    let words: number | undefined;
    return { get: () => words, set: (n: number) => void (words = n) };
  });
  const client = useMemo(() => (memory ? new SuggestClient({ memory, pack: en, maxWords: replyLimit.get }) : null), [memory, replyLimit]);

  const activeProfileId = demo ? null : (registry?.active()?.id ?? null);

  // Ask OnBeat's conversation is kept by AgentHost, loaded the first time Ask is opened and then kept
  // mounted, so a receipt is handled even after Back and Stop in the top bar reaches the run from every screen.
  // It uses the notes the app already has open.
  const memoryRef = useRef<MemoryStore | null>(null);
  useEffect(() => {
    memoryRef.current = memory;
  }, [memory]);
  const agentMemory = useCallback(async () => {
    if (!memoryRef.current) throw new Error("Notes are not open");
    return memoryRef.current;
  }, []);
  const [askLoaded, setAskLoaded] = useState(false);
  const [agent, setAgent] = useState<AgentHostState | null>(null);

  // Off the record: what Ask OnBeat kept of this profile is removed, and nothing more is kept until it is off again.
  useEffect(() => {
    if (settings.offTheRecord && activeProfileId) void forgetAgentSession(activeProfileId);
  }, [settings.offTheRecord, activeProfileId]);

  const predictOn = usePredictOn();
  const [caretAt, setCaretAt] = useState<{ at: number; value: string }>({ at: 0, value: "" });
  const [caretTo, setCaretTo] = useState<{ at: number } | null>(null);
  // The caret as last reported by the box, if the text is still what it was then; otherwise the end.
  const caret = caretAt.value === state.typed ? Math.min(caretAt.at, state.typed.length) : state.typed.length;
  const predicted = usePredict({
    enabled: predictOn,
    kv: registry?.keyValue ?? null,
    profileId: activeProfileId,
    offTheRecord: settings.offTheRecord,
    ready: memory !== null,
    phrases: () => memory?.phrases().map((p) => p.text) ?? [],
    text: state.typed,
    caret,
  });
  const learnLine = predicted.learnLine;

  // What the person can do today: their abilities, today's energy, and the mode they give.
  const capacity = useAbilityState({ profileId: activeProfileId, kv: registry?.keyValue });
  // Once, the first time a switch user reaches the conversation: what the moving highlight and the Select bar are.
  const [switchIntro, setSwitchIntro] = useState(false);
  const scanningOn = capacity.adaptation.scanning;
  useEffect(() => {
    if (!scanningOn) return;
    try {
      if (localStorage.getItem(SWITCH_INTRO_KEY) !== "1") setSwitchIntro(true);
    } catch {}
  }, [scanningOn]);
  // In a research study, the times the screen changed mode are kept (a time and a mode, nothing else).
  useStudyCapacityLog(capacity.mode, capacity.ready && activeProfileId !== null);
  const words = useWordsOpen(capacity.profile.reading);
  // Words is never beside the type box now: the box keeps the whole row with Speak at every width, and with one hand the buttons have a row of their own (UX2-F5).
  const wordsBesideTyping = false;
  /** They said and Words sit on the type box's label row, so the box keeps the whole row with Speak and Words stays in the tray's pinned bottom. */
  const wordsAboveTyping = !capacity.adaptation.oneHand;
  const capacityValue = useMemo(() => ({ profile: capacity.profile, mode: capacity.mode, adaptation: capacity.adaptation }), [capacity.profile, capacity.mode, capacity.adaptation]);
  const emergency = useEmergencyCard(activeProfileId, registry?.keyValue);
  const replies = useMemo(() => state.replies.slice(0, capacity.adaptation.options), [state.replies, capacity.adaptation.options]);
  useEffect(() => {
    replyLimit.set(capacity.adaptation.maxReplyWords);
  }, [replyLimit, capacity.adaptation.maxReplyWords]);

  // Every spoken line uses the open profile's (or demo's) voice.
  const currentChoice = demo ? demo.voice : profileVoice(registry?.active());
  const voiceKey = `${speakVoice(currentChoice)}|${speedValue(currentChoice)}`;
  useEffect(() => {
    setCurrentVoice(demo ? demo.voice : profileVoice(registry?.active()));
    // `view`: the voice pickers try an engine out as it is picked; leaving one puts the saved choice back.
  }, [demo, activeProfileId, profilesVersion, registry, view]);
  // The voice starts once the profile is known, so that a device voice never wakes the voice server
  // (this effect runs after the one above, which gives the engine its choice).
  useEffect(() => {
    if (voice && registry) voice.load();
  }, [voice, registry]);
  const learning = useLearningSession({
    kv: registry?.keyValue ?? null,
    profileId: activeProfileId,
    memory,
    // Nothing is queued until the user has chosen notes, or while off the record. Going off the
    // record also drops lines still waiting, so nothing from before it is sent while it lasts.
    enabled: settings.learning && learningTold() && !settings.offTheRecord,
  });
  /** Who the user is talking with and where, for the lines learning keeps. */
  const lineContext = useCallback(
    () => ({
      partnerName: state.partnerId ? memory?.getNote(state.partnerId)?.entities[0] : undefined,
      placeName: state.placeId ? memory?.getNote(state.placeId)?.entities[0] : undefined,
    }),
    [memory, state.partnerId, state.placeId],
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsEverOpened = useEverTrue(settingsOpen);
  const metrics = useMetricsSummary(settingsOpen);
  /** Runs once the settings drawer has closed, so a screen it opens gets focus after the drawer gives it back. */
  const afterSettings = useRef<(() => void) | null>(null);
  const closeSettings = () => {
    setSettingsOpen(false);
    const next = afterSettings.current;
    afterSettings.current = null;
    next?.();
  };
  // On a health, identity or consent question no chip says yes, no or agree: judged by the line as it reads now,
  // so chips shown before the line grew into one go too.
  const asking = currentLine(state);
  const reactions = useMemo(() => guardReactions(state.reactions, asking), [state.reactions, asking]);
  const replyListRef = useRef<HTMLElement>(null);
  const releaseHeld = useCallback(() => dispatch({ type: "releaseHeld" }), []);
  const isHolding = useStableTargets(replyListRef, releaseHeld);
  const { replyService, pause: replyPause } = useSuggestions({ client, memory, state, dispatch, isHolding, pack: packId, paused });
  useEffect(() => {
    if (replyService === "offline") announce(replyPause ? repliesPausedNotice(replyPause.reason, replyPause.retryAfterMs) : OFFLINE_NOTICE);
  }, [replyService, replyPause, announce]);
  useEffect(() => {
    if (!online) announce(NO_INTERNET_NOTICE);
  }, [online, announce]);

  useEffect(() => {
    if (!voice) return;
    voice.prepareReplies(replies.map((r) => r.text));
    // A changed voice makes the prepared clips the wrong ones: prepare them again (after the current-voice effect above).
  }, [voice, replies, voiceKey]);

  // One replies_shown for each request, however many updates stream in for it.
  const showingAsk = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    gapTimer.repliesShown(Date.now(), state.replies, state.repliesAskedAt);
    if (state.replies.length) trace("screen.repliesShown", { count: state.replies.length });
    if (metricsActive()) shown.add(state.replies.map((r) => r.text));
    if (state.replies.length === 0) showingAsk.current = undefined;
    else if (showingAsk.current !== state.repliesAskedAt) {
      showingAsk.current = state.repliesAskedAt;
      logEvent({ type: "replies_shown", at: Date.now() });
    }
  }, [state.replies, state.repliesAskedAt, gapTimer, shown]);

  /** The first-Listen sheet about what leaves the device is showing. */
  const [privacyOpen, setPrivacyOpen] = useState(false);
  // Whether the server speaks OnBeat voices from ElevenLabs: the privacy sheet says so when it does.
  const standIn = useStandInVoice(engineOf(currentChoice) !== "server", privacyOpen);
  const toggleListening = () => {
    if (!hearing) return;
    if (hearingStatus === "listening" || hearingStatus === "loading") {
      hearing.stop();
      gapTimer.reset();
      shown.reset();
    } else if (!settings.privacyChoicesAsked) {
      // Nothing is heard until the choices are saved; Save and listen then starts it.
      setPrivacyOpen(true);
    } else void hearing.start();
  };

  // The listen control shows when captions are sent to a caption service; this reads it out, once, as it begins.
  const captionsGoToCloud = hearingStatus === "listening" && cloudCaptionsActive(settings);
  // Which service: asked when the sheet that describes it is open or captions are going to it. The line is not read again if the name arrives late.
  const captionService = useCaptionService(privacyOpen || captionsGoToCloud);
  const captionLabelRef = useRef("");
  const captionLabel = cloudCaptionsLabel(captionService);
  useEffect(() => {
    captionLabelRef.current = captionLabel;
  }, [captionLabel]);
  useEffect(() => {
    if (captionsGoToCloud) announce(`${captionLabelRef.current}.`);
  }, [captionsGoToCloud, announce]);

  // Every new set of replies on screen is announced; queued updates collapse to the latest.
  useEffect(() => {
    const n = replies.length;
    if (n) announce(n === 1 ? "1 reply ready" : `${n} replies ready`, "replies");
  }, [replies, announce]);

  // Notices are read out here, so their Dismiss buttons aren't read with them.
  const unsavedNotice = registry && !registry.durable && !unsavedDismissed ? UNSAVED_NOTICE : null;
  useEffect(() => {
    if (unsavedNotice) announce(unsavedNotice);
  }, [unsavedNotice, announce]);
  useEffect(() => {
    if (state.notice) announce(state.notice);
  }, [state.notice, announce]);

  const recordSpoken = useSpokenLedger({ profileId: activeProfileId, offTheRecord: settings.offTheRecord });
  const speak = useCallback(
    (text: string, opts?: { isReaction?: boolean; quick?: boolean; floor?: boolean; savePhrase?: boolean; ledgered?: boolean; onSaid?: () => void; reply?: Reply }): boolean => {
      // The reply tapped, if it was one: it may no longer be in state.replies (the list was held while a switch highlight was on it).
      const tapped = opts?.reply;
      const t = text.trim();
      // Whether the line is being said, for callers that record it.
      if (!t || !voice) return false;
      // Only the kind of line and its place among the replies go to the log, never the words.
      if (opts?.floor) logEvent({ type: "floor_used", at: Date.now() });
      else if (!opts?.isReaction) {
        const how = opts?.quick ? { index: null, mode: "typed" as const } : shown.classify(t);
        logEvent({ type: "reply_chosen", at: Date.now(), ...how });
      }
      overTheirTalk.current = opts?.isReaction ? t : null;
      // A line the device could not play is not a line that was said: it is recorded once it has been (the voice puts
      // "Couldn't play the sound" on screen when it fails).
      trace("tap");
      const said = voice.speak(t);
      // Every spoken line goes in the ledger: when, how it was chosen, and whether the AI drafted it. The words
      // only with "keep my words" (the ledger drops them otherwise). Not off the record, and not twice for a
      // line the words composer or the script runner has already recorded.
      if (!opts?.ledgered) {
        const how = ledgerHow(opts, t, tapped ? [tapped] : state.replies);
        // Time from their line to this reply; a line left unanswered for ten minutes is not a reply to it.
        const waited = partnerEndedAt.current === null ? null : Date.now() - partnerEndedAt.current;
        partnerEndedAt.current = null;
        const replyMs = waited !== null && waited >= 0 && waited <= 10 * 60_000 ? waited : undefined;
        void said.then(() => recordSpoken(t, how, replyMs), () => {});
      } else void said.then(() => opts?.onSaid?.(), () => {});
      // It was said (or stopped by the person): others may see it. If the device could not play it, it says "Not played".
      void said.then(
        () => dispatch({ type: "speakConfirmed", text: t }),
        () => dispatch({ type: "speakFailed", text: t }),
      );
      // A quick reaction (e.g. "Thanks!") or a floor-bar line isn't a phrase the user composed;
      // saving it would pollute their saved phrases.
      if (opts?.isReaction) return true;
      // A reply tapped as it is came from the notes, maybe with an invented detail, and a
      // quick phrase was made on purpose: only the user's own new words are learned from.
      if (!opts?.quick && !tapped && !state.replies.some((r) => r.text.trim() === t)) void learning.session?.addLine({ speaker: "user", text: t, ...lineContext() });
      // Sentences the AI made from keywords are not the person's own phrases, and would become style examples.
      // Off the record, nothing the person says is kept in their phrases either.
      if (opts?.savePhrase === false || settings.offTheRecord) return true;
      void said.then(() => learnLine(t), () => {});
      void memory?.addPhrase(t, { now: new Date(), placeId: state.placeId, partnerId: state.partnerId }).then(() => {
        // A cached result embeds style examples drawn from phrases, so a new
        // phrase makes the cache stale (mirrors R13's reasoning for choosePersona).
        client?.clearCache();
      });
      return true;
    },
    [voice, memory, client, state.placeId, state.partnerId, state.replies, learning.session, lineContext, shown, recordSpoken, settings.offTheRecord, learnLine],
  );
  const stop = useCallback(() => voice?.stop(), [voice]);
  /** A content-free mark for the session summary (Stop pressed, an ask declined). Nothing off the record. */
  const markEvent = useCallback(
    (event: "stopped" | "declined") => {
      if (!activeProfileId || settings.offTheRecord) return;
      void appendLedgerEvent(activeProfileId, { at: Date.now(), event }).catch(() => {});
    },
    [activeProfileId, settings.offTheRecord],
  );
  useEffect(() => {
    if (state.typed) noteVoiceActivity();
  }, [state.typed]);
  const sayFloorLine = (text: string) => speak(text, { isReaction: true, floor: true });

  // Typing while the other person is still talking holds the floor, once for each turn they take.
  // Their turn is over when it becomes a line, not when the live caption goes empty.
  const heldPartnerTurn = state.turns.findLast((t) => t.speaker === "partner");
  useAutoHold({
    enabled: settings.autoHold,
    partnerTalking: state.partnerPartial !== "",
    turnKey: heldPartnerTurn ? `${heldPartnerTurn.id}:${heldPartnerTurn.endedAt ?? ""}` : "",
    typed: state.typed,
    speaking: state.speaking !== null,
    onHold: () => {
      const line = holdLine(settings.floorTone);
      sayFloorLine(line);
      announce(`Said: ${line}`);
    },
  });

  const focusReplies = useCallback(() => {
    // The first reply, not a quick reaction or phrase above it.
    replyListRef.current?.querySelector<HTMLButtonElement>("ol button")?.focus();
  }, []);

  const notes = useMemo(() => (memory ? memory.notes() : []), [memory, notesVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const [phrasesVersion, setPhrasesVersion] = useState(0);

  // The agent saved a note or phrase: what is on screen and the cached replies are out of date.
  const agentChanged = useRef(() => {});
  useEffect(() => {
    agentChanged.current = () => {
      client?.clearCache();
      setNotesVersion((v) => v + 1);
      setPhrasesVersion((v) => v + 1);
      if ((state.partnerId && !memory?.getNote(state.partnerId)) || (state.placeId && !memory?.getNote(state.placeId))) {
        dispatch({
          type: "setContext",
          partnerId: state.partnerId && memory?.getNote(state.partnerId) ? state.partnerId : undefined,
          placeId: state.placeId && memory?.getNote(state.placeId) ? state.placeId : undefined,
        });
      }
    };
  });
  const onAgentChanged = useCallback(() => agentChanged.current(), []);

  const quickPhrases = useMemo(
    () => (memory ? memory.quickPhrases({ partnerId: state.partnerId, placeId: state.placeId }) : []),
    [memory, state.partnerId, state.placeId, notesVersion, phrasesVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const places = notes.filter((n) => n.kind === "place");
  const people = notes.filter((n) => n.kind === "person");
  const pickedPartner = (state.partnerId && memory?.getNote(state.partnerId)?.entities[0]) || undefined;
  const partnerName = pickedPartner ?? "Other person";
  // The partner view (QR code): shares captions and the lines said while a room is open, never off the record.
  // Your lines are shown to the other person and kept for a reload only once they were said: not while they wait to start, not if the device could not play them.
  const sayable = useMemo(() => state.turns.filter((t) => !state.pendingSpeech.includes(t.id) && !state.notPlayed[t.id]), [state.turns, state.pendingSpeech, state.notPlayed]);
  const partnerRoom = usePartnerRoom({
    turns: sayable,
    partial: state.partnerPartial,
    typed: state.typed,
    offTheRecord: settings.offTheRecord,
    partnerName: pickedPartner,
    // Who is sharing: the open profile's name, so the other person's page can say it.
    ownerName: (!demo && registry?.active()?.name) || undefined,
    ownerKey: memoryOwner,
    onTyped: (text, label) => {
      dispatch({ type: "partnerSaid", id: crypto.randomUUID(), text, at: Date.now(), via: label });
      shown.reset();
      logEvent({ type: "partner_turn_end", at: Date.now() });
    },
  });
  // The conversation view stays mounted (useStableTargets attaches to the reply
  // list once, on mount); it is only hidden while another view is showing.
  const conversationHidden = memory === null || view !== "conversation";
  // Once someone has spoken, the reactions row and reply list keep their room so the screen stays still.
  const conversationStarted = state.turns.length > 0 || state.partnerPartial !== "";

  // Each new line from the partner is announced. A line that grew (they carried on
  // after a pause) keeps its id, and only the new words are read out. A line corrected
  // by cloud captions isn't read out again.
  const lastPartnerTurn = state.turns.findLast((t) => t.speaker === "partner");
  const announcedTurn = useRef<{ id: string; text: string } | null>(lastPartnerTurn ? { id: lastPartnerTurn.id, text: lastPartnerTurn.text } : null);
  const buzzOn = settings.buzz;
  useEffect(() => {
    if (!lastPartnerTurn) return;
    const before = announcedTurn.current;
    if (before?.id === lastPartnerTurn.id && before.text === lastPartnerTurn.text) return;
    announcedTurn.current = { id: lastPartnerTurn.id, text: lastPartnerTurn.text };
    // A new line buzzes, if the person chose that: not one that grew, not one put back by a reload (seeded in
    // announcedTurn), and not one they typed themselves with "+ They said" (it has neither a mic end time nor a link label).
    const arrived = lastPartnerTurn.via !== undefined || lastPartnerTurn.endedAt !== undefined;
    if (before?.id !== lastPartnerTurn.id && buzzOn && arrived) buzzNow();
    const grew = before?.id === lastPartnerTurn.id && lastPartnerTurn.text.startsWith(before.text);
    if (before?.id === lastPartnerTurn.id && !grew) return;
    announce(`${partnerName} said: ${grew ? lastPartnerTurn.text.slice(before.text.length).trim() : lastPartnerTurn.text}`);
  }, [lastPartnerTurn, partnerName, announce, buzzOn]);

  // Each line from the partner goes to learning once. A line that grew, or was corrected
  // by cloud captions, updates what was queued for it rather than being learned again.
  const learnedTurns = useRef(new Map<string, string>());
  useEffect(() => {
    for (const turn of state.turns) {
      // Lines typed on a phone nobody here controls are never learned from.
      if (turn.speaker !== "partner" || turn.untrusted) continue;
      const before = learnedTurns.current.get(turn.id);
      if (before === turn.text) continue;
      learnedTurns.current.set(turn.id, turn.text);
      const line = { id: turn.id, speaker: "partner" as const, text: turn.text, ...lineContext() };
      if (before === undefined) void learning.session?.addLine(line);
      else if (turn.text.startsWith(before)) void learning.session?.growLine(line, turn.text.slice(before.length).trim());
      else void learning.session?.reviseLine(line);
    }
  }, [state.turns, learning.session, lineContext]);

  // A reload brings the conversation back for a few minutes. Lines put back were learned from before.
  const { discard: discardSession } = useSessionRestore({
    profileId: memory ? memoryOwner : null,
    state: { turns: sayable, placeId: state.placeId, partnerId: state.partnerId },
    dispatch,
    offTheRecord: settings.offTheRecord,
    hasNote: (id) => !!memory?.getNote(id),
    onRestored: (turns) => {
      turns.forEach((t) => learnedTurns.current.set(t.id, t.text));
      // Lines put back are not new: nothing buzzes or is read out for the newest of them.
      const back = turns.findLast((t) => t.speaker === "partner");
      if (back) announcedTurn.current = { id: back.id, text: back.text };
    },
  });

  useReplyShortcuts({
    enabled: !conversationHidden && !settingsOpen,
    digitKeys: settings.digitKeys,
    replyCount: state.stale ? 0 : replies.length,
    reactionCount: reactions.length,
    onReply: (i) => speak(replies[i]?.text ?? ""),
    onReaction: (i) => speak(reactions[i]?.text ?? "", { isReaction: true }),
    onEscape: () => {
      if (state.speaking) {
        markEvent("stopped");
        stop();
        return;
      }
      // Clear the reply box only when Escape wasn't meant for another field.
      const focused = document.activeElement;
      if (focused?.id === "composer" || !isTextField(focused)) dispatch({ type: "typed", text: "" });
    },
  });

  // Dismissing the picker removes its focused button from the page. Left alone,
  // the browser's next Tab lands wherever that button used to be in the tree
  // instead of the page's actual start, so focus is reset to the top here.
  const resetFocusToTop = () => {
    document.body.setAttribute("tabindex", "-1");
    document.body.focus();
    document.body.removeAttribute("tabindex");
  };

  /** For a screen that failed to draw: the way back to the conversation, which is still here. */
  const backToConversation = {
    label: "Back to your conversation",
    onLeave: () => {
      setView("conversation");
      resetFocusToTop();
    },
  };

  const bumpProfiles = () => setProfilesVersion((v) => v + 1);

  /** Another view is about to cover the conversation, so its Stop button goes: stop speech now. */
  const leaveConversation = (next: View) => {
    if (state.speaking) stop();
    setView(next);
  };

  /** A screen picked from the menu or the top bar. */
  const goTo = (next: View) => leaveConversation(next);

  /** Ask OnBeat covers the conversation: stop listening first (leaving stops speech). */
  const openAsk = () => {
    hearing?.stop();
    gapTimer.reset();
    shown.reset();
    // Offline, Ask's code isn't fetched: the opening card says so instead of failing (UX-17).
    if (navigator.onLine !== false) setAskLoaded(true);
    leaveConversation("ask");
  };

  /** Read a letter or form covers the conversation, like Ask OnBeat: stop listening and speech first. */
  const openReadFill = () => {
    hearing?.stop();
    gapTimer.reset();
    shown.reset();
    goTo("read-fill");
  };

  /** The Stop in the top bar: the voice, the agent's run, and anything waiting for a yes. */
  const stopEverything = () => {
    // Counted only when something was speaking or running (for the session summary).
    if (state.speaking || agent?.session.status === "running" || agent?.session.status === "waiting_approval") markEvent("stopped");
    if (state.speaking) stop();
    agent?.session.stop();
  };
  const somethingToStop = state.speaking !== null || agent?.session.status === "running" || agent?.session.status === "waiting_approval";

  /** Clears the screen for the next conversation; who, where and listening stay as they are. */
  const newConversation = () => {
    // Like a profile switch: a late reply for the old conversation must never appear.
    client?.cancel();
    if (state.speaking) stop();
    dispatch({ type: "reset" });
    clearSession();
    gapTimer.reset();
    shown.reset();
    void learning.session?.conversationEnded().catch(() => {});
    announce("Conversation cleared.");
    if (theySaidOpen) closeTheySaid();
    else document.getElementById("composer")?.focus();
  };

  /** Shows a profile's or demo's notes with a fresh conversation. */
  const showMemory = (store: MemoryStore, owner: string, context: { placeId?: string; partnerId?: string } = {}) => {
    // Cancel any request in flight for the old profile first, so its late
    // result never lands on the new profile's screen.
    client?.cancel();
    if (state.speaking) stop();
    dispatch({ type: "reset" });
    // A situation belongs to one conversation of one person: a new profile starts with none.
    setPackId(undefined);
    gapTimer.reset();
    shown.reset();
    dispatch({ type: "setContext", placeId: context.placeId, partnerId: context.partnerId });
    // A script belongs to the profile it was opened for.
    setRunningScript(null);
    setMemory(store);
    setMemoryOwner(owner);
    setNotesVersion((v) => v + 1);
    setView("conversation");
    resetFocusToTop();
  };

  const finishSetup = async (name: string, made: Note[], voiceChoice: VoiceChoice, ability?: AbilityProfile, phrases: Phrase[] = []) => {
    if (!registry) return;
    let store: MemoryStore;
    let profileId: string;
    try {
      const profile = await registry.create(name, voiceChoice);
      if (ability) {
        await saveAbility(profile.id, ability, registry.keyValue);
        applyPicturesDefault(ability.reading);
      }
      profileId = profile.id;
      store = await openProfileMemory(registry, profile.id);
      await store.replaceAll(made, phrases);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
      return;
    }
    // Ask the browser not to clear OnBeat's storage when space runs low. It decides; nothing is shown.
    void navigator.storage?.persist?.().catch(() => {});
    if (demo) setDemoEnded(true);
    setDemo(null);
    bumpProfiles();
    // One person or one place added in setup is already chosen on the first screen (so it does not look as if nothing was saved); with several, the person chooses.
    const only = (kind: string) => (made.filter((n) => n.kind === kind).length === 1 ? made.find((n) => n.kind === kind)?.id : undefined);
    showMemory(store, profileId, { placeId: only("place"), partnerId: only("person") });
  };

  /** After a switch or a delete the menu has closed and the screen has changed under the person: focus goes to the menu button (not the type box, which would open the keyboard), so keys and a switch start from a known place. */
  const focusMenuButton = () => {
    let left = 60;
    const look = () => {
      const button = document.querySelector<HTMLElement>("[data-scan-menu-button]");
      if (button) button.focus({ preventScroll: true });
      else if (--left > 0) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  };

  const switchTo = async (id: string, said?: (name: string) => string) => {
    if (!registry) return;
    await registry.setActive(id);
    const store = await openProfileMemory(registry, id);
    // Only once the new profile has opened, before anything can be spoken for it; the
    // current-voice effect keeps it in step afterwards.
    const profile = registry.active();
    setCurrentVoice(profileVoice(profile));
    const demoOpen = demo !== null;
    setDemo(null);
    bumpProfiles();
    showMemory(store, id);
    // The screen has changed to someone else's notes: say whose, where it can be read (and heard).
    const name = profile?.name ?? "this profile";
    const text = said ? said(name) : `Now using ${name}.`;
    // A demo that was open ends here: its notice says so and who is in use now.
    if (demoOpen) setDemoEnded(true);
    else {
      setProfileNotice(text);
      announce(text);
    }
    focusMenuButton();
  };

  const startDemo = async (persona: Persona) => {
    const store = await openDemoMemory(persona);
    setCurrentVoice(persona.voice);
    setDemo(persona);
    showMemory(store, `demo:${persona.id}`, { placeId: persona.defaultPlaceId, partnerId: persona.defaultPartnerId });
  };

  const saveNote = async (note: Note) => {
    if (!memory) return;
    try {
      await memory.upsertNote(note);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
    }
    // Notes changed, so cached suggestions are stale (R13).
    client?.clearCache();
    setNotesVersion((v) => v + 1);
    announce("Note saved");
  };

  const removeNote = async (id: string) => {
    if (!memory) return;
    try {
      await memory.removeNote(id);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
    }
    client?.clearCache();
    if (state.placeId === id || state.partnerId === id) {
      dispatch({ type: "setContext", placeId: state.placeId === id ? undefined : state.placeId, partnerId: state.partnerId === id ? undefined : state.partnerId });
    }
    setNotesVersion((v) => v + 1);
    announce("Note deleted");
  };

  const keepSuggestion = async (s: PendingSuggestion, draft: DraftNote) => {
    if (!memory || !learning.session) return;
    const target = s.noteId ? memory.getNote(s.noteId) : undefined;
    const note = buildNote(draft, target ? { id: target.id, pinned: target.pinned, now: Date.now() } : { now: Date.now() });
    try {
      await memory.upsertNote(note);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
      return;
    }
    // Notes changed, so cached suggestions are stale (R13).
    client?.clearCache();
    setNotesVersion((v) => v + 1);
    await learning.session.pending.remove(s.id);
    announce("Kept");
  };

  const toggleLearning = (on: boolean) => {
    // Turning it on is the user's own choice, made beside the sentence that says what is sent.
    if (on) markLearningTold();
    setLearning(on);
    if (!on && registry) void clearQueues(registry.keyValue, registry.list().map((p) => p.id));
  };

  /** Save and listen: both choices are kept together with the answer, then the microphone opens. */
  const confirmPrivacy = (choices: PrivacyChoices) => {
    if (choices.learning) markLearningTold();
    else if (registry) void clearQueues(registry.keyValue, registry.list().map((p) => p.id));
    confirmPrivacyChoices(choices);
    setPrivacyOpen(false);
    announce("Choices saved");
    void hearing?.start();
  };

  const exportActive = async () => {
    const active = registry?.active();
    if (!active || !memory) return;
    const now = new Date();
    let transfer: Awaited<ReturnType<typeof loadTransfer>>;
    try {
      transfer = await loadTransfer();
    } catch {
      dispatch({ type: "notice", text: TRANSFER_UNAVAILABLE });
      return;
    }
    const { exportFileName, exportProfile } = transfer;
    const url = URL.createObjectURL(new Blob([exportProfile(active.name, memory.notes(), memory.phrases(), now, learning.suggestions, profileVoice(active))], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFileName(active.name, now);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce("Profile exported");
  };

  const importFile = async (file: File) => {
    if (!registry) return;
    // Exports are small; anything this big isn't one, so don't read it all into memory.
    let transfer: Awaited<ReturnType<typeof loadTransfer>>;
    try {
      transfer = await loadTransfer();
    } catch {
      dispatch({ type: "notice", text: TRANSFER_UNAVAILABLE });
      return;
    }
    const parsed = file.size > 20 * 1024 * 1024 ? null : transfer.parseImport(await file.text());
    if (!parsed) {
      dispatch({ type: "notice", text: "That file isn't an OnBeat profile export, so nothing was imported." });
      return;
    }
    let store: MemoryStore;
    let name: string;
    let profileId: string;
    try {
      const profile = await registry.create(registry.uniqueName(parsed.name), parsed.voice);
      name = profile.name;
      profileId = profile.id;
      await registry.persistFor(profile.id).save({ version: 1, notes: parsed.notes, phrases: parsed.phrases });
      if (parsed.suggestions.length) await (await PendingStore.open(registry.keyValue, profile.id)).replaceAll(parsed.suggestions);
      store = await openProfileMemory(registry, profile.id);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
      return;
    }
    setDemo(null);
    bumpProfiles();
    showMemory(store, profileId);
    dispatch({ type: "notice", text: importedNotice(name) });
  };

  const deleteActive = async () => {
    const active = registry?.active();
    if (!registry || !active) return;
    await registry.remove(active.id);
    discardSession();
    bumpProfiles();
    const next = registry.active();
    if (next) return switchTo(next.id, (now) => `Deleted ${active.name}. Now using ${now}.`);
    announce(`Deleted ${active.name}`);
    client?.cancel();
    if (state.speaking) stop();
    dispatch({ type: "reset" });
    setMemory(null);
    setMemoryOwner(null);
    setView("setup");
  };

  const renameActive = async (name: string) => {
    const active = registry?.active();
    if (!registry || !active) return;
    await registry.rename(active.id, name);
    bumpProfiles();
  };

  const activeProfile = demo ? null : (registry?.active() ?? null);
  const activeVoice = activeProfile ? profileVoice(activeProfile) : null;
  // Settings offers the voice only on the conversation: on setup it would show the old
  // profile's voice, and changing it would lose what was typed.
  const settingsVoice = view === "conversation" ? activeVoice : null;
  const saveVoice = async (choice: VoiceChoice) => {
    if (!registry || !activeProfile) return;
    try {
      await registry.setVoice(activeProfile.id, choice);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
      return;
    }
    setCurrentVoice(choice);
    bumpProfiles();
    announce("Voice saved");
    setView("conversation");
    resetFocusToTop();
  };

  /** Saves the voice from Settings without leaving it (the ElevenLabs list). */
  const saveVoiceInPlace = async (choice: VoiceChoice) => {
    if (!registry || !activeProfile) return;
    try {
      await registry.setVoice(activeProfile.id, choice);
    } catch {
      dispatch({ type: "notice", text: SAVE_FAILED });
      return;
    }
    setCurrentVoice(choice);
    bumpProfiles();
    announce("Voice saved");
  };

  const profiles = registry?.list() ?? [];
  const showMenu = view !== "loading" && (profiles.length > 0 || demo !== null);
  /** The Emergency button is on every main screen once a profile (or a demo) is open, never on setup or the demo picker. */
  const showEmergency = memory !== null && view !== "loading" && view !== "setup" && view !== "demo-picker";
  const emergencyButton = showEmergency ? <EmergencyButton card={emergency.card} ready={emergency.ready} onBeforeSpeak={stop} className="-my-2 [html[data-large-text]_&]:my-0 [html[data-large-text]_&]:px-1" labelled="always" /> : null;
  // Setup and the demo picker can go back only to something that is open.
  const back = memory ? () => setView("conversation") : undefined;

  const inConversation = !conversationHidden;
  const contextProps = {
    places,
    people,
    placeId: state.placeId,
    partnerId: state.partnerId,
    onChange: (placeId?: string, partnerId?: string) => dispatch({ type: "setContext", placeId, partnerId }),
    offTheRecord: settings.offTheRecord,
    onOffTheRecord: (on: boolean) => {
      setOffTheRecord(on);
      announce(on ? OFF_THE_RECORD_ON : "Back on the record.");
    },
    packId,
    onPack: (id: string | undefined) => {
      setPackId(id);
      announce(id ? `Situation: ${packById(id)?.label ?? id}.` : "No situation.");
    },
  };
  /** What sits behind More (a wider bar) or at the top of the menu (a phone): used now and then, so they stay out of the bar’s one row. */
  const sharing = partnerRoom.status === "live";
  const askAction: MenuAction | null =
    showMenu && !demo && memory && view !== "ask" ? { id: "ask", label: "Ask OnBeat", icon: <Sparkle size={22} />, onSelect: openAsk } : null;
  const moreActions = ([
    showMenu && memory && view !== "read-fill" ? { id: "read", label: "Read a letter or form", icon: <FileText size={22} />, onSelect: openReadFill } : null,
    inConversation && state.turns.length > 0 ? { id: "earlier", label: EARLIER_LABEL, icon: <ClockCounterClockwise size={22} />, onSelect: () => setEarlierOpen(true) } : null,
    inConversation ? { id: "show-partner", label: "Show to partner", icon: <UsersThree size={22} />, onSelect: () => setPartnerScreenOpen(true) } : null,
    inConversation ? { id: "share", label: sharing ? SHARING_LABEL : SHARE_LABEL, icon: <QrCode size={22} weight={sharing ? "fill" : "regular"} />, onSelect: () => setShareOpen(true) } : null,
  ] as (MenuAction | null)[]).filter((a): a is MenuAction => a !== null);
  const listen = (
    <ListenControl hearing={hearing} status={hearingStatus} progress={hearingProgress} cloudCaptions={cloudCaptionsActive(settings)} captionService={captionService} onToggle={toggleListening} />
  );
  /** Words was open when "They said" was opened: it is put away (two ways of typing at once is one too many) and comes back when "They said" closes. */
  const wordsPutAway = useRef(false);
  const openTheySaid = () => {
    if (words.open) {
      wordsPutAway.current = true;
      words.toggle();
    }
    setTheySaidOpen(true);
  };
  useEffect(() => {
    if (theySaidOpen || !wordsPutAway.current) return;
    wordsPutAway.current = false;
    if (!words.open) words.toggle();
  }, [theySaidOpen, words]);
  /** Settings, scrolled to the Research study section (it is there a frame after the panel opens). */
  const openResearch = () => {
    setSettingsOpen(true);
    focusWhenPresent("research-heading");
  };

  const voiceStatus = (
    <div className="typing-hide">
      <VoiceStatus mode={voiceMode} source={voiceSource} progress={voiceProgress} reserve={conversationStarted} />
    </div>
  );
  const keywordsPicker = (
    <KeywordsComposer
              open={words.open}
              presses={words.presses}
              onToggle={wordsBesideTyping || wordsAboveTyping ? undefined : words.toggle}
              profileId={activeProfileId}
              record={!settings.offTheRecord}
              notes={notes}
              lastPartnerLine={heldPartnerTurn?.text}
              onSpeak={(text, onSaid) => speak(text, { quick: true, savePhrase: false, ledgered: true, onSaid })}
            />
  );

  return (
    <CapacityProvider value={capacityValue}>
    <ScanProvider>
    <div className={inConversation ? "conv-root flex h-dvh flex-col" : undefined}>
      <TopBar
        stop={<StopButton active={somethingToStop} onStop={stopEverything} />}
        start={
          inConversation && roomy ? (
            // One box that takes what is left of the row, so the bar wraps only when it truly has no room: its chips shrink first.
            <div className="flex min-w-0 flex-1 basis-80 items-center gap-2 sm:gap-3">
              <ContextChips {...contextProps} onPack={undefined} />
              {listen}
            </div>
          ) : inConversation && side ? (
            // On its side there is room in the first row for Where and who and Listen, so the bar is one row and the screen is for the conversation.
            <>
              {emergencyButton}
              <div className="flex min-w-0 flex-1 basis-60 items-center gap-2">
                <div className="min-w-0 flex-1">
                  <ContextButton {...contextProps} />
                </div>
                {listen}
              </div>
            </>
          ) : (
            // Next to the mark, in the bar's first row, which holds only the mark, Stop, this and the menu, so it is one row with or without Stop.
            emergencyButton
          )
        }
        end={
          <>
            {roomy && askAction && (
              <button type="button" onClick={openAsk} title="Ask OnBeat" className={askButton}>
                <Sparkle aria-hidden="true" size={22} className="shrink-0" />
                <span>Ask OnBeat</span>
              </button>
            )}
            {roomy && <MoreMenu actions={moreActions} note={sharing ? "sharing on their phone" : undefined} labelled />}
            {demo && inConversation && roomy && <DemoChip onSetup={() => leaveConversation("setup")} />}
            {showMenu && (
              <ProfileMenu
                profiles={profiles}
                activeId={registry?.active()?.id ?? null}
                demoName={demo?.name ?? null}
                onSwitch={(id) => void switchTo(id)}
                onNotes={() => goTo("notes")}
                voiceLabel={activeVoice ? describeVoice(activeVoice) : undefined}
                onVoice={activeVoice ? () => goTo("voice") : undefined}
                onNew={() => goTo("setup")}
                onExport={() => void exportActive()}
                onImport={(file) => void importFile(file)}
                onRename={(name) => void renameActive(name)}
                onDelete={() => void deleteActive()}
                onDemo={() => goTo("demo-picker")}
                suggestionCount={learning.suggestions.length}
                onSuggestions={() => goTo("suggestions")}
                onScripts={demo ? undefined : () => { setScriptsFromAsk(false); goTo("scripts"); }}
                onRecord={demo ? undefined : () => goTo("record")}
                onSummary={demo ? undefined : () => goTo("summary")}
                compact={!roomy}
                onSettings={roomy ? undefined : () => setSettingsOpen(true)}
                onResearch={demo ? undefined : openResearch}
                onNewConversation={!roomy && inConversation && conversationStarted ? newConversation : undefined}
                extras={roomy ? undefined : [...(askAction ? [askAction] : []), ...moreActions]}
                note={!roomy && sharing ? "sharing on their phone" : undefined}
              />
            )}
            {(roomy || !showMenu) && <SettingsButton onOpen={() => setSettingsOpen(true)} />}
          </>
        }
        below={
          inConversation && !roomy && !side ? (
            <div className="typing-hide flex items-start gap-2 px-4 pb-3 [html[data-tight]_&]:pb-2 [html[data-large-text]_&]:flex-wrap [html[data-large-text]_&]:px-2">
              {/* Larger text: the chip keeps the width of its longest word (Listen wraps under it if they do not fit together), so the two never overlap. */}
              <div className="min-w-0 flex-1 [html[data-large-text]_&]:min-w-min [html[data-large-text]_&]:basis-0">
                <ContextButton {...contextProps} />
              </div>
              {listen}
            </div>
          ) : inConversation && settings.offTheRecord ? (
            <OffTheRecordStrip />
          ) : undefined
        }
      />
      {inConversation && <ConversationHistory open={earlierOpen} onClose={() => setEarlierOpen(false)} turns={state.turns} partnerName={partnerName} />}
      {inConversation && <PartnerShareSheet open={shareOpen} onClose={() => setShareOpen(false)} room={partnerRoom} offTheRecord={settings.offTheRecord} />}
      {inConversation && partnerScreenOpen && <ShowToPartner line={lastPlayedLine(state)} draft={state.typed} onDraftChange={(text) => dispatch({ type: "typed", text })} onSpeak={(text) => speak(text)} onBack={() => setPartnerScreenOpen(false)} />}
      {inConversation && gutter && (
        // Always on the screen, beside the conversation column and out of the top bar, which stays one row.
        <div className="fixed top-[calc(var(--header-h,5rem)+1rem)] left-2 z-30 flex flex-col gap-3">
          {/* Icon over its word: the same Emergency as on a phone, not a bare siren (UX2-F6). */}
          <EmergencyButton card={emergency.card} ready={emergency.ready} onBeforeSpeak={stop} className="h-auto! min-h-12 w-24 min-w-0! flex-col gap-0.5! rounded-card! px-1! py-1.5" labelled="always" />
          <SituationChip packId={packId} onPack={contextProps.onPack} stacked />
        </div>
      )}
      {/* While a room is live, sharing is always in sight, with Pause (the off-the-record switch) and Stop. */}
      {inConversation && sharing && (
        <SharingBar
          name={pickedPartner}
          paused={settings.offTheRecord}
          onPause={() => contextProps.onOffTheRecord(!settings.offTheRecord)}
          onStop={() => void partnerRoom.stop()}
        />
      )}
      <main
        id="main"
        className={
          inConversation
            ? "flex min-h-0 flex-1 flex-col overflow-y-auto"
            : "mx-auto w-full max-w-[90rem] px-4 py-6 pb-[calc(env(safe-area-inset-bottom)+2rem)] lg:px-8"
        }
      >
        <h1 className="sr-only">{view === "conversation" ? "Conversation" : "OnBeat"}</h1>
        {askLoaded && memory && activeProfileId && (
          <ErrorBoundary>
            <AgentHost
              key={activeProfileId}
              profileId={activeProfileId}
              memory={agentMemory}
              offTheRecord={settings.offTheRecord}
              autoOpen={view === "ask"}
              announce={announce}
              onChanged={onAgentChanged}
              pack={packId}
              // An Ask conversation ended: suggest one note of what was typed in it, if Suggest notes is on.
              onEnd={(lines) => void learning.session?.askEnded(lines).catch(() => {})}
              onState={setAgent}
            />
          </ErrorBoundary>
        )}
        <div className={`${inConversation ? "notices " : ""}mx-auto flex w-full max-w-[54rem] flex-col gap-2 empty:hidden ${inConversation ? "shrink-0 px-4 pt-3 max-lg:max-h-[30dvh] max-lg:overflow-y-auto" : "pb-4"}`}>
          {/* The daily question waits while a script is being said: one thing to press at a time. */}
          {inConversation && capacity.needsCheckIn && !(runningScript && scriptStepping) && (
            <EnergyCheckIn
              onPick={(energy) => {
                void capacity.chooseEnergy(energy);
                announce("Saved for today.");
              }}
              onSkip={capacity.skipCheckIn}
            />
          )}
          {demo && inConversation && !roomy && !largeText && <DemoStrip name={demo.name} />}
          {inConversation && switchIntro && (
            <Notice
              text={SWITCH_INTRO}
              autoHideMs={20_000}
              onDismiss={() => {
                setSwitchIntro(false);
                try {
                  localStorage.setItem(SWITCH_INTRO_KEY, "1");
                } catch {}
              }}
            />
          )}
          {unsavedNotice && <Notice text={unsavedNotice} autoHideMs={UNSAVED_NOTICE_MS} onDismiss={() => setUnsavedDismissed(true)} />}
          {agent?.offer && <HandoffBanner handoff={agent.offer} onOpen={agent.openOffer} onDismiss={agent.dismissOffer} />}
          {demoEnded && view !== "loading" && <Notice text={demoEndedText(registry?.active()?.name)} onDismiss={() => setDemoEnded(false)} scanFirst />}
          {profileNotice && <Notice text={profileNotice} autoHideMs={PROFILE_NOTICE_MS} onDismiss={() => setProfileNotice(null)} />}
          {state.notice && <Notice text={state.notice} onDismiss={() => dispatch({ type: "notice", text: null })} />}
          {/* Offline, one banner names what still works; the replies-offline notice is for a service that is down while you are online. */}
          {/* Ask says it is offline itself, in its own status line: one banner, not two. */}
          {!online && view !== "ask" && <Notice text={`${NO_INTERNET_NOTICE} ${REPLIES_PAUSED}`} />}
          {online && replyService === "offline" && <Notice text={replyPause ? repliesPausedNotice(replyPause.reason, replyPause.retryAfterMs) : OFFLINE_NOTICE} />}
        </div>
        {view === "setup" && (
          <ScanRegion group="screen">
          <ProfileSetup
            onDone={finishSetup}
            onDemo={() => setView("demo-picker")}
            onCancel={back}
            onImport={(file) => void importFile(file)}
            emergency={<EmergencyButton card={emergency.card} ready={emergency.ready} onBeforeSpeak={stop} labelled />}
            voice={voice}
            voiceMode={voiceMode}
            voiceProgress={voiceProgress}
          />
          </ScanRegion>
        )}
        {view === "demo-picker" && (
          <ScanRegion group="screen">
          <ProfilePicker personas={personas} onChoose={(p) => void startDemo(p)} onBack={back ?? (() => setView("setup"))} />
          </ScanRegion>
        )}
        {view === "ask" && memory && activeProfileId && !agent && (
          <ErrorBoundary leave={backToConversation}>
            <ScanRegion group="screen">
            <OpeningAsk onBack={backToConversation.onLeave} />
            </ScanRegion>
          </ErrorBoundary>
        )}
        {view === "ask" && memory && activeProfileId && agent && (
          <ErrorBoundary leave={backToConversation}>
            <AskScreen
              key={activeProfileId}
              session={agent.session}
              announce={announce}
              conversation={state.turns}
              onSeeScripts={demo ? undefined : () => { setScriptsFromAsk(true); goTo("scripts"); }}
              onClose={() => {
                setView("conversation");
                resetFocusToTop();
              }}
            />
          </ErrorBoundary>
        )}
        {view === "scripts" && memory && activeProfileId && (
          <ScriptEditor
            key={activeProfileId}
            profileId={activeProfileId}
            announce={announce}
            onRun={(script) => {
              setRunningScript(script);
              setScriptRun((n) => n + 1);
              setView("conversation");
              resetFocusToTop();
            }}
            onClose={() => {
              setView(scriptsFromAsk ? "ask" : "conversation");
              setScriptsFromAsk(false);
              resetFocusToTop();
            }}
          />
        )}
        {view === "read-fill" && memory && (
          <ErrorBoundary leave={backToConversation}>
            <ReadFillScreen
              key={activeProfileId ?? "demo"}
              profileId={activeProfileId ?? "demo"}
              memory={memory}
              // A sample, not a reply: a letter read aloud must not appear as a line the person said.
              readAloud={(text) => {
                if (!voice) return false;
                // A rejected sample means nothing was said; the summary is on the screen either way.
                voice.sample(text, { voice: speakVoice(currentChoice), speed: speedValue(currentChoice) }).catch(() => {});
                return true;
              }}
              stopReading={stop}
              announce={announce}
              onClose={() => {
                setView("conversation");
                resetFocusToTop();
              }}
            />
          </ErrorBoundary>
        )}
        {view === "record" && activeProfileId && (
          <ErrorBoundary leave={backToConversation}>
            <LedgerView
              key={activeProfileId}
              profileId={activeProfileId}
              announce={announce}
              onDone={() => {
                setView("conversation");
                resetFocusToTop();
              }}
            />
          </ErrorBoundary>
        )}
        {view === "summary" && activeProfileId && (
          <ErrorBoundary leave={backToConversation}>
            <SessionSummaryView
              key={activeProfileId}
              profileId={activeProfileId}
              profileName={activeProfile?.name}
              announce={announce}
              onDone={() => {
                setView("conversation");
                resetFocusToTop();
              }}
            />
          </ErrorBoundary>
        )}
        {view === "notes" && memory && (
          <ScanRegion group="screen">
          <NotesEditor
            notes={notes}
            onSave={(note) => void saveNote(note)}
            onRemove={(id) => void removeNote(id)}
            phrases={memory.allQuickPhrases()}
            onAddPhrase={async (text, tie) => {
              const made = await memory.addQuickPhrase(text, tie);
              setPhrasesVersion((v) => v + 1);
              if (made) announce("Phrase saved");
              return made !== null;
            }}
            onUpdatePhrase={async (id, text, tie) => {
              const ok = await memory.updateQuickPhrase(id, text, tie);
              setPhrasesVersion((v) => v + 1);
              if (ok) announce("Phrase saved");
              return ok;
            }}
            onRemovePhrase={(id) =>
              void memory.removePhrase(id).then(() => {
                setPhrasesVersion((v) => v + 1);
                announce("Phrase deleted");
              })
            }
            onDone={() => {
              setView("conversation");
              resetFocusToTop();
            }}
          />
          </ScanRegion>
        )}
        {view === "suggestions" && memory && (
          <ScanRegion group="screen">
          <SuggestedNotes
            suggestions={learning.suggestions}
            notes={notes}
            onKeep={(s, draft) => void keepSuggestion(s, draft)}
            onSkip={(id) => {
              void learning.session?.pending.skip(id);
              announce("Skipped");
            }}
            onSkipAll={() => {
              void learning.session?.pending.skipAll();
              announce("Skipped all");
            }}
            onDone={() => {
              setView("conversation");
              resetFocusToTop();
            }}
          />
          </ScanRegion>
        )}
        {view === "voice" && activeProfile && activeVoice && (
          <ScanRegion group="screen">
          <VoiceScreen
            initial={activeVoice}
            name={activeProfile.name}
            voice={voice}
            mode={voiceMode}
            progress={voiceProgress}
            onSave={(v) => void saveVoice(v)}
            onCancel={() => {
              setView("conversation");
              resetFocusToTop();
            }}
          />
          </ScanRegion>
        )}
        {runningScript && activeProfileId && (
          <div className="mx-auto w-full max-w-[54rem] px-4 pt-3" hidden={conversationHidden}>
            <ScriptRunner
              key={`${runningScript.id}:${runningScript.updatedAt}:${scriptRun}`}
              script={runningScript}
              profileId={activeProfileId}
              record={!settings.offTheRecord}
              // Script steps are the person's own prepared words: not learned from, and not saved as phrases.
              onSay={(text, onSaid) => speak(text, { quick: true, savePhrase: false, ledgered: true, onSaid })}
              onStop={stop}
              speaking={state.speaking !== null}
              partnerLineId={lastPartnerTurn?.id ?? null}
              onStepping={setScriptStepping}
              announce={announce}
              onClose={() => {
                setRunningScript(null);
                resetFocusToTop();
              }}
            />
          </div>
        )}
        {/* From 1024 px two columns: the thread on the left (about 60%), the reply tray on the right (40%, at most 520 px). Below, one column with the tray docked to the bottom. */}
        <div className="mx-auto flex min-h-0 w-full max-w-[54rem] flex-1 flex-col gap-3 px-4 pt-3 lg:max-w-[80rem] lg:flex-row lg:gap-6 lg:pb-4 [html[data-side]_&]:flex-row [html[data-side]_&]:gap-4 [html[data-side]_&]:pb-2 min-[72rem]:max-w-[min(80rem,calc(100%-13rem))]" hidden={conversationHidden || (runningScript !== null && scriptStepping)}>
          <Thread
            turns={state.turns}
            partnerName={partnerName}
            partial={state.partnerPartial}
            speaking={state.speaking}
            waiting={voiceWaiting}
            lineNotes={state.lineNotes}
            notPlayed={state.notPlayed}
            onTryAgain={(turn) => {
              dispatch({ type: "dropTurn", id: turn.id });
              speak(turn.text, { quick: true, savePhrase: false });
            }}
            onStop={stop}
            onNewConversation={wide && !side ? newConversation : undefined}
            captionSize={settings.captionSize}
          />
          <Tray>
            <ReplyList
              ref={replyListRef}
              replies={replies}
              slots={capacity.adaptation.options}
              targetPx={capacity.adaptation.targetPx}
              reserve={conversationStarted}
              speaking={state.speaking}
              status={state.status}
              stale={state.stale}
              onSpeak={speak}
              onStop={stop}
              onPrefetch={(text) => voice?.prepareReply(text)}
              aside={<ReactionBar reactions={reactions} reserve={conversationStarted} onReact={(text) => speak(text, { isReaction: true })} />}
              above={<HeldCue line={asking} />}
              below={
                <>
                  <PhraseRow phrases={quickPhrases} onSpeak={(text) => speak(text, { quick: true })} />
                  <PackPhrases packId={packId} onSpeak={(text) => speak(text, { quick: true })} />
                </>
              }
            />
            <FloorBar tone={settings.floorTone} onSay={sayFloorLine} duplicatesOf={reactions.map((r) => r.text)} />
            {/* On a phone the open picker is above the type row, which stays pinned at the tray's bottom edge. */}
            {wordsAboveTyping && keywordsPicker}
            {wordsAboveTyping && voiceStatus}
            <TrayComposer>
            {theySaidOpen && (
              <TheySaidForm
                onSubmit={(text) => {
                  dispatch({ type: "partnerSaid", id: crypto.randomUUID(), text, at: Date.now() });
                  shown.reset();
                  logEvent({ type: "partner_turn_end", at: Date.now() });
                }}
                onClose={(added) => {
                  if (added) {
                    // Added: the keyboard goes away and focus is not sent to the reply box, so the next tap
                    // lands on a reply instead of being spent closing the keyboard (UX-20).
                    (document.activeElement as HTMLElement | null)?.blur();
                    closeTheySaid(false);
                  } else closeTheySaid();
                }}
              />
            )}
            <div hidden={theySaidOpen}>
              <Composer
                value={state.typed}
                onChange={(text) => dispatch({ type: "typed", text })}
                onSpeak={speak}
                onFocusReplies={focusReplies}
                                predictions={
                  predictOn ? (
                    predicted.chips.length ? (
                      <PredictionStrip
                        chips={predicted.chips}
                        onPick={(word) => {
                          const next = predicted.accept(word, state.typed, caret);
                          if (!next) return;
                          dispatch({ type: "typed", text: next.text });
                          setCaretAt({ at: next.caret, value: next.text });
                          setCaretTo({ at: next.caret });
                        }}
                      />
                    ) : null
                  ) : undefined
                }
                onCaret={(at, value) => setCaretAt({ at, value })}
                caretTo={caretTo}
                above={
                  wordsAboveTyping ? (
                    <>
                      <TheySaidButton dense onOpen={openTheySaid} />
                      <WordsToggle dense open={words.open} onToggle={words.toggle} />
                    </>
                  ) : undefined
                }
                before={
                  wordsAboveTyping ? undefined : (
                    <>
                      <TheySaidButton compact={!wide} onOpen={openTheySaid} />
                      {wordsBesideTyping && <WordsToggle open={words.open} onToggle={words.toggle} />}
                    </>
                  )
                }
              />
            </div>
            </TrayComposer>
            {!wordsAboveTyping && keywordsPicker}
            {!wordsAboveTyping && voiceStatus}
          </Tray>
        </div>
      </main>
      <PrivacySheet
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        onConfirm={confirmPrivacy}
        voiceEngine={engineOf(currentChoice)}
        elevenlabs={engineOf(currentChoice) === "server" ? voiceMaker(Boolean(currentChoice.custom), standIn) : false}
        cloudCaptions={settings.cloudCaptions}
        captionService={captionService}
        learning={settings.learning}
      />
      {settingsEverOpened && (
      <SettingsDrawer
        open={settingsOpen}
        onClose={closeSettings}
        theme={settings.theme}
        digitKeys={settings.digitKeys}
        cloudCaptions={settings.cloudCaptions}
        learning={settings.learning}
        joinLines={settings.joinLines}
        floorTone={settings.floorTone}
        autoHold={settings.autoHold}
        buzz={settings.buzz}
        captionSize={settings.captionSize}
        ability={activeProfileId && capacity.ready ? capacity.profile : undefined}
        // Not until the stored card has been read: an editor that opened on the default could save it over what the person wrote.
        emergency={activeProfileId && emergency.loaded ? emergency.card : undefined}
        emergencyFor={activeProfileId ?? undefined}
        emergencyUnreadable={emergency.failed}
        onEmergencyRetry={emergency.retry}
        onEmergency={(card) => void emergency.save?.(card).catch(() => dispatch({ type: "notice", text: SAVE_FAILED }))}
        onAbility={(next) => void capacity.changeProfile(next)}
        research={{ profileId: activeProfileId, kv: registry?.keyValue }}
        voiceLabel={settingsVoice ? describeVoice(settingsVoice) : undefined}
        voiceEngine={engineOf(currentChoice)}
        voiceBasic={voiceMode === "basic"}
        voiceChoice={settingsVoice ?? undefined}
        onVoiceChoice={settingsVoice ? saveVoiceInPlace : undefined}
        onVoice={
          settingsVoice
            ? () => {
                afterSettings.current = () => leaveConversation("voice");
                setSettingsOpen(false);
              }
            : undefined
        }
        onTheme={setTheme}
        onDigitKeys={setDigitKeys}
        onCloudCaptions={setCloudCaptions}
        onLearning={toggleLearning}
        onJoinLines={setJoinLines}
        onFloorTone={setFloorTone}
        onAutoHold={setAutoHold}
        onBuzz={setBuzz}
        onCaptionSize={setCaptionSize}
        metricsLog={settings.metricsLog}
        onMetricsLog={setMetricsLog}
        stats={metrics.summary}
        gaps={gaps}
        onClearStats={() => {
          metrics.clear();
          clearGaps();
          setGaps([]);
        }}
      />
      )}
    </div>
    </ScanProvider>
    </CapacityProvider>
  );
}
