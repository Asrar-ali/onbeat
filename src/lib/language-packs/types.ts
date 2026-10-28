export interface Reaction {
  id: string;
  text: string;
  /**
   * The chip answers a question with a yes, a no or an agreement ("Yes", "I agree", "Same here"). It is
   * left out when the question is about health, identity or consent to care: nobody should consent by a tap.
   */
  answers?: boolean;
}

export interface VoiceOption {
  id: string;
  label: string;
  /** Written description for people who can't hear the sample. */
  description: string;
}

export interface LanguagePack {
  id: string;
  name: string;
  tier: "generative" | "retrieval-only";
  bcp47: string;
  /** Speech recognition model (Transformers.js id) for the partner's speech. */
  asrModel: string;
  maxWords: number;
  simpleMaxWords: number;
  reactions: Reaction[];
  voices: VoiceOption[];
  defaultVoice: string;
}
