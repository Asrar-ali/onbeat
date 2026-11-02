/** Where one profile's scripts live, next to `profile:<id>` in the same store. */
export const scriptsKey = (profileId: string) => `scripts:${profileId}`;
