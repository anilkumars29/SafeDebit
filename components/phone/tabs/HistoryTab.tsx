"use client";

import { useMemo, useState } from "react";
import type { SimView } from "@/lib/sim";
import type { Transaction } from "@/lib/sim/types";
import { inr, shortDate } from "@/lib/format";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import { categorize, isInternal, PICKABLE } from "@/lib/ai/categorize";
import { categorizeContext } from "@/lib/ai/insights";
import { SectionTitle, Sheet, Skeleton } from "../ui";

const FILTERS = ["All", "Credits", "Debits", "AutoPay", "Failed"] as const;
type Filter = (typeof FILTERS)[number];
const match: Record<Filter, (t: Transaction) => boolean> = {
  All: () => true,
  Credits: (t) => t.direction === "credit",
  Debits: (t) => t.direction === "debit" && t.status === "success",
  AutoPay: (t) => t.category === "mandate",
  Failed: (t) => t.status === "failed",
};
const CAT: Record<string, string> = {
  salary: "Salary",
  payout: "Payout",
  mandate: "AutoPay",
  bounce_charge: "Bounce charge",
  wallet_topup: "Moved to SafeDebit reserve",
  bridge_repayment: "Bridge repayment",
  goal_topup: "Moved to a savings goal",
  goal_withdraw: "Back from a savings goal",
  refund: "Refund",
};

/** Open on one filter, showing only transactions from a date (this income cycle). */
export type HistoryFocus = { filter: Filter; from: string };

export default function HistoryTab({ view, focus, act }: { view: SimView | null; focus?: HistoryFocus | null; act: (a: UserAction) => Promise<ActionResult> }) {
  const [filter, setFilter] = useState<Filter>(focus?.filter ?? "All");
  const [from, setFrom] = useState<string | null>(focus?.from ?? null);
  const [limit, setLimit] = useState(60);
  const [edit, setEdit] = useState<Transaction | null>(null);
  const ctx = useMemo(() => (view ? categorizeContext(view) : null), [view]);
  if (!view || !ctx) return <Skeleton className="h-96 w-full rounded-2xl" />;
  const all = [...view.transactions].reverse().filter((t) => match[filter](t) && (!from || t.date >= from));
  const shown = all.slice(0, limit);
  // the payee's name is all a correction needs; our own moves and charges have no category to fix
  const fixable = (t: Transaction) => !isInternal(t) && t.category !== "bounce_charge" && t.direction === "debit";
  const label = (t: Transaction) => {
    if (t.account === "postpaid") return "Paid by Postpaid bridge";
    const what = CAT[t.category];
    if (!fixable(t)) return what ?? t.category;
    return [categorize(t, ctx), t.account === "wallet" ? "from SafeDebit reserve" : what, t.category === "bill_payment" ? "paid by you" : undefined].filter(Boolean).join(" · ");
  };
  const requests = view.actions.flatMap((r) => (r.action.kind === "split" ? r.action.payload.requests.map((q, i) => ({ ...q, key: `${r.action.key}-${i}`, date: r.action.date, title: r.action.kind === "split" ? r.action.payload.title : "" })) : [])).reverse();

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => {
              setFilter(f);
              setLimit(60);
            }}
            className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold ${filter === f ? "bg-navy text-white" : "bg-white text-navy shadow-sm"}`}
          >
            {f}
          </button>
        ))}
      </div>
      {from && (
        <button onClick={() => setFrom(null)} className="flex items-center gap-1.5 rounded-full bg-sky/10 px-3 py-1.5 text-xs font-bold text-navy">
          Since your last income, {shortDate(from)} <span aria-hidden>✕</span>
          <span className="sr-only">Show all dates</span>
        </button>
      )}
      <p className="text-xs text-muted">
        {all.length} transactions · {view.persona.name}
      </p>
      {requests.length > 0 && filter === "All" && (
        <div className="card p-4">
          <SectionTitle>Money you asked for</SectionTitle>
          <ul className="divide-y divide-slate-100">
            {requests.map((q) => (
              <li key={q.key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{q.name}</span>
                  <span className="text-[11px] text-muted">
                    {q.title} · {shortDate(q.date)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="text-sm font-bold text-navy">{inr(q.amount)}</span>
                  <span className="rounded-full bg-warn/20 px-2 py-0.5 text-[10px] font-bold text-[#8a6100]">Pending</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="card px-4">
        {shown.length === 0 && <p className="py-6 text-center text-sm text-muted">Nothing here</p>}
        <ul>
          {shown.map((t, i) => {
            const header = i === 0 || shown[i - 1].date !== t.date ? t.date : null;
            return (
              <li key={t.id}>
                {header && <p className="border-b border-slate-100 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">{shortDate(header)}</p>}
                <button
                  disabled={!fixable(t)}
                  onClick={() => setEdit(t)}
                  aria-label={fixable(t) ? `${t.counterparty}, ${inr(t.amount)}, ${label(t)}. Change category` : undefined}
                  className="flex w-full items-center justify-between gap-3 border-b border-slate-50 py-2.5 text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{t.counterparty}</span>
                    <span className="text-[11px] text-muted">
                      {label(t)}
                      {t.status === "failed" ? " · failed" : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm font-bold ${t.status === "failed" ? "text-bad line-through" : t.direction === "credit" ? "text-[#128a55]" : "text-navy"}`}>
                    {t.direction === "credit" ? "+" : "−"}
                    {inr(t.amount)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {all.length > limit && (
          <button onClick={() => setLimit((n) => n + 100)} className="my-3 w-full rounded-xl bg-mist py-2.5 text-sm font-bold text-navy">
            Show more ({all.length - limit} older)
          </button>
        )}
      </div>
      {edit && <FixCategory key={edit.id} t={edit} now={categorize(edit, ctx)} date={view.simDate} act={act} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** "This is wrong": the new category is saved and used for this payee from now on, past payments included. */
function FixCategory({ t, now, date, act, onClose }: { t: Transaction; now: string; date: string; act: (a: UserAction) => Promise<ActionResult>; onClose: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(() => `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const pick = async (category: string) => {
    try {
      if (category !== now) await act({ key, date, kind: "category_fix", payload: { counterparty: t.counterparty, category } });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Sheet open onClose={onClose} title={t.counterparty}>
      <p className="text-sm text-muted">
        {inr(t.amount)} on {shortDate(t.date)}. Pick the right category. It is used for every payment to {t.counterparty}.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {PICKABLE.map((c) => (
          <button key={c} aria-pressed={c === now} onClick={() => pick(c)} className={`rounded-full px-3 py-2 text-sm font-semibold ${c === now ? "bg-navy text-white" : "bg-mist text-navy"}`}>
            {c}
          </button>
        ))}
      </div>
      {err && <p className="mt-3 text-sm text-bad">{err}</p>}
    </Sheet>
  );
}
