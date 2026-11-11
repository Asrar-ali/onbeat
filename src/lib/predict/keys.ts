/** Where one profile's word counts live, next to `profile:<id>` in the same store. */
export const predictKey = (profileId: string) => `predict:${profileId}`;
