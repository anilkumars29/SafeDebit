// Pre-generated audio for the hero story: public/voice/<id>.mp3. The id comes from the exact words,
// so a clip can only ever play for the sentence it was made from.
import made from "./clips.json";
import asked from "./clips-ask.json";
import type { Lang } from "./templates";

/** Short stable id of a line (cyrb53). */
export function clipId(text: string, lang: Lang): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${lang}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

const CLIPS = new Set<string>(made);
/** Answers to the hero question (Afford Check, English only), in their own folder. */
const ASKED = new Set<string>(asked);
/** Address of the ready-made audio for this line, or null. */
export const clipUrl = (text: string, lang: Lang) => (CLIPS.has(clipId(text, lang)) ? `/voice/${clipId(text, lang)}.mp3` : ASKED.has(clipId(text, lang)) ? `/voice-ask/${clipId(text, lang)}.mp3` : null);
