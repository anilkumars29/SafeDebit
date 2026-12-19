"use client";

import { useEffect, useRef, useState } from "react";
import type { SimView, UpcomingDue } from "@/lib/sim";
import { inr, shortDate } from "@/lib/format";
import { setSimFlags } from "@/lib/supabase/sim";
import { speak, startRecording, type Recording } from "@/lib/voice/client";
import type { Lang } from "@/lib/voice/templates";
import { Icon, SectionTitle, Sheet, Skeleton, setPref, usePref } from "../ui";

const TYPE_LABEL: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "Insurance", utility: "Bill", subscription: "Subscription" };
const CHIP: Record<NonNullable<UpcomingDue["status"]>, { label: string; cls: string }> = {
  covered: { label: "Covered", cls: "bg-ok/15 text-[#128a55]" },
  bridged: { label: "Covered · bridge", cls: "bg-sky/15 text-navy" },
  at_risk: { label: "At risk", cls: "bg-bad/15 text-bad" },
  paused: { label: "Paused", cls: "bg-slate-200 text-muted" },
};
const KIND: Record<string, string> = { rent: "Rent", house_help: "House help", family_support: "Money home", other: "Regular payment" };

export default function SafeDebitTab({ view, lang, voiceOn, focusAsk }: { view: SimView | null; lang: Lang; voiceOn: boolean; focusAsk: number }) {
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusAsk) askRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusAsk]);

  if (!view)
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  const sd = view.mode === "on" ? view.safedebit : undefined;

  return (
    <div className="space-y-4">
      {!sd?.active ? (
        <div className="card p-5">
          <p className="font-bold text-navy">SafeDebit is {view.mode === "on" ? `starting on ${shortDate(sd!.optInDate)}` : "off"}</p>
          <p className="mt-1 text-sm text-muted">Turn it on to keep money aside for your AutoPays so they never bounce.</p>
          {view.mode === "off" && (
            <button onClick={() => setSimFlags({ safedebit_on: true }).catch(() => {})} className="mt-3 rounded-xl bg-sky px-4 py-2 text-sm font-bold text-white">
              Turn on SafeDebit
            </button>
          )}
        </div>
      ) : (
        <div className="card p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Kept safe for your dues</p>
          <p className="text-[34px] font-extrabold leading-tight text-navy">{inr(sd.reserve)}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-page">
            <div className="h-full rounded-full bg-sky" style={{ width: `${Math.min(100, sd.target ? (sd.reserve / sd.target) * 100 : 100)}%` }} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-page p-3">
              <p className="text-[11px] text-muted">Target for upcoming dues</p>
              <p className="font-bold text-navy">{inr(sd.target)}</p>
            </div>
            <div className="rounded-xl bg-page p-3">
              <p className="text-[11px] text-muted">Money already promised this month</p>
              <p className="font-bold text-navy">{inr(sd.promisedThisMonth)}</p>
            </div>
          </div>
          {sd.earmarked > 0 && <p className="mt-3 rounded-xl bg-ok/10 px-3 py-2 text-xs text-[#128a55]">Also kept safe in your bank for rent and regular payments: <b>{inr(sd.earmarked)}</b></p>}
          <p className="mt-3 text-[11px] text-muted">Reserve lives in your Paytm Wallet. Forecaster: {sd.forecaster === "ai" ? "AI" : "Rules"}</p>
        </div>
      )}

      <div className="card p-4">
        <SectionTitle>Upcoming dues · next 30 days</SectionTitle>
        {view.upcoming.length === 0 && <p className="text-sm text-muted">Nothing due</p>}
        <ul className="divide-y divide-slate-100">
          {view.upcoming.slice(0, 10).map((u) => (
            <li key={`${u.mandate.id}-${u.date}-${u.retry}`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{u.mandate.payee}</span>
                <span className="text-[11px] text-muted">
                  {TYPE_LABEL[u.mandate.type]} · {shortDate(u.date)}
                  {u.retry ? " · retry" : ""}
                  {u.needsApproval ? " · needs one-time approval" : ""}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-sm font-bold text-navy">
                  {u.estimated ? "~" : ""}
                  {inr(u.amount)}
                </span>
                {u.status && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${CHIP[u.status].cls}`}>{CHIP[u.status].label}</span>}
                {u.riskLevel && u.risk !== undefined && u.status !== "paused" && (
                  <span className={`text-[10px] font-semibold ${u.riskLevel === "high" ? "text-bad" : u.riskLevel === "medium" ? "text-[#b07d00]" : "text-muted"}`}>
                    {u.riskLevel} risk if nothing is done · {Math.round(u.risk * 100)}%
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {sd && (
        <div className="card p-4">
          <SectionTitle>Regular payments we found</SectionTitle>
          {sd.detected.length === 0 && <p className="text-sm text-muted">{sd.forecaster === "ai" ? "No hand-paid regular payments found." : "Switch the forecaster to AI to find hand-paid payments like rent."}</p>}
          <ul className="space-y-2">
            {sd.detected.map((c) => {
              const kept = sd.commitments.find((k) => k.id === c.id);
              return (
                <li key={c.id} className="rounded-xl bg-page p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">
                      {KIND[c.kind]} · {c.counterparty}
                    </span>
                    <span className="text-[11px] font-bold text-navy">{Math.round(c.confidence * 100)}% sure</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{c.reason}</p>
                  <p className={`mt-1 text-[11px] font-semibold ${kept ? "text-[#128a55]" : "text-muted"}`}>{kept ? "Planned for: kept safe before it's due" : "Not used for planning"}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {sd && (
        <div className="card p-4">
          <SectionTitle>Bridge history</SectionTitle>
          {sd.bridges.length === 0 && <p className="text-sm text-muted">No bridges used.</p>}
          <ul className="divide-y divide-slate-100">
            {sd.bridges.map((b) => {
              const repaid = b.repaidOn && b.repaidOn <= view.simDate;
              return (
                <li key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span>
                    <span className="block font-semibold text-ink">{inr(b.amount)} to {b.payee}</span>
                    <span className="text-[11px] text-muted">
                      Used {b.usedOn ? shortDate(b.usedOn) : "—"} · fee {inr(b.fee)}
                    </span>
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${repaid ? "bg-ok/15 text-[#128a55]" : "bg-warn/20 text-[#8a6100]"}`}>
                    {repaid ? `Repaid ${shortDate(b.repaidOn!)}` : `${inr(b.amount + b.fee)} due from next income`}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div ref={askRef}>
        <AskSafeDebit lang={lang} voiceOn={voiceOn} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
type Msg = { role: "user" | "bot"; text: string; meta?: string };
const SUGGESTIONS: Record<Lang, string[]> = {
  en: ["Can I spend ₹3,000 on shopping this weekend?", "Will my EMI go through this month?", "How much is kept safe for my dues?"],
  hi: ["क्या मैं इस वीकेंड 3,000 रुपये खर्च कर सकता हूँ?", "क्या इस महीने मेरी EMI कट जाएगी?", "मेरी किस्तों के लिए कितना पैसा सुरक्षित है?"],
  kn: ["ಈ ವಾರಾಂತ್ಯ ನಾನು 3,000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಬಹುದೇ?", "ಈ ತಿಂಗಳು ನನ್ನ EMI ಪಾವತಿಯಾಗುತ್ತದೆಯೇ?", "ನನ್ನ ಪಾವತಿಗಳಿಗೆ ಎಷ್ಟು ಹಣ ಮೀಸಲಿದೆ?"],
};

function AskSafeDebit({ lang, voiceOn }: { lang: Lang; voiceOn: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"listening" | "thinking" | null>(null);
  const [rec, setRec] = useState<Recording | null>(null);
  const [explain, setExplain] = useState(false);
  const micOk = usePref("sd_mic_explained") === "yes";
  const endRef = useRef<HTMLDivElement>(null);
  // braces matter: scrollIntoView returns a Promise in newer browsers, and an effect must not return one
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs]);

  const ask = async (payload: { text?: string; audio?: string }) => {
    setBusy("thinking");
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, lang, mime: "audio/wav" }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Something went wrong");
      setMsgs((m) => [...m.filter((x) => x.text !== "…"), ...(payload.audio ? [{ role: "user" as const, text: j.transcript }] : []), { role: "bot", text: j.answer, meta: `${j.tool}${j.source === "template" ? " · exact answer" : ""}` }]);
      if (voiceOn) speak(j.answer, j.lang).catch(() => {});
    } catch (e) {
      setMsgs((m) => [...m.filter((x) => x.text !== "…"), { role: "bot", text: e instanceof Error ? e.message : String(e), meta: "error" }]);
    } finally {
      setBusy(null);
    }
  };

  const sendText = (q: string) => {
    const t = q.trim();
    if (!t || busy) return;
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setText("");
    ask({ text: t });
  };

  const mic = async () => {
    if (busy === "thinking") return;
    if (rec) {
      setRec(null);
      try {
        const { base64, seconds } = await rec.stop();
        if (seconds < 0.6) {
          setBusy(null);
          return;
        }
        setMsgs((m) => [...m, { role: "user", text: "…" }]);
        await ask({ audio: base64 });
      } catch (e) {
        setBusy(null);
        setMsgs((m) => [...m, { role: "bot", text: `Couldn't use the recording: ${e instanceof Error ? e.message : e}`, meta: "error" }]);
      }
      return;
    }
    if (!micOk) {
      setExplain(true);
      return;
    }
    try {
      setRec(await startRecording());
      setBusy("listening");
    } catch (e) {
      setMsgs((m) => [...m, { role: "bot", text: `Microphone not available: ${e instanceof Error ? e.message : e}. On iPhone: Settings > Safari > Microphone, or allow it when asked.`, meta: "error" }]);
    }
  };

  return (
    <div className="card p-4">
      <SectionTitle>Ask SafeDebit</SectionTitle>
      <p className="-mt-1 mb-3 text-xs text-muted">Ask by voice in English, ಕನ್ನಡ or हिन्दी. Answers come from SafeDebit&apos;s own numbers.</p>

      <div className="max-h-80 space-y-2 overflow-y-auto">
        {msgs.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS[lang].map((s) => (
              <button key={s} onClick={() => sendText(s)} className="rounded-full bg-mist px-3 py-1.5 text-left text-xs font-medium text-navy">
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${m.role === "user" ? "rounded-br-md bg-sky text-white" : m.meta === "error" ? "rounded-bl-md bg-bad/10 text-bad" : "rounded-bl-md bg-page text-ink"}`}>
              {m.text}
              {m.meta && m.meta !== "error" && <span className="mt-0.5 block text-[10px] opacity-60">{m.meta}</span>}
            </div>
          </div>
        ))}
        {busy === "thinking" && <p className="text-xs text-muted">SafeDebit is checking your numbers…</p>}
        <div ref={endRef} />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={mic}
          aria-label={rec ? "Stop and send" : "Ask by voice"}
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow ${rec ? "animate-pulse bg-bad" : "bg-sky"}`}
        >
          <Icon name={rec ? "send" : "mic"} className="h-6 w-6" />
        </button>
        <form
          className="flex flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            sendText(text);
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={rec ? "Listening… tap to send" : "Or type a question"}
            className="h-12 min-w-0 flex-1 rounded-full border border-slate-200 bg-page px-4 text-sm outline-none focus:border-sky"
          />
          <button type="submit" disabled={!text.trim() || !!busy} aria-label="Send" className="flex h-12 w-12 items-center justify-center rounded-full bg-navy text-white disabled:opacity-30">
            <Icon name="send" className="h-5 w-5" />
          </button>
        </form>
      </div>

      <Sheet open={explain} onClose={() => setExplain(false)} title="Use your microphone?">
        <p className="text-sm text-ink">SafeDebit needs your microphone to hear your question. Your voice is sent only to turn speech into text, and is not stored.</p>
        <p className="mt-2 text-xs text-muted">Your iPhone will ask for permission next. Tap Allow.</p>
        <button
          onClick={async () => {
            setPref("sd_mic_explained", "yes");
            setExplain(false);
            try {
              setRec(await startRecording());
              setBusy("listening");
            } catch (e) {
              setMsgs((m) => [...m, { role: "bot", text: `Microphone not available: ${e instanceof Error ? e.message : e}`, meta: "error" }]);
            }
          }}
          className="mt-4 w-full rounded-2xl bg-sky py-3 font-bold text-white"
        >
          Continue
        </button>
      </Sheet>
    </div>
  );
}
