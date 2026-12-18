"use client";

/**
 * PLACEHOLDER home screen. Deliberately light: the real screens will come
 * from the Stitch design in a later phase. Keep props-only (no data fetching).
 */
import type { ConnectionStatus } from "@/lib/supabase/types";
import VoiceAlertsButton from "./VoiceAlertsButton";

const STATUS: Record<ConnectionStatus, { label: string; dot: string }> = {
  live: { label: "Live", dot: "bg-emerald-400" },
  connecting: { label: "Connecting", dot: "bg-amber-300" },
  error: { label: "Offline", dot: "bg-red-400" },
  unconfigured: { label: "No backend", dot: "bg-slate-300" },
};

const TILES = ["Scan & Pay", "To Mobile", "To Bank", "Balance", "Recharge", "Bills", "Postpaid", "SafeDebit"];

export default function HomeScreen({ simDateLabel, status }: { simDateLabel: string; status: ConnectionStatus }) {
  const s = STATUS[status];
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-white">
      {/* Header (extends under the notch) */}
      <header className="pt-safe bg-sky px-4 pb-5 text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-sm font-bold">P</div>
            <div className="leading-tight">
              <p className="text-xs opacity-80">Good morning</p>
              <p className="font-semibold">Priya</p>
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
        {/* Balance card */}
        <section className="rounded-3xl bg-navy p-5 text-white shadow-md">
          <p className="text-xs uppercase tracking-wide opacity-70">Wallet balance</p>
          <p className="mt-1 text-3xl font-bold">₹12,480</p>
          <div className="mt-4 flex gap-2 text-xs">
            <span className="rounded-full bg-white/15 px-3 py-1">Add money</span>
            <span className="rounded-full bg-white/15 px-3 py-1">History</span>
          </div>
        </section>

        {/* SafeDebit card */}
        <section className="rounded-3xl border border-sky/30 bg-mist p-5">
          <div className="flex items-center justify-between">
            <p className="font-bold text-navy">SafeDebit</p>
            <span className="rounded-full bg-sky px-2.5 py-0.5 text-[11px] font-semibold text-white">Protected</span>
          </div>
          <p className="mt-1 text-sm text-slate-600">Reserve set aside for upcoming AutoPays</p>
          <p className="mt-3 text-2xl font-bold text-navy">₹0</p>
          <p className="text-xs text-slate-500">Predictions arrive in a later phase</p>
        </section>

        <VoiceAlertsButton />

        {/* Tiles */}
        <section className="grid grid-cols-4 gap-y-4 pt-1">
          {TILES.map((t) => (
            <div key={t} className="flex flex-col items-center gap-1.5">
              <div className={`h-12 w-12 rounded-2xl ${t === "SafeDebit" ? "bg-sky" : "bg-mist"}`} />
              <span className="text-center text-[11px] leading-tight text-navy">{t}</span>
            </div>
          ))}
        </section>

        <p className="pt-2 text-center text-[11px] text-slate-400">Prototype for Paytm Build for India</p>
      </main>

      {/* Bottom nav */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[480px] border-t border-slate-100 bg-white/95 backdrop-blur">
        <ul className="grid grid-cols-5 pt-2 text-[11px]">
          {["Home", "Scan", "SafeDebit", "History", "Profile"].map((n, i) => (
            <li key={n} className={`flex flex-col items-center gap-1 ${i === 0 ? "text-sky font-semibold" : "text-slate-500"}`}>
              <span className={`h-6 w-6 rounded-lg ${i === 2 ? "bg-sky" : i === 0 ? "bg-sky/25" : "bg-slate-200"}`} />
              {n}
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
