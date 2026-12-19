"use client";

import { useState } from "react";
import type { SimView } from "@/lib/sim";
import type { Transaction } from "@/lib/sim/types";
import { inr, shortDate } from "@/lib/format";
import { Skeleton } from "../ui";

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
  transfer: "UPI transfer",
  refund: "Refund",
};

/** Open on one filter, showing only transactions from a date (this income cycle). */
export type HistoryFocus = { filter: Filter; from: string };

export default function HistoryTab({ view, focus }: { view: SimView | null; focus?: HistoryFocus | null }) {
  const [filter, setFilter] = useState<Filter>(focus?.filter ?? "All");
  const [from, setFrom] = useState<string | null>(focus?.from ?? null);
  const [limit, setLimit] = useState(60);
  if (!view) return <Skeleton className="h-96 w-full rounded-2xl" />;
  const all = [...view.transactions].reverse().filter((t) => match[filter](t) && (!from || t.date >= from));
  const shown = all.slice(0, limit);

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
      <div className="card px-4">
        {shown.length === 0 && <p className="py-6 text-center text-sm text-muted">Nothing here</p>}
        <ul>
          {shown.map((t, i) => {
            const header = i === 0 || shown[i - 1].date !== t.date ? t.date : null;
            return (
              <li key={t.id}>
                {header && <p className="border-b border-slate-100 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">{shortDate(header)}</p>}
                <div className="flex items-center justify-between gap-3 border-b border-slate-50 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{t.counterparty}</span>
                    <span className="text-[11px] text-muted">
                      {t.account === "wallet" ? "Paid from SafeDebit reserve" : t.account === "postpaid" ? "Paid by Postpaid bridge" : (CAT[t.category] ?? t.category)}
                      {t.status === "failed" ? " · failed" : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm font-bold ${t.status === "failed" ? "text-bad line-through" : t.direction === "credit" ? "text-[#128a55]" : "text-navy"}`}>
                    {t.direction === "credit" ? "+" : "−"}
                    {inr(t.amount)}
                  </span>
                </div>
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
    </div>
  );
}
