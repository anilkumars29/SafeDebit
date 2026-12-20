"use client";

import { useState } from "react";
import type { SimView } from "@/lib/sim";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import type { Goal, SavingsCard } from "@/lib/goals/plan";
import { insightsFor } from "@/lib/ai/insights";
import { planText } from "@/lib/voice/phase7";
import { inr, shortDate } from "@/lib/format";
import { forecastMark } from "@/lib/ai/explain";
import { SectionTitle, Sheet } from "./ui";
import { Chips, useGlow } from "../ai/chips";

type Act = (a: UserAction) => Promise<ActionResult>;

/** "Safe to save" after dues are covered. Nothing moves until the user taps Approve. */
export function SavingsOffer({ card, view, date, act }: { card: SavingsCard; view: SimView; date: string; act: Act }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const forecast = forecastMark(view);
  const glow = useGlow(`save|${card.goalId}|${card.cycle}`, !!forecast);
  const answer = async (approve: boolean) => {
    setBusy(true);
    setErr(null);
    // one answer per goal per income cycle
    const key = `${approve ? "topup" : "skip"}-${card.goalId}-${card.cycle}`;
    try {
      await act(approve ? { key, date, kind: "goal_topup", payload: { goalId: card.goalId, amount: card.amount, cycle: card.cycle } } : { key, date, kind: "goal_skip", payload: { goalId: card.goalId, cycle: card.cycle } });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <section className={`rounded-2xl border border-ok/40 bg-white p-4 shadow-sm ${glow}`}>
      <Chips marks={{ ai: forecast ? [forecast] : [], rules: ["savings maths"] }} />
      <p className="text-xs font-bold uppercase tracking-wide text-navy/60">Safe to save</p>
      <p className="mt-1 text-sm font-medium text-navy">
        Your dues are covered. You can move {inr(card.amount)} to {card.name} now.
      </p>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => answer(false)} className="rounded-2xl bg-mist py-3 text-sm font-bold text-navy disabled:opacity-40">
          Skip
        </button>
        <button disabled={busy} onClick={() => answer(true)} className="rounded-2xl bg-sky py-3 text-sm font-bold text-white shadow-sm disabled:opacity-40">
          Approve {inr(card.amount)}
        </button>
      </div>
    </section>
  );
}

export default function Goals({ view, act, onNew }: { view: SimView; act: Act; onNew: () => void }) {
  const sd = view.safedebit!;
  const [out, setOut] = useState<Goal | null>(null);
  return (
    <div className="space-y-3">
      {sd.savings.map((c) => (
        <SavingsOffer key={`${c.goalId}-${c.cycle}`} card={c} view={view} date={view.simDate} act={act} />
      ))}
      <div className="card p-4">
        <SectionTitle
          action={
            <button onClick={onNew} className="rounded-full bg-mist px-3 py-1.5 text-xs font-bold text-navy">
              + New goal
            </button>
          }
        >
          Goals
        </SectionTitle>
        {sd.goals.length === 0 && <p className="text-sm text-muted">Say “I want to save ₹30,000 for a Goa trip by June”. Your dues always come first.</p>}
        <ul className="space-y-3">
          {sd.goals.map((g) => (
            <li key={g.id} className="rounded-xl bg-page p-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm font-bold text-ink">{g.name}</span>
                <span className="shrink-0 text-sm font-bold text-navy">{g.percent}%</span>
              </div>
              <div role="progressbar" aria-label={g.name} aria-valuenow={g.percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-white">
                <div className="h-full rounded-full bg-ok" style={{ width: `${g.percent}%` }} />
              </div>
              <p className="mt-2 flex justify-between text-xs text-muted">
                <span>
                  {inr(g.saved)} of {inr(g.target)}
                </span>
                <span>
                  by {shortDate(g.deadline)} {g.deadline.slice(0, 4)}
                </span>
              </p>
              <p className="mt-1.5 text-xs text-ink">{planText(g, "en", false).text}</p>
              {g.badMonth && <SavingTip view={view} />}
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#128a55]">{g.streak >= 2 ? `${g.streak} months in a row` : ""}</span>
                {g.saved > 0 && (
                  <button onClick={() => setOut(g)} className="text-xs font-bold text-sky">
                    Withdraw
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      {out && <Withdraw goal={out} date={view.simDate} act={act} onClose={() => setOut(null)} />}
    </div>
  );
}

/** One saving idea, straight from the insights numbers. */
function SavingTip({ view }: { view: SimView }) {
  const top = insightsFor(view)?.changes[0];
  if (!top) return null;
  return (
    <p className="mt-1 text-xs font-semibold text-navy">
      {top.label} is up {inr(top.spent - top.usual)} this cycle.
    </p>
  );
}

function Withdraw({ goal, date, act, onClose }: { goal: Goal; date: string; act: Act; onClose: () => void }) {
  const [text, setText] = useState(String(goal.saved));
  const [key] = useState(() => `out-${goal.id}-${Date.now().toString(36)}`);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = Number(text.replace(/[^\d]/g, ""));
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await act({ key, date, kind: "goal_withdraw", payload: { goalId: goal.id, amount: n } });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title={`Withdraw from ${goal.name}`}>
      <label className="block text-sm font-semibold text-navy">
        Amount (up to {inr(goal.saved)})
        <input inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-page px-4 text-2xl font-bold text-navy outline-none focus:border-sky" />
      </label>
      <p className="mt-2 text-xs text-muted">The money goes back to your bank. No charge.</p>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
      <button disabled={busy || !n || n > goal.saved} onClick={go} className="mt-4 w-full rounded-2xl bg-sky py-3.5 font-bold text-white disabled:opacity-40">
        Withdraw {inr(n || 0)}
      </button>
    </Sheet>
  );
}
