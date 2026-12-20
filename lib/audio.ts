"use client";

import { unlockDevice } from "./voice/device";

/**
 * iPhone blocks audio until the user taps once. unlockAudio() must be called
 * from a tap handler: it plays a tiny silent clip and resumes a shared
 * AudioContext so later phases can play voice alerts without another tap.
 */

const SESSION_KEY = "sd_voice_alerts";
let ctx: AudioContext | null = null;

function silentWavUrl(): string {
  // 0.1s of 8 kHz mono 8-bit silence
  const samples = 800;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128); // 8-bit silence midpoint
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

export function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

export async function unlockAudio(): Promise<boolean> {
  unlockDevice();
  try {
    const ac = getAudioContext();
    if (ac) {
      if (ac.state === "suspended") await ac.resume();
      const src = ac.createBufferSource();
      src.buffer = ac.createBuffer(1, 1, 22050);
      src.connect(ac.destination);
      src.start(0);
    }
    const url = silentWavUrl();
    const el = new Audio(url);
    el.setAttribute("playsinline", "");
    await el.play();
    URL.revokeObjectURL(url);
    sessionStorage.setItem(SESSION_KEY, "1");
    window.dispatchEvent(new Event("sd-voice"));
    return true;
  } catch (err) {
    console.warn("[audio] unlock failed", err);
    return false;
  }
}

export function disableVoice() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {}
  window.dispatchEvent(new Event("sd-voice"));
}

export function voiceAlertsEnabled(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

/** Short two-tone chime, used to confirm alerts are working. */
export function playChime() {
  const ac = getAudioContext();
  if (!ac || ac.state !== "running") return;
  const now = ac.currentTime;
  [880, 1320].forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + i * 0.12);
    gain.gain.exponentialRampToValueAtTime(0.2, now + i * 0.12 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.25);
    osc.connect(gain).connect(ac.destination);
    osc.start(now + i * 0.12);
    osc.stop(now + i * 0.12 + 0.3);
  });
}
