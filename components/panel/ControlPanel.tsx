"use client";

import { useCallback, useEffect, useState } from "react";
import { emitEvent, fetchRecentEvents, formatSimDate, setSimDate, useSimulation } from "@/lib/supabase/sim";
import type { ConnectionStatus, SimEvent } from "@/lib/supabase/types";

const STATUS: Record<ConnectionStatus, { label: string; cls: string }> = {
  live: { label: "Realtime connected", cls: "bg-emerald-100 text-emerald-700" },
  connecting: { label: "Connecting…", cls: "bg-amber-100 text-amber-700" },
  error: { label: "Realtime error", cls: "bg-red-100 text-red-700" },
  unconfigured: { label: "Supabase not configured", cls: "bg-slate-200 text-slate-600" },
};

function shiftDate(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export default function ControlPanel() {
  const [events, setEvents] = useState<SimEvent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("Hello from the control panel 👋");

  const onEvent = useCallback((e: SimEvent) => setEvents((prev) => [e, ...prev].slice(0, 30)), []);
  const { state, status } = useSimulation(onEvent);

  useEffect(() => {
    fetchRecentEvents().then(setEvents).catch((e) => setError(String(e.message ?? e)));
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String((e as { message?: string }).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  const ping = () => run("ping", () => emitEvent("ping", { message, sent_at: Date.now() }));
  const changeDate = (d: string) => d && run("date", () => setSimDate(d));

  const s = STATUS[status];
  const simDate = state?.sim_date ?? "";

  return (
    <div className="min-h-dvh bg-slate-50 text-navy">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-8 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky font-extrabold text-white">SD</div>
          <div>
            <h1 className="text-lg font-bold">SafeDebit Control Panel</h1>
            <p className="text-xs text-slate-500">Prototype for Paytm Build for India</p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${s.cls}`}>● {s.label}</span>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-8 lg:grid-cols-3">
        {/* Sim clock */}
        <section className="rounded-3xl bg-white p-6 shadow-sm lg:col-span-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">Simulated date</p>
          <p className="mt-2 text-5xl font-bold" data-testid="panel-sim-date">
            {formatSimDate(simDate)}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={simDate}
              onChange={(e) => changeDate(e.target.value)}
              disabled={!state || busy === "date"}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-lg"
            />
            {[-1, 1, 7, 30].map((n) => (
              <button
                key={n}
                disabled={!state || !!busy}
                onClick={() => changeDate(shiftDate(simDate, n))}
                className="rounded-xl bg-mist px-4 py-2.5 font-semibold hover:bg-sky/20 disabled:opacity-40"
              >
                {n > 0 ? `+${n}` : n} day{Math.abs(n) > 1 ? "s" : ""}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Scenario: {state?.scenario_id ?? "—"} · User: {state?.active_user_id ?? "—"} · Updated{" "}
            {state ? new Date(state.updated_at).toLocaleTimeString() : "—"}
          </p>
        </section>

        {/* Ping */}
        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">Realtime proof</p>
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="mt-4 w-full rounded-xl border border-slate-300 px-4 py-2.5"
          />
          <button
            onClick={ping}
            disabled={status === "unconfigured" || busy === "ping"}
            className="mt-3 w-full rounded-2xl bg-sky py-4 text-lg font-bold text-white shadow hover:brightness-105 active:scale-[0.99] disabled:opacity-40"
          >
            {busy === "ping" ? "Sending…" : "Ping phone"}
          </button>
          {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <p className="mt-4 text-xs text-slate-400">Phone app: open /app on the iPhone</p>
        </section>

        {/* Event log */}
        <section className="rounded-3xl bg-white p-6 shadow-sm lg:col-span-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">Event stream</p>
          <ul className="mt-3 divide-y divide-slate-100 font-mono text-sm">
            {events.length === 0 && <li className="py-3 text-slate-400">No events yet</li>}
            {events.map((e) => (
              <li key={e.id} className="flex gap-4 py-2">
                <span className="w-24 shrink-0 text-slate-400">{new Date(e.created_at).toLocaleTimeString()}</span>
                <span className="w-20 shrink-0 font-semibold text-sky">{e.type}</span>
                <span className="truncate text-slate-600">{JSON.stringify(e.payload)}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
