import type { KeyValue } from "@/lib/profiles/kv";
import { predictKey } from "./keys";
import { onRetire } from "./retire";
import { emptyModel, isEmpty, learn, type Model } from "./model";

/** One profile's word counts: loaded from this device, learned from the person's own lines, saved back. */
export class Predictor {
  private constructor(
    private readonly kv: KeyValue,
    private readonly profileId: string,
    private current: Model,
    /** Asked every time before learning, so turning on "off the record" stops it at once. */
    private readonly allowed: () => boolean,
  ) {
    this.forget = onRetire(profileId, () => this.close());
  }

  private closed = false;
  private readonly forget: () => void;

  static async open(kv: KeyValue, profileId: string, allowed: () => boolean, existing: readonly string[] = []): Promise<Predictor> {
    let model = emptyModel();
    try {
      const saved = await kv.get<Model>(predictKey(profileId));
      if (saved?.version === 1) model = saved;
    } catch {
      // Unreadable: start again from nothing.
    }
    const predictor = new Predictor(kv, profileId, model, allowed);
    // First time on this device: the phrases the person already saved are a start.
    if (isEmpty(model) && existing.length && allowed()) {
      for (const text of existing) predictor.current = learn(predictor.current, text);
      await predictor.save();
    }
    return predictor;
  }

  /** Stops this predictor from learning or saving, for a deleted profile or a closed screen. */
  close(): void {
    this.closed = true;
    this.forget();
  }

  get model(): Model {
    return this.current;
  }

  /** Learns the person's own line. Nothing when learning is not allowed (off the record). */
  async learn(text: string): Promise<boolean> {
    if (this.closed || !this.allowed()) return false;
    const next = learn(this.current, text);
    if (next === this.current) return false;
    this.current = next;
    await this.save();
    return true;
  }

  private async save(): Promise<void> {
    if (this.closed) return;
    try {
      await this.kv.set(predictKey(this.profileId), this.current);
    } catch {
      // Storage full or blocked: it still works for this visit.
    }
  }
}
