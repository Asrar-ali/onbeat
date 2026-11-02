/**
 * Dates and times on a person's own clock, as "2026-11-03T14:30": no time zone, no seconds. The same
 * text means the same wall-clock time wherever it is read. Calculations are done in UTC only so that
 * the clock and the calendar never shift.
 */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** The text of a local date and time, or null when it is not a real one (2026-02-30, 25:00). */
export function parseLocal(text: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi));
  const same = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && date.getUTCHours() === h && date.getUTCMinutes() === mi;
  return same ? date : null;
}

/** The clock on this device right now, as local text. */
export function localNowText(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** "Tuesday, 3 November 2026 at 2:30 pm". */
export function whenInWords(d: Date): string {
  const h = d.getUTCHours();
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} at ${h % 12 || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? "am" : "pm"}`;
}

/** "Tuesday, 3 November 2026". */
export function dayInWords(d: Date): string {
  return whenInWords(d).split(" at ")[0];
}
