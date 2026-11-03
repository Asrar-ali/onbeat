/** How big a script may be. Shared by the store and by the script.prepare tool, so what the helper proposes is always something the store accepts. */
export const SCRIPT_LIMITS = { title: 80, step: 300, steps: 30, scripts: 50 } as const;
