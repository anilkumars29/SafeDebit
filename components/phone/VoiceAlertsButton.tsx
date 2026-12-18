"use client";

import { useState, useSyncExternalStore } from "react";
import { playChime, unlockAudio, voiceAlertsEnabled } from "@/lib/audio";

const noSubscribe = () => () => {};

export default function VoiceAlertsButton() {
  // sessionStorage only exists in the browser; server snapshot is "off"
  const stored = useSyncExternalStore(noSubscribe, voiceAlertsEnabled, () => false);
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const on = unlocked ?? stored;

  const enable = async () => {
    const ok = await unlockAudio();
    setUnlocked(ok);
    setFailed(!ok);
    if (ok) playChime();
  };

  return (
    <button
      onClick={enable}
      className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition ${
        on ? "bg-emerald-50 text-emerald-700" : "bg-sky/10 text-navy active:bg-sky/20"
      }`}
    >
      <span className="text-lg" aria-hidden>
        {on ? "🔊" : "🔈"}
      </span>
      <span className="flex-1">
        {on ? "Voice alerts on" : "Turn on voice alerts"}
        <span className="block text-xs font-normal opacity-70">
          {failed ? "Couldn't enable sound. Check the silent switch and tap again." : on ? "Tap to test the chime" : "One tap lets SafeDebit speak to you"}
        </span>
      </span>
    </button>
  );
}
