import { version } from "../../../package.json";

/** The app's version for reports and the health page: package version, plus the short commit when the host sets one. */
export const APP_VERSION: string = (() => {
  const commit = process.env.NEXT_PUBLIC_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA;
  return commit && /^[0-9a-f]{7,40}$/i.test(commit) ? `${version}+${commit.slice(0, 7)}` : version;
})();
