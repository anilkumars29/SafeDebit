"use client";

import { useEffect, useRef, useState } from "react";
import type { Offer, SimView } from "@/lib/sim";
import { affordCheck, affordText, CANCELLED, CHIP, HINT, howMuch, monthlyChip, type AffordResult } from "@/lib/ask/afford";
import { forecastMark, requestMarks, type AskAi, type Marks } from "@/lib/ai/explain";
import type { AffordIntent, Intent } from "@/lib/pay/resolve";
import { emitEvent } from "@/lib/supabase/sim";
import { inr } from "@/lib/format";
import { speak, stopSpeaking } from "@/lib/voice/client";
import type { Lang } from "@/lib/voice/templates";
import { Chips, SpeakingNow, useGlow } from "../ai/chips";
import { Icon, Sheet } from "./ui";
import { AskBar, useAsk, useMic } from "./useAsk";

export type AffordQuestion = { intent: AffordIntent; ai?: AskAi; text: string };
type Done = "cancelled" | "approved" | "noted";

const primary = "w-full rounded-2xl bg-sky py-3.5 font-bold text-white active:scale-[0.99] disabled:opacity-40";
const secondary = "w-full rounded-2xl bg-mist py-3.5 font-bold text-navy active:scale-[0.99] disabled:opacity-40";

/**
 * "Can I buy this?" The user asks, the engine answers, the user decides.
 * `offer`: the purchase request the story is waiting on. Without one this only answers the question.
 * Mounted fresh (key) for every question that comes from another screen.
 */
export default function Afford({ view, lang, voiceOn, offer: pending, first, scenarioKey, onDecide, onIntent, onClose }: { view: SimView; lang: Lang; voiceOn: boolean; offer?: Offer; first?: AffordQuestion; scenarioKey: string | null; onDecide: (offer: Offer, value: "accept" | "decline") => Promise<void>; onIntent: (i: Intent, ai?: AskAi) => void; onClose: () => void }) {
  const [offer] = useState(pending); // answered offers leave the waiting list, but this card stays until it is closed
  const [asked, setAsked] = useState<AffordQuestion | null>(first ?? null);
  const [other, setOther] = useState<{ q: string; a: string; marks: Marks } | null>(null);
  const [sure, setSure] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ask = useAsk(lang, first && !first.intent.amount ? first.intent : undefined);

  const { amount, item, monthly } = asked?.intent ?? {};
  const result = amount ? affordCheck(view, { item, amount, monthly }) : null;

  // say the answer (or the question back) once, and tell the panel what was asked
  const told = useRef<AffordQuestion | null>(null);
  useEffect(() => {
    if (!asked || told.current === asked) return;
    told.current = asked;
    const say = (l: Lang, spoken: boolean) => (result ? affordText(view, result, l, spoken) : howMuch(item, l));
    if (voiceOn) {
      stopSpeaking();
      speak(say(lang, true), lang, say("en", true));
    }
    if (offer && result) emitEvent("afford_asked", { scenario: scenarioKey, date: view.simDate, question: asked.text, answer: say("en", false) }).catch(() => {});
  }, [asked, result, view, item, lang, voiceOn, offer, scenarioKey]);

  const send = async (p: { text?: string; audio?: string }) => {
    setBusy(true);
    setErr(null);
    setOther(null);
    try {
      const r = await ask(p);
      if (r.kind === "answer") {
        setAsked(null);
        setOther({ q: r.transcript, a: r.answer, marks: requestMarks(r.ai, { tool: r.tool }, view) });
        if (voiceOn) speak(r.answer, r.lang, r.english);
      } else if (r.intent.kind === "affordability_check") setAsked({ intent: r.intent, ai: r.ai, text: r.transcript });
      else onIntent(r.intent, r.ai);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const mic = useMic((audio) => send({ audio }), setErr);

  const decide = async (go: boolean) => {
    if (!offer) return onClose();
    // only the EMI the shop really asked for can be approved; anything else is written down, not bought
    const same = go && !!monthly && amount === offer.request?.amount;
    setBusy(true);
    setErr(null);
    try {
      if (go && !same) await emitEvent("afford_go_ahead", { scenario: scenarioKey, date: view.simDate, item: item ?? null, amount: amount ?? null, monthly: !!monthly });
      await onDecide(offer, same ? "accept" : "decline");
      stopSpeaking();
      setDone(!go ? "cancelled" : same ? "approved" : "noted");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const marks = asked && { ...requestMarks(asked.ai, { intent: asked.intent.kind }, view) };
  const glow = useGlow(`afford|${view.simDate}|${asked?.text ?? ""}`, !!marks?.ai.length);

  return (
    <Sheet open onClose={onClose} title={result || done ? "Afford Check" : "Ask SafeDebit"}>
      {done ? (
        <div className="text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok/15 text-[#128a55]">
            <Icon name="shield" className="h-8 w-8" />
          </span>
          <p className="mt-3 text-base font-semibold text-navy">
            {done === "cancelled" ? CANCELLED : done === "approved" ? `You chose to go ahead. ${inr(amount!)} a month is approved.` : "Noted: you chose to go ahead. SafeDebit hasn't paid for anything."}
          </p>
          <button onClick={onClose} className={`mt-4 ${primary}`}>
            OK
          </button>
        </div>
      ) : (
        <>
          {!asked && !other && <p className="text-base font-semibold text-navy">{HINT[lang]}</p>}
          {asked && (
            <div className={`mx-1 mb-3 mt-2 rounded-2xl p-1.5 ${glow}`}>
              <Chips marks={marks!} />
              <p className="rounded-xl bg-page px-3 py-2 text-xs text-muted">You asked: “{asked.text}”</p>
            </div>
          )}
          {result && <AffordCard view={view} result={result} lang={lang} />}
          {asked && !result && <p className="text-base font-semibold text-navy">{howMuch(item, lang)}</p>}
          {other && (
            <div className="rounded-2xl bg-page p-3 text-sm">
              <Chips marks={other.marks} />
              <p className="text-xs text-muted">“{other.q}”</p>
              <p className="mt-1 text-ink">{other.a}</p>
            </div>
          )}
          <SpeakingNow className="mt-3" />

          {result && sure ? (
            <div className="mt-3 rounded-2xl border border-bad/40 bg-bad/5 p-3">
              <p className="text-sm font-semibold text-navy">Are you sure? SafeDebit says this is {result.verdict === "stretch" ? "a stretch" : "not safe"} for you.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => setSure(false)} disabled={busy} className={secondary}>
                  Go back
                </button>
                <button onClick={() => decide(true)} disabled={busy} className="w-full rounded-2xl bg-bad py-3.5 font-bold text-white disabled:opacity-40">
                  Yes, go ahead
                </button>
              </div>
            </div>
          ) : result ? (
            <>
              {offer ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={() => decide(false)} disabled={busy} className={primary}>
                    Cancel
                  </button>
                  <button onClick={() => (result.verdict === "safe" ? decide(true) : setSure(true))} disabled={busy} className={secondary}>
                    {result.verdict === "safe" ? "Go ahead" : "Go ahead anyway"}
                  </button>
                </div>
              ) : (
                <button onClick={onClose} className={`mt-3 ${primary}`}>
                  OK
                </button>
              )}
              <button onClick={() => (stopSpeaking(), setAsked(null))} disabled={busy} className="mt-3 w-full text-center text-sm font-bold text-sky">
                Ask something else
              </button>
            </>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                {[asked ? offer?.amount && monthlyChip(offer.amount, lang) : CHIP[lang]].flatMap((s) =>
                  s ? (
                    <button key={s} disabled={busy} onClick={() => send({ text: s })} className="rounded-full bg-mist px-3 py-1.5 text-left text-sm font-medium text-navy disabled:opacity-40">
                      {s}
                    </button>
                  ) : (
                    []
                  ),
                )}
              </div>
              {busy && <p className="mt-3 text-xs text-muted">SafeDebit is checking your numbers…</p>}
              <AskBar mic={mic} busy={busy} onText={(text) => send({ text })} placeholder="Or type your question" />
            </>
          )}
          {err && <p className="mt-3 text-sm text-bad">{err}</p>}
          {mic.sheet}
        </>
      )}
    </Sheet>
  );
}

const LOOK = { safe: ["Safe", "bg-ok"], stretch: ["A stretch", "bg-warn"], unsafe: ["Not safe", "bg-bad"] } as const;

export function AffordCard({ view, result: r, lang }: { view: SimView; result: AffordResult; lang: Lang }) {
  const [word, colour] = LOOK[r.verdict];
  // a one-time price is checked against money kept for rent, which the AI forecast; the EMI maths uses no AI
  const forecast = r.monthly ? null : forecastMark(view);
  return (
    <section className="rounded-2xl border border-sky/40 bg-mist p-4">
      <Chips marks={{ ai: forecast ? [forecast] : [], rules: ["Afford Check maths"] }} />
      <div className="flex items-center justify-between text-xs">
        <span className={`rounded-full px-2.5 py-0.5 font-bold text-white ${colour}`}>{word}</span>
        {r.emi && <span className="text-muted">{Math.round(r.emi.incomeShare * 100)}% of income</span>}
      </div>
      <p className="mt-2 text-lg font-bold text-navy">
        {r.monthly ? "Safe EMI" : "Safe to spend now"}: up to {inr(r.limit)}
        <span className="text-xs font-normal text-muted">
          {r.monthly ? " / month" : ""} (asked {inr(r.amount)})
        </span>
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">
        {r.reasons.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      {lang !== "en" && <p className="mt-2 text-sm font-medium text-navy">{affordText(view, r, lang, false)}</p>}
    </section>
  );
}

/** Home: the way back to the question if the sheet was closed, then what the user decided. */
export function PurchaseCard({ offer, lang, onAsk }: { offer: Offer; lang: Lang; onAsk: () => void }) {
  return (
    <section className="rounded-2xl border border-sky/40 bg-mist p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-navy/60">Afford Check</p>
      {offer.decision ? (
        <p className="mt-1 text-sm font-medium text-navy">{offer.decision === "decline" ? CANCELLED : `You chose to go ahead: ${inr(offer.amount!)} a month to ${offer.payee}.`}</p>
      ) : (
        <>
          <p className="mt-1 text-sm font-medium text-navy">{HINT[lang]}</p>
          <button onClick={onAsk} className={`mt-3 flex items-center justify-center gap-2 ${primary}`}>
            <Icon name="mic" className="h-5 w-5" /> Ask now
          </button>
        </>
      )}
    </section>
  );
}
