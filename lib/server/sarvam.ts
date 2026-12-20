import "server-only";
import { SARVAM_LANG, type Lang } from "../voice/templates";

const KEY = () => {
  const k = process.env.SARVAM_API_KEY;
  if (!k) throw new Error("SARVAM_API_KEY is not set");
  return k;
};

// Generated audio cached by language + text (per server instance; the CDN caches the GET too)
const ttsCache = new Map<string, Buffer>();

export async function tts(text: string, lang: Lang): Promise<Buffer> {
  const key = `${lang}|${text}`;
  const hit = ttsCache.get(key);
  if (hit) return hit;
  const r = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": KEY(), "content-type": "application/json" },
    body: JSON.stringify({ text, target_language_code: SARVAM_LANG[lang] }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new Error(`Sarvam TTS ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { audios: string[] };
  const audio = Buffer.from(j.audios[0], "base64");
  if (ttsCache.size > 300) ttsCache.clear();
  ttsCache.set(key, audio);
  return audio;
}

/** Speech to text; detects Kannada / Hindi / English automatically. */
export async function stt(audio: Buffer, mime = "audio/wav"): Promise<{ transcript: string; lang: Lang | null }> {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(audio)], { type: mime }), mime.includes("wav") ? "q.wav" : "q.m4a");
  fd.append("model", "saarika:v2.5");
  fd.append("language_code", "unknown");
  const r = await fetch("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": KEY() }, body: fd, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Sarvam STT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { transcript: string; language_code?: string };
  const code = (j.language_code ?? "").slice(0, 2);
  return { transcript: j.transcript, lang: code === "kn" || code === "hi" || code === "en" ? code : null };
}
