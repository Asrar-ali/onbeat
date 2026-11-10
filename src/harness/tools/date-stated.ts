import { parseLocal } from "@/lib/local-time";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_MS = 24 * 60 * 60_000;

const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** Every month and day written in the text, as "month-day": "3 Nov", "November 3rd", "2026-11-03", "3/11" or "11/3" (both orders). */
function monthDaysIn(text: string): Set<string> {
  const found = new Set<string>();
  const add = (month: number, day: number) => {
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) found.add(`${month}-${day}`);
  };
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`, "gi"))) add(monthOf(m[2]), Number(m[1]));
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi"))) add(monthOf(m[1]), Number(m[2]));
  for (const m of text.matchAll(/\b\d{4}-(\d{2})-(\d{2})(?!\d)/g)) add(Number(m[1]), Number(m[2]));
  for (const m of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})(?:[/.]\d{2,4})?\b/g)) {
    add(Number(m[1]), Number(m[2]));
    add(Number(m[2]), Number(m[1]));
  }
  return found;
}

/**
 * True when the day of an appointment start ("2026-11-03T14:30") is a day the person named in `texts`
 * (what they typed, or a document or another person's words they were warned about): by month and day,
 * or, within the next two weeks of their own clock, by a weekday name, "today" or "tomorrow". Without
 * their clock only a written month and day count.
 */
export function dateStated(start: string, texts: string[], localNow?: string): boolean {
  const date = parseLocal(start);
  if (!date) return false;
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const all = texts.join("\n");
  if (monthDaysIn(all).has(`${month}-${day}`)) return true;

  const now = localNow ? parseLocal(localNow) : null;
  if (!now) return false;
  const ahead = Math.round((Date.UTC(date.getUTCFullYear(), month - 1, day) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY_MS);
  if (ahead < 0 || ahead > 14) return false;
  const lower = all.toLowerCase();
  if (ahead === 0 && /\btoday\b/.test(lower)) return true;
  if (ahead === 1 && /\btomorrow\b/.test(lower)) return true;
  const weekday = WEEKDAYS[date.getUTCDay()];
  return new RegExp(`\\b${weekday}s?\\b`).test(lower);
}
