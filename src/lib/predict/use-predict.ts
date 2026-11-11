"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyValue } from "@/lib/profiles/kv";
import { predict, type Prediction } from "./model";
import { Predictor } from "./predictor";
import { loadSeed, STARTERS } from "./seed";

interface Options {
  enabled: boolean;
  kv: KeyValue | null;
  profileId: string | null;
  /** Learn nothing while true. */
  offTheRecord: boolean;
  /** The saved phrases, a start the first time. Read once, when this profile is opened. */
  phrases?: () => string[];
  text: string;
}

/** Up to three word suggestions for what is typed, from this device only, and a way to teach it a spoken line. */
export function usePredict({ enabled, kv, profileId, offTheRecord, phrases, text }: Options) {
  const [seed, setSeed] = useState<readonly string[] | null>(null);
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
    // The word list is fetched when typing starts, not before the first interaction.
    if (!enabled || !typing) return;
    let alive = true;
    void loadSeed().then((s) => alive && setSeed(s)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled, typing]);

  useEffect(() => {
    if (!enabled || !kv || !profileId) return;
    let alive = true;
    void Predictor.open(kv, profileId, () => record.current, phrasesRef.current?.() ?? [])
      .then((predictor) => alive && setOpened({ id: profileId, predictor }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled, kv, profileId]);

  const predictor = opened && opened.id === profileId ? opened.predictor : null;

  const chips = useMemo<Prediction[]>(() => {
    if (!enabled || !seed) return [];
    // `version` changes when the model learns, so the next chips use it.
    void version;
    return predict(predictor?.model ?? { version: 1, uni: {}, bi: {} }, seed, STARTERS, text);
  }, [enabled, seed, predictor, text, version]);

  const learnLine = useCallback(
    (line: string) => {
      if (!enabled || !predictor) return;
      void predictor.learn(line).then((changed) => changed && setVersion((v) => v + 1));
    },
    [enabled, predictor],
  );

  return { chips, learnLine };
}
