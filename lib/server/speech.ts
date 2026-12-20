import "server-only";
import type { Lang } from "../voice/templates";
import { whisper } from "./groq";
import { stt } from "./sarvam";

/** Speech to text: Sarvam first, then Groq Whisper in the language chosen in Settings. */
export async function transcribe(audio: Buffer, mime: string, lang: Lang): Promise<{ transcript: string; lang: Lang }> {
  try {
    const r = await stt(audio, mime);
    return { transcript: r.transcript, lang: r.lang ?? lang };
  } catch (e) {
    console.warn("[speech] Sarvam failed, trying Whisper:", e instanceof Error ? e.message : "unknown error");
  }
  try {
    return { transcript: await whisper(audio, mime, lang), lang };
  } catch (e) {
    console.warn("[speech] Whisper failed:", e instanceof Error ? e.message : "unknown error");
    throw new Error("I couldn't listen just now. Please type it instead.");
  }
}
