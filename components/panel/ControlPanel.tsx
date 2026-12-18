"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { emitEvent, fetchRecentEvents, setScenario, setSimDate, useSimulation } from "@/lib/supabase/sim";
import type { ConnectionStatus, SimEvent, SimState } from "@/lib/supabase/types";
import { addDays, currentMonthIST, dateIn, ordinal, parseScenarioRef, runScenario, scenarioRef, SCENARIOS, simulate } from "@/lib/sim";
import { buildTimeline, type DayMarker } from "@/lib/sim/timeline";
import { inr, shortDate } from "@/lib/format";
import BalanceChart from "./BalanceChart";

const STATUS: Record<ConnectionStatus, { label: string; cls: string }> = {
  live: { label: "Realtime connected", cls: "bg-emerald-100 text-emerald-700" },
  connecting: { label: "Connecting…", cls: "bg-amber-100 text-amber-700" },
  error: { label: "Realtime error", cls: "bg-red-100 text-red-700" },
  unconfigured: { label: "Supabase not configured", cls: "bg-slate-200 text-slate-600" },
};

const MARKER_STYLE: Record<DayMarker["kind"], string> = {
  income: "bg-sky",
  hand_paid: "bg-violet-500",
  refund: "bg-amber-500",
  event: "bg-navy",
  mandate: "",
};

function markerClass(m: DayMarker) {
  if (m.kind === "mandate") return m.ok ? "bg-emerald-500" : "bg-red-600";
  return MARKER_STYLE[m.kind];
}

const LANG: Record<string, string> = { kn: "Kannada", hi: "Hindi", en: "English" };

export default function ControlPanel() {
  const [events, setEvents] = useState<SimEvent[]>([]);
  const onEvent = useCallback((e: SimEvent) => setEvents((prev) => [e, ...prev].slice(0, 20)), []);
  const { state, status } = useSimulation(onEvent);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchRecentEvents().then(setEvents).catch((e) => setLoadError(String(e.message ?? e)));
  }, []);

  // The world is only computed in the browser, once sim_state has arrived.
  if (!state) {
    const s = STATUS[status];
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 text-navy">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky text-lg font-extrabold text-white">SD</div>
        <p className="font-semibold">SafeDebit Control Panel</p>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${s.cls}`}>● {s.label}</span>
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}
      </div>
    );
  }
  return <Workspace state={state} status={status} events={events} />;
}

function Workspace({ state, status, events }: { state: SimState; status: ConnectionStatus; events: SimEvent[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);

  const ref = parseScenarioRef(state.scenario_id);
  const sr = useMemo(() => runScenario(ref.id, ref.demoMonth), [ref.id, ref.demoMonth]);
  const timeline = useMemo(() => buildTimeline(sr), [sr]);
  const view = useMemo(() => simulate(`${ref.id}@${ref.demoMonth}`, state.sim_date), [state.sim_date, ref.id, ref.demoMonth]);
  const simDate = view.simDate;
  const { start, end } = sr.horizon;

  const run = useCallback(async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String((e as { message?: string }).message ?? e));
    } finally {
      setBusy(null);
    }
  }, []);

  const goTo = useCallback(
    (d: string) => {
      const clamped = d < start ? start : d > end ? end : d;
      return run("date", () => setSimDate(clamped));
    },
    [run, start, end],
  );

  const pickScenario = (id: (typeof SCENARIOS)[number]["id"]) => {
    setPlaying(false);
    const month = currentMonthIST();
    run("scenario", () => setScenario(scenarioRef(id, month), dateIn(month, 1)));
  };

  // Play: advance one day per second until the end of the scenario.
  const cursor = useRef(simDate);
  useEffect(() => {
    cursor.current = simDate;
  }, [simDate]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const next = addDays(cursor.current, 1);
      if (next > end) {
        setPlaying(false);
        return;
      }
      cursor.current = next;
      setSimDate(next).catch((e) => {
        setError(String(e.message ?? e));
        setPlaying(false);
      });
    }, 1000);
    return () => clearInterval(t);
  }, [playing, end]);

  const ping = () => run("ping", () => emitEvent("ping", { message: "Hello from the control panel 👋", sent_at: Date.now() }));

  const s = STATUS[status];
  const todayTx = view ? view.transactions.filter((t) => t.date === simDate) : [];
  const failures = view?.failuresToday ?? [];
  const persona = sr.run.spec.persona;

  return (
    <div className="min-h-dvh bg-slate-50 text-navy">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-8 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky font-extrabold text-white">SD</div>
          <div>
            <h1 className="text-lg font-bold">SafeDebit Control Panel</h1>
            <p className="text-xs text-slate-500">Prototype for Paytm Build for India · World without SafeDebit</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={ping} disabled={status === "unconfigured" || busy === "ping"} className="rounded-full bg-mist px-4 py-1.5 text-sm font-semibold hover:bg-sky/20 disabled:opacity-40">
            {busy === "ping" ? "Pinging…" : "Ping phone"}
          </button>
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${s.cls}`}>● {s.label}</span>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 p-6">
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {/* Scenario picker */}
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Scenarios</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
            {SCENARIOS.map((sc) => {
              const active = sc.id === ref.id;
              return (
                <button
                  key={sc.id}
                  onClick={() => pickScenario(sc.id)}
                  disabled={!state || busy === "scenario"}
                  className={`rounded-2xl border p-3 text-left transition disabled:opacity-50 ${
                    active ? "border-sky bg-sky text-white shadow-md" : "border-slate-200 bg-white hover:border-sky/60"
                  }`}
                >
                  <p className={`text-[11px] font-semibold ${active ? "text-white/80" : "text-slate-400"}`}>
                    {sc.n}. {sc.personaName}
                  </p>
                  <p className="text-sm font-bold leading-tight">{sc.title}</p>
                  <p className={`mt-1 line-clamp-2 text-[11px] leading-snug ${active ? "text-white/90" : "text-slate-500"}`}>{sc.story}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Timeline + transport */}
        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {sr.scenario.n}. {sr.scenario.title} · {persona.name}, {persona.occupation}, {persona.city} · {LANG[persona.language]}
              </p>
              <p className="text-3xl font-bold">{view ? new Date(`${simDate}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "—"}</p>
            </div>
            <div className="flex items-center gap-2">
              {[
                ["−1", -1],
                ["+1", 1],
                ["+7", 7],
              ].map(([label, n]) => (
                <button key={label} onClick={() => goTo(addDays(simDate, n as number))} disabled={!state || playing} className="rounded-xl bg-mist px-4 py-2 font-semibold hover:bg-sky/20 disabled:opacity-40">
                  {label}
                </button>
              ))}
              <button
                onClick={() => setPlaying((p) => !p)}
                disabled={!state || (simDate >= end && !playing)}
                className={`w-28 rounded-xl px-4 py-2 font-bold text-white disabled:opacity-40 ${playing ? "bg-navy" : "bg-sky"}`}
              >
                {playing ? "❚❚ Pause" : "▶ Play"}
              </button>
            </div>
          </div>

          <div className="flex gap-[3px]">
            {timeline.map((d) => {
              const selected = d.date === simDate;
              const past = d.date <= simDate;
              const failed = d.markers.some((m) => m.kind === "mandate" && !m.ok);
              return (
                <button
                  key={d.date}
                  onClick={() => goTo(d.date)}
                  title={[shortDate(d.date), `Balance ${inr(d.close)}`, ...d.markers.map((m) => ("amount" in m ? `${m.label} ${inr(m.amount)}` : m.label) + (m.kind === "mandate" ? (m.ok ? " ✓" : " ✕ FAILED") : ""))].join("\n")}
                  className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg pb-1.5 pt-1 text-xs transition ${
                    selected ? "bg-navy text-white" : failed ? "bg-red-50 hover:bg-red-100" : past ? "bg-mist hover:bg-sky/20" : "bg-slate-50 text-slate-400 hover:bg-slate-100"
                  }`}
                >
                  <span className="font-semibold">{d.date.slice(5, 7) !== sr.demoMonth.slice(5) ? `${d.day}′` : d.day}</span>
                  <span className="flex min-h-[18px] flex-col items-center gap-[2px]">
                    {d.markers.slice(0, 4).map((m, k) => (
                      <span key={k} className={`h-[6px] w-[6px] rounded-full ${markerClass(m)} ${selected ? "ring-1 ring-white" : ""}`} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
            {[
              ["bg-sky", "Salary / payout"],
              ["bg-emerald-500", "AutoPay success"],
              ["bg-red-600", "AutoPay failed"],
              ["bg-violet-500", "Hand-paid (UPI to person)"],
              ["bg-amber-500", "Refund"],
              ["bg-navy", "Event"],
            ].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${c}`} />
                {l}
              </span>
            ))}
            <span className="ml-auto">Expected baseline: {sr.scenario.expected.summary}</span>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Chart */}
          <section className="rounded-3xl bg-white p-5 shadow-sm lg:col-span-2">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Bank balance this month</h2>
              <span className="text-xs text-slate-400">Click to jump to a day</span>
            </div>
            <BalanceChart days={timeline} current={simDate} onPick={goTo} />
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-500 md:grid-cols-3">
              {sr.scenario.keyDates.map((k) => (
                <span key={k.label}>
                  <b className="text-navy">{ordinal(k.day)}</b> {k.label}
                </span>
              ))}
            </div>
          </section>

          {/* Selected day */}
          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{shortDate(simDate)} · end of day</h2>
            <p className={`mt-1 text-4xl font-bold ${view && view.balance < 1000 ? "text-red-600" : ""}`}>{view ? inr(view.balance) : "—"}</p>
            <p className="text-xs text-slate-400">Bank balance</p>

            {failures.map((f) => (
              <div key={f.id} className="mt-3 rounded-2xl bg-red-50 p-3 text-sm text-red-800">
                <p className="font-bold">
                  ✕ AutoPay failed{f.attempt === 2 ? " (retry)" : ""}: {f.type} to {f.payee}
                </p>
                <p>
                  Needed {inr(f.amount)}, had {inr(f.balanceBefore)} · ₹500 bounce charge
                </p>
              </div>
            ))}

            <ul className="mt-4 max-h-72 divide-y divide-slate-100 overflow-y-auto text-sm">
              {todayTx.length === 0 && <li className="py-2 text-slate-400">No transactions</li>}
              {todayTx.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{t.counterparty}</span>
                    <span className="text-[11px] text-slate-400">
                      {t.category} · {t.channel.replace("_", " ")}
                      {t.status === "failed" ? " · FAILED" : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 font-semibold ${t.status === "failed" ? "text-red-600 line-through" : t.direction === "credit" ? "text-emerald-600" : ""}`}>
                    {t.direction === "credit" ? "+" : "−"}
                    {inr(t.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Realtime events</h2>
          <ul className="mt-2 divide-y divide-slate-100 font-mono text-xs">
            {events.length === 0 && <li className="py-2 text-slate-400">No events yet</li>}
            {events.slice(0, 6).map((e) => (
              <li key={e.id} className="flex gap-4 py-1.5">
                <span className="w-24 shrink-0 text-slate-400">{new Date(e.created_at).toLocaleTimeString()}</span>
                <span className="w-16 shrink-0 font-semibold text-sky">{e.type}</span>
                <span className="truncate text-slate-600">{JSON.stringify(e.payload)}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
