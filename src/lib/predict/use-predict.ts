"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyValue } from "@/lib/profiles/kv";
import type { Prediction } from "./model";
import type { Predictor } from "./predictor";

type Engine = typeof import("./engine");

interface Options {
  enabled: boolean;
  kv: KeyValue | null;
  profileId: string | null;
  /** Learn nothing while true. */
  offTheRecord: boolean;
  /** The saved phrases are known (memory has loaded): a start the first time. */
  ready: boolean;
  phrases?: () => string[];
  text: string;
  /** Where the caret is in `text`. */
  caret: number;
}

/**
 * Up to three word suggestions for what is typed, from this device only. The engine (model, word list, saved counts)
 * is fetched in one piece when typing starts, so none of it is in the first page.
 */
export function usePredict({ enabled, kv, profileId, offTheRecord, ready, phrases, text, caret }: Options) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [opened, setOpened] = useState<{ id: string; predictor: Predictor } | null>(null);
  const [version, setVersion] = useState(0);
  const record = useRef(!offTheRecord);
  const phrasesRef = useRef(phrases);
  useEffect(() => {
    record.current = !offTheRecord;
    phrasesRef.current = phrases;
  });

  const typing = text !== "";
  useEffect(() => {
    if (!enabled || !typing || engine) return;
    let alive = true;
    void import("./engine").then((e) => alive && setEngine(e)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled, typing, engine]);

  useEffect(() => {
    if (!enabled || !engine || !kv || !profileId || !ready) return;
    let alive = true;
    let made: Predictor | null = null;
    void engine.Predictor.open(kv, profileId, () => record.current, phrasesRef.current?.() ?? [])
      .then((predictor) => {
        made = predictor;
        if (alive) setOpened({ id: profileId, predictor });
        else predictor.close();
      })
      .catch(() => {});
    return () => {
      alive = false;
      made?.close();
    };
  }, [enabled, engine, kv, profileId, ready]);

  const predictor = opened && opened.id === profileId ? opened.predictor : null;

  const chips = useMemo<Prediction[]>(() => {
    if (!enabled || !engine) return [];
    // `version` changes when the model learns, so the next chips use it.
    void version;
    return engine.predict(predictor?.model ?? { version: 1, uni: {}, bi: {} }, engine.SEED_WORDS, engine.STARTERS, text, caret);
  }, [enabled, engine, predictor, text, caret, version]);

  const accept = useCallback((word: string, at: string, atCaret: number) => engine?.applyPrediction(at, word, atCaret) ?? null, [engine]);

  const learnLine = useCallback(
    (line: string) => {
      if (!enabled || !predictor) return;
      void predictor.learn(line).then((changed) => changed && setVersion((v) => v + 1));
    },
    [enabled, predictor],
  );

  return { chips, accept, learnLine };
}
