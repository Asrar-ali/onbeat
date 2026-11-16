/** The parts of Settings, each folded under its own heading so the panel stays short. */
export type SettingsSectionId = "look" | "voice" | "choose" | "emergency" | "replies" | "abilities" | "privacy" | "about";

export const ALL_SETTINGS_SECTIONS: SettingsSectionId[] = ["look", "voice", "choose", "emergency", "replies", "abilities", "privacy", "about"];

/** Which parts are open. Kept for the page's life, so Settings opens the way it was left (not in storage: nothing about a person is saved). */
let remembered: SettingsSectionId[] = ["look"];

export const openSettingsSections = (): SettingsSectionId[] => remembered;
export const rememberSettingsSections = (ids: SettingsSectionId[]): void => {
  remembered = ids;
};
/** The next time Settings opens, this part is open (the profile menu's Research study row uses it). */
export const showSettingsSection = (id: SettingsSectionId): void => {
  if (!remembered.includes(id)) remembered = [...remembered, id];
};

/**
 * A switch lights the radio or checkbox itself, and a native radio can be see-through over its label, so the
 * visible row or segment draws the highlight too (same look as [data-scan="item"] in globals.css).
 */
export const SCAN_LIT =
  "has-[input[data-scan=item]]:outline-[6px] has-[input[data-scan=item]]:outline-cue has-[input[data-scan=item]]:outline-offset-[3px] has-[input[data-scan=item]]:shadow-[0_0_0_3px_var(--ink)]";
