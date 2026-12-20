"use client";

import { useRef, useState, type ReactNode } from "react";
import type { AskAi } from "@/lib/ai/explain";
import type { AffordIntent, Intent } from "@/lib/pay/resolve";
import type { Turn } from "@/lib/ask/spending";
import { startRecording, type Recording } from "@/lib/voice/client";
import type { Lang } from "@/lib/voice/templates";
import { Icon, Sheet, setPref, usePref } from "./ui";

/** `ai` = which AI had a part in hearing and understanding it */
export type AskReply = { ai?: AskAi } & (
  | { kind: "answer"; transcript: string; lang: Lang; tool: string; answer: string; /** the same answer in English, for a phone with no voice in this language */ english: string; source: "llm" | "template"; list?: { date: string; name: string; amount: number }[] }
  | { kind: "intent"; transcript: string; lang: Lang; intent: Intent }
);

/** One conversation with /api/ask. Remembers the last spending question, so follow-ups keep their subject. */
export function useAsk(lang: Lang, unfinished?: AffordIntent) {
  // an Afford Check with no amount yet: the next sentence may be just the amount
  const open = (i: AffordIntent): Turn => ({ tool: i.kind, args: { ...(i.item ? { item: i.item } : {}), ...(i.monthly ? { emi: "yes" } : {}) } });
  const prev = useRef<Turn | null>(unfinished ? open(unfinished) : null);
  return async (payload: { text?: string; audio?: string }): Promise<AskReply> => {
    const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, lang, mime: "audio/wav", prev: prev.current }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "Something went wrong");
    if (j.kind === "answer" && ["spendByCategory", "compareSpending", "topMerchants", "transactionsFor"].includes(j.tool)) prev.current = { tool: j.tool, args: j.args };
    else if (j.intent?.kind === "affordability_check" && !j.intent.amount) prev.current = open(j.intent);
    else if (prev.current?.tool === "affordability_check") prev.current = null;
    return j as AskReply;
  };
}

/** Tap to talk, tap again to send. Explains the microphone once before iOS asks for permission. */
export function useMic(onAudio: (base64: string) => void, onError: (message: string) => void): { recording: boolean; tap: () => void; sheet: ReactNode } {
  const [rec, setRec] = useState<Recording | null>(null);
  const [explain, setExplain] = useState(false);
  const micOk = usePref("sd_mic_explained") === "yes";
  const start = async () => {
    try {
      setRec(await startRecording());
    } catch (e) {
      onError(`Microphone not available: ${e instanceof Error ? e.message : e}. On iPhone: Settings > Safari > Microphone, or allow it when asked.`);
    }
  };
  const tap = async () => {
    if (!rec) return micOk ? start() : setExplain(true);
    setRec(null);
    try {
      const { base64, seconds } = await rec.stop();
      if (seconds >= 0.6) onAudio(base64);
    } catch (e) {
      onError(`Couldn't use the recording: ${e instanceof Error ? e.message : e}`);
    }
  };
  const sheet = (
    <Sheet open={explain} onClose={() => setExplain(false)} title="Use your microphone?">
      <p className="text-sm text-ink">SafeDebit needs your microphone to hear you. Your voice is sent only to turn speech into text, and is not stored.</p>
      <p className="mt-2 text-xs text-muted">Your iPhone will ask for permission next. Tap Allow.</p>
      <button
        onClick={() => {
          setPref("sd_mic_explained", "yes");
          setExplain(false);
          start();
        }}
        className="mt-4 w-full rounded-2xl bg-sky py-3 font-bold text-white"
      >
        Continue
      </button>
    </Sheet>
  );
  return { recording: !!rec, tap, sheet };
}

/** Mic button plus a text box, the same in Ask SafeDebit and Pay by voice. */
export function AskBar({ mic, busy, onText, placeholder }: { mic: { recording: boolean; tap: () => void }; busy: boolean; onText: (t: string) => void; placeholder: string }) {
  const [text, setText] = useState("");
  return (
    <div className="mt-3 flex items-center gap-2">
      <button
        onClick={mic.tap}
        disabled={busy}
        aria-label={mic.recording ? "Stop and send" : "Ask by voice"}
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow disabled:opacity-40 ${mic.recording ? "animate-pulse bg-bad" : "bg-sky"}`}
      >
        <Icon name={mic.recording ? "send" : "mic"} className="h-6 w-6" />
      </button>
      <form
        className="flex min-w-0 flex-1 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || busy) return;
          onText(text.trim());
          setText("");
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={mic.recording ? "Listening… tap to send" : placeholder}
          className="h-12 min-w-0 flex-1 rounded-full border border-slate-200 bg-page px-4 text-base outline-none focus:border-sky"
        />
        <button type="submit" disabled={!text.trim() || busy} aria-label="Send" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy text-white disabled:opacity-30">
          <Icon name="send" className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}
