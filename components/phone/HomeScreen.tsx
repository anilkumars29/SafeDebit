"use client";

/**
 * PLACEHOLDER home screen. Deliberately light: the real screens come from the
 * Stitch design in Phase 5. Props-only (no data fetching).
 */
import type { ConnectionStatus } from "@/lib/supabase/types";
import type { SimView } from "@/lib/sim";
import { inr, shortDate } from "@/lib/format";
import VoiceAlertsButton from "./VoiceAlertsButton";

const STATUS: Record<ConnectionStatus, { label: string; dot: string }> = {
  live: { label: "Live", dot: "bg-emerald-400" },
  connecting: { label: "Connecting", dot: "bg-amber-300" },
  error: { label: "Offline", dot: "bg-red-400" },
  unconfigured: { label: "No backend", dot: "bg-slate-300" },
};

const TYPE_LABEL: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "Insurance", utility: "Bill", subscription: "Subscription" };

export default function HomeScreen({ view, simDateLabel, status }: { view: SimView | null; simDateLabel: string; status: ConnectionStatus }) {
  const s = STATUS[status];
  const name = view?.persona.name ?? "…";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-white">
      <header className="pt-safe bg-sky px-4 pb-5 text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-sm font-bold">{name[0]}</div>
            <div className="leading-tight">
              <p className="text-xs opacity-80">Hello</p>
              <p className="font-semibold">{name}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs">
            <span className={`h-2 w-2 rounded-full ${s.dot}`} />
            {s.label}
          </div>
        </div>
        <div className="mt-4 rounded-2xl bg-white/15 px-3 py-2 text-sm">
          <span className="opacity-80">Today (simulated): </span>
          <span className="font-semibold" data-testid="sim-date">
            {simDateLabel}
          </span>
        </div>
      </header>

      <main className="-mt-3 flex-1 space-y-4 rounded-t-3xl bg-white px-4 pt-5 pb-28">
        {view?.failuresToday.map((f) => (
          <div key={f.id} role="alert" className="animate-toast rounded-2xl bg-red-600 px-4 py-3 text-white shadow-md">
            <p className="text-sm font-bold">
              ⚠ AutoPay failed: {TYPE_LABEL[f.type] ?? f.type} to {f.payee}
              {f.attempt === 2 ? " (retry)" : ""}
            </p>
            <p className="text-xs opacity-90">
              {inr(f.amount)} needed, {inr(f.balanceBefore)} in bank · ₹500 bounce charge
            </p>
          </div>
        ))}

        <section className="rounded-3xl bg-navy p-5 text-white shadow-md">
          <p className="text-xs uppercase tracking-wide opacity-70">Bank balance</p>
          <p className={`mt-1 text-3xl font-bold ${view && view.balance < 1000 ? "text-red-300" : ""}`}>{view ? inr(view.balance) : "—"}</p>
          <p className="mt-1 text-xs opacity-70">Linked savings account · as of {view ? shortDate(view.simDate) : "—"}</p>
        </section>

        <VoiceAlertsButton />

        <section>
          <h2 className="mb-2 text-sm font-bold text-navy">Upcoming AutoPays (30 days)</h2>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100">
            {view && view.upcoming.length === 0 && <li className="p-3 text-sm text-slate-400">Nothing due</li>}
            {view?.upcoming.slice(0, 8).map((u) => (
              <li key={`${u.mandate.id}-${u.date}-${u.retry}`} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-navy">{u.mandate.payee}</span>
                  <span className="text-[11px] text-slate-400">
                    {TYPE_LABEL[u.mandate.type]} · {shortDate(u.date)}
                    {u.retry ? " · retry" : ""}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-navy">
                  {u.estimated ? "~" : ""}
                  {inr(u.amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold text-navy">Recent transactions</h2>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100">
            {view?.recent.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-navy">{t.counterparty}</span>
                  <span className="text-[11px] text-slate-400">
                    {shortDate(t.date)} · {t.category.replace("_", " ")}
                    {t.status === "failed" ? " · failed" : ""}
                  </span>
                </span>
                <span className={`shrink-0 text-sm font-semibold ${t.status === "failed" ? "text-red-600 line-through" : t.direction === "credit" ? "text-emerald-600" : "text-navy"}`}>
                  {t.direction === "credit" ? "+" : "−"}
                  {inr(t.amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <p className="pt-2 text-center text-[11px] text-slate-400">Prototype for Paytm Build for India</p>
      </main>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[480px] border-t border-slate-100 bg-white/95 backdrop-blur">
        <ul className="grid grid-cols-5 pt-2 text-[11px]">
          {["Home", "Scan", "SafeDebit", "History", "Profile"].map((n, i) => (
            <li key={n} className={`flex flex-col items-center gap-1 ${i === 0 ? "font-semibold text-sky" : "text-slate-500"}`}>
              <span className={`h-6 w-6 rounded-lg ${i === 2 ? "bg-sky" : i === 0 ? "bg-sky/25" : "bg-slate-200"}`} />
              {n}
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
