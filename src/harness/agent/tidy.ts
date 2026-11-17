/**
 * What OnBeat's own chat text may not show: an internal id ("s_27ec769e-...") the model copied from
 * a tool result, and an empty list item or a number left hanging where the reply was cut off.
 * Pure, applied to the text the person sees.
 */

/** A prefixed id (s_, n_, c_ followed by a uuid, or its start when cut off) or a bare uuid. */
const ID = /\b[a-z]{1,4}_[0-9a-f]{8}(?:-[0-9a-f]{1,12})*\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** Words that only introduce an id: "with the ID s_...", "(ID: s_...)", "Your script id is s_...". */
const LABEL = new RegExp(
  String.raw`[,(]?\s*\b(?:with|under|using|as|and|has|have)?\s*(?:the |its |your |an? )?(?:[a-z]+ )?(?:ID|identifier)\b\s*(?:is|of|number|:|=)?\s*[“"'\x60(]*(?:${ID.source})[”"'\x60)]*`,
  "gi",
);
const SENTENCES = /[^.!?\n]+(?:[.!?]+|\n|$)/g;

function withoutIds(text: string): string {
  if (!new RegExp(ID.source, "i").test(text)) return text;
  const kept: string[] = [];
  for (const sentence of text.match(SENTENCES) ?? []) {
    if (!new RegExp(ID.source, "i").test(sentence)) {
      kept.push(sentence);
      continue;
    }
    const s = sentence.replace(LABEL, "").replace(ID, "").replace(/[“"'`]{2}/g, "").replace(/\(\s*\)/g, "").replace(/ {2,}/g, " ").replace(/\s+([.!?,])/g, "$1");
    // What is left is nothing, or a stub with no words.
    if (!/\p{L}{2,}/u.test(s) || /^\s*(?:your|the)\s+\w+\s*[.!?]*\s*$/i.test(s)) continue;
    kept.push(/^\s/.test(sentence) && !/^\s/.test(s) ? ` ${s}` : s);
  }
  return kept.join("").replace(/[ \t]+$/gm, "");
}

/** A list line with a marker and nothing after it. */
const EMPTY_ITEM = /^[ \t]*(?:\d+[.)]|[-*•])[ \t]*$/;

function withoutEmptyItems(text: string): string {
  let out = text
    .split("\n")
    .filter((line) => !EMPTY_ITEM.test(line))
    .join("\n");
  // A one-line list cut off after its last number ("1. Hi. 2. Wait. 3."): only where a list has started.
  if (/(?:^|\s)1[.)]\s+\S/.test(out)) out = out.replace(/\s+\d+[.)]\s*$/, "");
  return out;
}

/** The text with internal ids taken out and empty list items dropped. Text with neither comes back unchanged. */
export function tidyReply(text: string): string {
  return withoutEmptyItems(withoutIds(text));
}
