"use client";

import { useEffect, useRef, useState } from "react";
import type { SimView, UpcomingDue } from "@/lib/sim";
import { friendsOf } from "@/lib/sim/story";
import { inr, shortDate } from "@/lib/format";
import { setSimFlags } from "@/lib/supabase/sim";
import { speak } from "@/lib/voice/client";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import type { Intent } from "@/lib/pay/resolve";
import type { Lang } from "@/lib/voice/templates";
import Goals from "../Goals";
import InsightsCard from "../InsightsCard";
import { AskBar, useAsk, useMic } from "../useAsk";
import { SectionTitle, Skeleton } from "../ui";
import { aiRan, detectorMark, requestMarks, riskMark, type AskAi, type Marks } from "@/lib/ai/explain";
import { AiChip, Chips } from "../../ai/chips";

const TYPE_LABEL: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "Insurance", utility: "Bill", subscription: "Subscription" };
const CHIP: Record<NonNullable<UpcomingDue["status"]>, { label: string; cls: string }> = {
  covered: { label: "Covered", cls: "bg-ok/15 text-[#128a55]" },
  bridged: { label: "Covered · bridge", cls: "bg-sky/15 text-navy" },
  at_risk: { label: "At risk", cls: "bg-bad/15 text-bad" },
  paused: { label: "Paused", cls: "bg-slate-200 text-muted" },
};
const KIND: Record<string, string> = { rent: "Rent", house_help: "House help", family_support: "Money home", other: "Regular payment" };

type Props = {
  view: SimView | null;
  lang: Lang;
  voiceOn: boolean;
  focusAsk: number;
  act: (a: UserAction) => Promise<ActionResult>;
  /** a request to pay, split or save: opens the confirmation sheet (null = listen first) */
  onIntent: (i: Intent | null, ai?: AskAi, text?: string) => void;
};

export default function SafeDebitTab({ view, lang, voiceOn, focusAsk, act, onIntent }: Props) {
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

      <InsightsCard view={view} />
      {sd?.active && <Goals view={view} act={act} onNew={() => onIntent({ kind: "goal" })} />}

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
                  <>
                    <span className={`text-[10px] font-semibold ${u.riskLevel === "high" ? "text-bad" : u.riskLevel === "medium" ? "text-[#b07d00]" : "text-muted"}`}>
                      {u.riskLevel} risk if nothing is done · {Math.round(u.risk * 100)}%
                    </span>
                    <DueRisk view={view} due={u} />
                  </>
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
                  {aiRan(view.run) && <Chips className="my-1" marks={{ ai: [detectorMark(c)], rules: [] }} />}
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
        <AskSafeDebit view={view} friend={friendsOf(view.run, view.simDate)[0]} lang={lang} voiceOn={voiceOn} onIntent={onIntent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function DueRisk({ view, due }: { view: SimView; due: UpcomingDue }) {
  if (!aiRan(view.run)) return null;
  const s = view.run.daily[view.simDate]?.statuses.find((x) => x.mandateId === due.mandate.id && x.date === due.date && x.retry === due.retry);
  const mark = s && riskMark(view.run, view.simDate, s.key);
  return mark ? <AiChip mark={{ ...mark, label: "risk" }} /> : null; // the score is on the line above
}

type Msg = { role: "user" | "bot"; text: string; marks?: Marks; meta?: string; list?: { date: string; name: string; amount: number }[] };
const SUGGESTIONS: Record<Lang, string[]> = {
  en: ["Can I spend ₹3,000 on shopping this weekend?", "How much did I spend on Swiggy last month?", "Will my EMI go through this month?", "How much is kept safe for my dues?", "Send ₹500 to {friend} for dinner"],
  hi: ["क्या मैं इस वीकेंड 3,000 रुपये खर्च कर सकता हूँ?", "पिछले महीने Swiggy पर कितना खर्च हुआ?", "क्या इस महीने मेरी EMI कट जाएगी?", "मेरी किस्तों के लिए कितना पैसा सुरक्षित है?", "{friend} को डिनर के लिए 500 रुपये भेजो"],
  kn: ["ಈ ವಾರಾಂತ್ಯ ನಾನು 3,000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಬಹುದೇ?", "ಕಳೆದ ತಿಂಗಳು Swiggy ಗೆ ಎಷ್ಟು ಖರ್ಚಾಯಿತು?", "ಈ ತಿಂಗಳು ನನ್ನ EMI ಪಾವತಿಯಾಗುತ್ತದೆಯೇ?", "ನನ್ನ ಪಾವತಿಗಳಿಗೆ ಎಷ್ಟು ಹಣ ಮೀಸಲಿದೆ?", "{friend} ಗೆ ಊಟಕ್ಕೆ 500 ರೂಪಾಯಿ ಕಳುಹಿಸಿ"],
};

function AskSafeDebit({ view, friend, lang, voiceOn, onIntent }: { view: SimView; friend?: string; lang: Lang; voiceOn: boolean; onIntent: (i: Intent, ai?: AskAi, text?: string) => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const ask = useAsk(lang);
  const endRef = useRef<HTMLDivElement>(null);
  // braces matter: scrollIntoView returns a Promise in newer browsers, and an effect must not return one
  useEffect(() => {
    if (msgs.length) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs]);

  const add = (...m: Msg[]) => setMsgs((all) => [...all, ...m]);
  const fail = (text: string) => add({ role: "bot", text, meta: "error" });
  const send = async (p: { text?: string; audio?: string }) => {
    if (busy) return;
    if (p.text) add({ role: "user", text: p.text });
    setBusy(true);
    try {
      const r = await ask(p);
      if (p.audio) add({ role: "user", text: r.transcript });
      if (r.kind === "intent") {
        add({ role: "bot", text: r.intent.kind === "affordability_check" ? "Here is your Afford Check." : "Please check the details and confirm.", marks: requestMarks(r.ai, { intent: r.intent.kind }, view) });
        onIntent(r.intent, r.ai, r.transcript);
      } else {
        add({ role: "bot", text: r.answer, marks: requestMarks(r.ai, { tool: r.tool }, view), list: r.list, meta: `${r.tool}${r.source === "template" ? " · exact answer" : ""}` });
        if (voiceOn) speak(r.answer, r.lang, r.english);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const mic = useMic((audio) => send({ audio }), fail);

  return (
    <div className="card p-4">
      <SectionTitle>Ask SafeDebit</SectionTitle>
      <p className="-mt-1 mb-3 text-xs text-muted">Ask, pay or save by voice in English, ಕನ್ನಡ or हिन्दी. Every number comes from SafeDebit&apos;s own calculations.</p>

      <div className="max-h-80 space-y-2 overflow-y-auto">
        {msgs.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS[lang].flatMap((s) => (s.includes("{friend}") ? (friend ? [s.replace("{friend}", friend)] : []) : [s])).map((s) => (
              <button key={s} onClick={() => send({ text: s })} className="rounded-full bg-mist px-3 py-1.5 text-left text-xs font-medium text-navy">
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
            {m.marks && <Chips marks={m.marks} className="mb-1 mt-1" />}
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${m.role === "user" ? "rounded-br-md bg-sky text-white" : m.meta === "error" ? "rounded-bl-md bg-bad/10 text-bad" : "rounded-bl-md bg-page text-ink"}`}>
              {m.text}
              {m.list && (
                <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs">
                  {m.list.map((t, k) => (
                    <li key={k} className="flex justify-between gap-4">
                      <span className="truncate">
                        {shortDate(t.date)} · {t.name}
                      </span>
                      <b>{inr(t.amount)}</b>
                    </li>
                  ))}
                </ul>
              )}
              {m.meta && m.meta !== "error" && <span className="mt-0.5 block text-[10px] opacity-60">{m.meta}</span>}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-muted">SafeDebit is checking your numbers…</p>}
        <div ref={endRef} />
      </div>
      <AskBar mic={mic} busy={busy} onText={(text) => send({ text })} placeholder="Or type a question" />
      {mic.sheet}
    </div>
  );
}
