/** Where one profile's abilities and daily energy live, next to `profile:<id>` in the same store. */
export const abilityKey = (profileId: string) => `ability:${profileId}`;
export const energyKey = (profileId: string, day: string) => `energy:${profileId}:${day}`;
/** The first day this profile was opened here: no energy question that day, so the first spoken line comes first. */
export const firstDayKey = (profileId: string) => `first-day:${profileId}`;
