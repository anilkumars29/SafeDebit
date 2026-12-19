"use client";

/**
 * PLACEHOLDER home screen. Deliberately light: the real screens come from the
 * Stitch design in Phase 5. Props-only (no data fetching).
 */
import type { ConnectionStatus } from "@/lib/supabase/types";
import type { Offer, SimView, UpcomingDue } from "@/lib/sim";
import { inr, shortDate } from "@/lib/format";
import VoiceAlertsButton from "./VoiceAlertsButton";
import OfferCard from "./OfferCard";

const STATUS: Record<ConnectionStatus, { label: string; dot: string }> = {
  live: { label: "Live", dot: "bg-emerald-400" },
  connecting: { label: "Connecting", dot: "bg-amber-300" },
  error: { label: "Offline", dot: "bg-red-400" },
  unconfigured: { label: "No backend", dot: "bg-slate-300" },
};

const TYPE_LABEL: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "Insurance", utility: "Bill", subscription: "Subscription" };

const DUE_CHIP: Record<NonNullable<UpcomingDue["status"]>, { label: string; cls: string }> = {
  covered: { label: "Covered", cls: "bg-emerald-100 text-emerald-700" },
  bridged: { label: "Covered · bridge", cls: "bg-indigo-100 text-indigo-700" },
  at_risk: { label: "At risk", cls: "bg-red-100 text-red-700" },
  paused: { label: "Paused", cls: "bg-slate-200 text-slate-600" },
};

type Props = {
  view: SimView | null;
  simDateLabel: string;
  status: ConnectionStatus;
  offers: { offer: Offer; waiting: boolean }[];
  onDecide: (offer: Offer, value: "accept" | "decline") => Promise<void>;
};

export default function HomeScreen({ view, simDateLabel, status, offers, onDecide }: Props) {
  const s = STATUS[status];
  const name = view?.persona.name ?? "…";
  const sd = view?.mode === "on" ? view.safedebit : undefined;
  const alert = sd?.eventsToday.filter((e) => e.type === "shortfall_predicted" || e.type === "bridge_not_eligible").at(-1);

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
          <div className="flex items-center gap-2">
            {view && (
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${view.mode === "on" ? "bg-white text-emerald-700" : "bg-white/15"}`}>
                SafeDebit {view.mode === "on" ? (sd?.active ? "ON" : "starts " + shortDate(sd!.optInDate)) : "OFF"}
              </span>
            )}
            <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs">
              <span className={`h-2 w-2 rounded-full ${s.dot}`} />
              {s.label}
            </div>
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
              {inr(f.amount)} needed, {inr(f.balanceBefore)} available · ₹500 bounce charge
            </p>
          </div>
        ))}

        {alert && (
          <div role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">⚠ {alert.message}</p>
          </div>
        )}

        {offers.map(({ offer, waiting }) => (
          <OfferCard key={offer.key} offer={offer} waiting={waiting} onDecide={(v) => onDecide(offer, v)} />
        ))}

        {sd?.active ? (
          <section className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl bg-emerald-600 p-4 text-white shadow-md">
              <p className="text-[11px] uppercase tracking-wide opacity-80">Kept safe for your dues</p>
              <p className="mt-1 text-2xl font-bold">{inr(sd.reserve)}</p>
              <p className="mt-1 text-[11px] opacity-80">SafeDebit reserve · Paytm Wallet</p>
            </div>
            <div className="rounded-3xl bg-navy p-4 text-white shadow-md">
              <p className="text-[11px] uppercase tracking-wide opacity-80">Bank balance</p>
              <p className="mt-1 text-2xl font-bold">{inr(view!.balance)}</p>
              <p className="mt-1 text-[11px] opacity-80">Free to spend</p>
            </div>
            <div className="col-span-2 rounded-2xl bg-mist px-4 py-2.5 text-sm text-navy">
              Money already promised this month: <b>{inr(sd.promisedThisMonth)}</b>
            </div>
            {sd.commitments.map((c) => (
              <div key={c.id} className="col-span-2 flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {c.kind === "rent" ? "Rent" : c.kind === "house_help" ? "House help" : c.kind === "family_support" ? "Money home" : "Regular payment"} to {c.counterparty}
                  </span>
                  <span className="text-xs opacity-80">
                    {c.nextDate ? `next around ${shortDate(c.nextDate)} · ` : ""}
                    {sd.earmarked > 0 && c.nextDate ? "kept safe in your bank" : "SafeDebit plans for it"}
                  </span>
                </span>
                <span className="shrink-0 font-bold">~{inr(c.amount)}</span>
              </div>
            ))}
          </section>
        ) : (
          <section className="rounded-3xl bg-navy p-5 text-white shadow-md">
            <p className="text-xs uppercase tracking-wide opacity-70">Bank balance</p>
            <p className={`mt-1 text-3xl font-bold ${view && view.balance < 1000 ? "text-red-300" : ""}`}>{view ? inr(view.balance) : "—"}</p>
            <p className="mt-1 text-xs opacity-70">Linked savings account · as of {view ? shortDate(view.simDate) : "—"}</p>
          </section>
        )}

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
                    {u.needsApproval ? " · needs one-time approval" : ""}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="text-sm font-semibold text-navy">
                    {u.estimated ? "~" : ""}
                    {inr(u.amount)}
                  </span>
                  {u.status && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${DUE_CHIP[u.status].cls}`}>{DUE_CHIP[u.status].label}</span>}
                  {u.riskLevel && u.risk !== undefined && u.status !== "paused" && (
                    <span className={`text-[10px] font-semibold ${u.riskLevel === "high" ? "text-red-600" : u.riskLevel === "medium" ? "text-amber-600" : "text-slate-400"}`}>
                      {u.riskLevel} risk if nothing is done · {Math.round(u.risk * 100)}%
                    </span>
                  )}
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
                    {shortDate(t.date)} · {t.account === "wallet" ? "from reserve" : t.account === "postpaid" ? "Postpaid bridge" : t.category.replace("_", " ")}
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
