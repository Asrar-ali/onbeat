/**
 * The number to call for help, from the device's language and region. It is looked up each time and
 * never fixed in a screen, so a phone set to another country offers that country's number.
 *
 * `CA` and `US` use 911, `GB` 999, `AU` 000, and the EU and India 112. Any other region, and a locale
 * with no region at all, gets 112, which most mobile networks route to the local service.
 */
const BY_REGION: Record<string, string> = {
  CA: "911",
  US: "911",
  GB: "999",
  AU: "000",
  IN: "112",
};

export const DEFAULT_EMERGENCY_NUMBER = "112";

/** The two-letter region of a locale such as "en-CA", "zh-Hans-CA" or "en_GB", upper case; "" when it has none. */
export function regionOf(locale: string): string {
  const tags = locale.trim().split(/[-_]/).slice(1);
  for (const tag of tags) {
    // A single-letter tag starts an extension ("u-ca-gregory"); the region comes before it.
    if (tag.length === 1) break;
    if (/^[A-Za-z]{2}$/.test(tag)) return tag.toUpperCase();
  }
  return "";
}

export function emergencyNumber(locale: string): string {
  return BY_REGION[regionOf(locale)] ?? DEFAULT_EMERGENCY_NUMBER;
}
