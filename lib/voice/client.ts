"use client";

import { getAudioContext } from "../audio";
import { clipUrl } from "./clips";
import { speakOnDevice, stopDevice } from "./device";
import type { Lang } from "./templates";

// ---------------------------------------------------------------------------
// Speaking, in this order: 1. a ready-made clip  2. Sarvam via /api/tts (cached by text+lang at
// every layer)  3. the device's own voice. 1 and 2 play through the AudioContext unlocked by
// the "Turn on voice" tap. Sarvam credits are limited: a line that has loaded is never requested again.
// ---------------------------------------------------------------------------
const loaded = new Map<string, Promise<AudioBuffer>>();
let chain: Promise<void> = Promise.resolve();
let turn = 0; // bumped by stopSpeaking: lines queued before it are dropped
let playing: AudioBufferSourceNode | null = null;

// Who is speaking right now, for the label on the phone: Sarvam's AI voice or the phone's own
let speaker: "ai" | "phone" | null = null;
const watchers = new Set<() => void>();
const setSpeaker = (s: typeof speaker) => {
  speaker = s;
  watchers.forEach((f) => f());
};
export const speakingNow = () => speaker;
export const watchSpeaking = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};

function load(text: string, lang: Lang): Promise<AudioBuffer> {
  const key = `${lang}|${text}`;
  const hit = loaded.get(key);
  if (hit) return hit;
  const get = async (url: string) => {
    const ac = getAudioContext();
    if (!ac) throw new Error("Audio is not supported on this device");
    const r = await fetch(url);
    if (!r.ok) throw new Error(`voice failed (${r.status})`);
    return ac.decodeAudioData(await r.arrayBuffer());
  };
  const audio = get(clipUrl(text, lang) ?? `/api/tts?lang=${lang}&text=${encodeURIComponent(text)}`);
  loaded.set(key, audio);
  audio.catch(() => loaded.delete(key)); // a failure may be tried again later
  return audio;
}

function play(buf: AudioBuffer): Promise<void> {
  const ac = getAudioContext()!;
  return new Promise((resolve) => {
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.onended = () => {
      if (playing === src) playing = null;
      resolve();
    };
    playing = src;
    src.start();
  });
}

/**
 * Queue a line; lines play one after another. Resolves when this line has finished, and never fails.
 * `english` is the same line in English, for a device that has no voice in `lang`.
 */
export function speak(text: string, lang: Lang, english: string): Promise<void> {
  const mine = turn;
  const next = chain.then(async () => {
    if (mine !== turn) return;
    const ac = getAudioContext();
    if (ac?.state === "suspended") await ac.resume().catch(() => {});
    const buf = await load(text, lang).catch(() => null);
    if (mine !== turn) return;
    setSpeaker(buf ? "ai" : "phone");
    try {
      if (buf) await play(buf);
      else await speakOnDevice(text, lang, english, () => mine === turn);
    } finally {
      setSpeaker(null);
    }
  });
  chain = next.catch((e) => console.warn("[voice]", e));
  return chain;
}

/** Stop the current line and drop everything queued so far. */
export function stopSpeaking() {
  turn++;
  playing?.stop();
  stopDevice();
}

/** Start downloading audio early so it plays instantly later. */
export function prefetch(text: string, lang: Lang) {
  load(text, lang).catch(() => {});
}

// ---------------------------------------------------------------------------
// Listening: record with MediaRecorder (works in the installed iPhone app), then
// decode and re-encode as 16 kHz mono WAV so the speech API gets one clean format.
// ---------------------------------------------------------------------------
export type Recording = { stop: () => Promise<{ base64: string; seconds: number }> };

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't use the microphone.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  return {
    stop: () =>
      new Promise((resolve, reject) => {
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          try {
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/mp4" });
            const ac = getAudioContext() ?? new AudioContext();
            const audio = await ac.decodeAudioData(await blob.arrayBuffer());
            const wav = toWav16k(audio);
            resolve({ base64: bytesToBase64(wav), seconds: audio.duration });
          } catch (e) {
            reject(e);
          }
        };
        rec.stop();
      }),
  };
}

function toWav16k(audio: AudioBuffer): Uint8Array {
  const rate = 16000;
  const src = audio.getChannelData(0);
  const ratio = audio.sampleRate / rate;
  const n = Math.floor(src.length / ratio);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, src[Math.floor(i * ratio)]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------
function urlBase64ToUint8Array(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupport(): "ok" | "install" | "unsupported" {
  if (typeof window === "undefined") return "unsupported";
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return standalone ? "unsupported" : "install";
  return "ok";
}

export async function currentPush(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok") return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function enablePush(lang: Lang): Promise<void> {
  if (pushSupport() !== "ok") throw new Error("Add SafeDebit to your Home Screen first (Share > Add to Home Screen), then open it from there.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them in Settings > Notifications > SafeDebit.");
  const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
  await navigator.serviceWorker.ready;
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) throw new Error("Push is not configured on the server.");
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), language: lang }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Could not save the subscription");
}

export async function disablePush(): Promise<void> {
  const sub = await currentPush();
  if (!sub) return;
  await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  await sub.unsubscribe();
}
