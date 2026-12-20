// The phone's own voice: used when there is no ready-made clip and Sarvam can't be reached.
// Speaks the chosen language if the device has a voice for it, otherwise the same line in English.
// Never rejects: at worst it stays silent, and the line is on the screen anyway.

import { SARVAM_LANG, type Lang } from "./templates";

export function pickVoice<V extends { lang: string }>(voices: V[], lang: Lang): V | undefined {
  const code = (v: V) => v.lang.replace("_", "-").toLowerCase();
  return voices.find((v) => code(v) === SARVAM_LANG[lang].toLowerCase()) ?? voices.find((v) => code(v).split("-")[0] === lang);
}

/** The list can be empty until the browser has loaded it. */
async function voicesOf(s: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  for (let i = 0; i < 10 && !s.getVoices().length; i++) await new Promise((ok) => setTimeout(ok, 100));
  return s.getVoices();
}

let current: SpeechSynthesisUtterance | null = null; // kept so the browser can't discard it mid-sentence
let finish: (() => void) | null = null;

export async function speakOnDevice(text: string, lang: Lang, english: string, stillWanted: () => boolean = () => true): Promise<void> {
  try {
    const s = globalThis.speechSynthesis;
    if (!s) return;
    const voices = await voicesOf(s);
    if (!stillWanted()) return;
    const own = pickVoice(voices, lang);
    const voice = own ?? pickVoice(voices, "en");
    const u = new SpeechSynthesisUtterance(own ? text : english);
    u.lang = voice?.lang ?? "en-IN";
    if (voice) u.voice = voice;
    await new Promise<void>((resolve) => {
      // some browsers never report the end: don't block the next line for ever
      const limit = setTimeout(resolve, 4000 + u.text.length * 120);
      finish = () => {
        clearTimeout(limit);
        resolve();
      };
      u.onend = u.onerror = finish;
      current = u;
      s.speak(u);
    });
  } catch (e) {
    console.warn("[voice] device speech failed", e);
  } finally {
    current = finish = null;
  }
}

export function stopDevice() {
  if (!current) return;
  globalThis.speechSynthesis?.cancel();
  finish?.();
}

/** iPhone lets a page speak later only if it has spoken once from a tap. */
export function unlockDevice() {
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    globalThis.speechSynthesis?.speak(u);
  } catch {}
}
