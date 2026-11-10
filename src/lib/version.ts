/** The version in package.json, put in at build time by next.config.ts; "dev" when it isn't (tests). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
