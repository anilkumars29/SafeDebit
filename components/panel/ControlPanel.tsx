"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearActions, clearAlertLog, clearDecisions, emitEvent, fetchRecentEvents, setScenario, setSimDate, setSimFlags, useSimulation } from "@/lib/supabase/sim";
import type { ConnectionStatus, SimEvent, SimState } from "@/lib/supabase/types";
import { addDays, currentMonthIST, dateIn, ordinal, runScenario, runScenarioOn, scenarioRef, SCENARIOS } from "@/lib/sim";
import { actionText } from "@/lib/voice/phase7";
import { buildTimeline, type DayMarker } from "@/lib/sim/timeline";
import { nextStoryDate, storyMoments, storyOutcome } from "@/lib/sim/story";
import { metrics } from "@/lib/engine/compare";
import { useWorld } from "@/lib/useWorld";
import { inr, shortDate } from "@/lib/format";
import { aiActivity, aiRan, eventMarks, type AiAction } from "@/lib/ai/explain";
import AiActivity from "../ai/AiActivity";
import { Chips, LABELS, RuleChip, Sparkle, useAiLabels } from "../ai/chips";
import { setPref } from "../phone/ui";
import { askedPurchase, scriptedQuestion } from "@/lib/ask/afford";
import BalanceChart from "./BalanceChart";
import PastMonths from "./PastMonths";

const STATUS: Record<ConnectionStatus, { label: string; cls: string }> = {
  live: { label: "Realtime connected", cls: "bg-emerald-100 text-emerald-700" },
  connecting: { label: "Connecting…", cls: "bg-amber-100 text-amber-700" },
  error: { label: "Realtime error", cls: "bg-red-100 text-red-700" },
  unconfigured: { label: "Supabase not configured", cls: "bg-slate-200 text-slate-600" },
};

function markerClass(m: DayMarker) {
  switch (m.kind) {
    case "mandate":
      return m.ok ? (m.bridged ? "bg-indigo-500" : "bg-emerald-500") : "bg-red-600";
    case "income":
      return "bg-sky";
    case "hand_paid":
      return m.ok ? "bg-violet-500" : "bg-violet-500 ring-2 ring-red-500";
    case "refund":
      return "bg-amber-500";
    case "event":
      return "bg-navy";
    case "topup":
      return "bg-teal-500";
    case "alert":
      return "bg-orange-500";
    case "bridge":
      return "bg-indigo-500";
    case "plan":
      return "bg-pink-500";
    case "pace":
      return "bg-yellow-300 ring-1 ring-yellow-600";
    case "user":
      return "bg-fuchsia-600";
  }
}

const LEGEND: [string, string][] = [
  ["bg-sky", "Salary / payout"],
  ["bg-emerald-500", "AutoPay paid"],
  ["bg-red-600", "AutoPay failed"],
  ["bg-violet-500", "Hand-paid (UPI to person)"],
  ["bg-amber-500", "Refund"],
  ["bg-teal-500", "Reserve top-up"],
  ["bg-orange-500", "Shortfall alert"],
  ["bg-indigo-500", "Bridge"],
  ["bg-pink-500", "Plan / check"],
  ["bg-yellow-300 ring-1 ring-yellow-600", "Spending heads-up"],
  ["bg-fuchsia-600", "Done by the user"],
];

const LANG: Record<string, string> = { kn: "Kannada", hi: "Hindi", en: "English" };

export default function ControlPanel() {
  const [events, setEvents] = useState<SimEvent[]>([]);
  const onEvent = useCallback((e: SimEvent) => setEvents((prev) => [e, ...prev].slice(0, 100)), []);
  const { state, status } = useSimulation(onEvent);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchRecentEvents(100).then(setEvents).catch((e) => setLoadError(String(e.message ?? e)));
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
  const [alertLog, setAlertLog] = useState<{ at: string; sent: string[]; failed: string[] }[]>([]);

  const { ref, scenarioKey, mode, decisionMode, forecaster, decisions, actions, view, phase3Ready, phase4Ready } = useWorld(state);
  const scenarioId = ref!.id;
  const demoMonth = ref!.demoMonth;
  const sr = useMemo(() => runScenario(scenarioId, demoMonth, actions), [scenarioId, demoMonth, actions]);
  const onRun = useMemo(() => runScenarioOn(scenarioId, demoMonth, { decisions, decisionMode, forecaster, actions }), [scenarioId, demoMonth, decisions, decisionMode, forecaster, actions]);
  const riskByDate = useMemo(() => {
    const m = new Map<string, { risk: number; level: string }>();
    for (const u of view?.upcoming ?? []) {
      if (u.risk === undefined) continue;
      const cur = m.get(u.date);
      if (!cur || u.risk > cur.risk) m.set(u.date, { risk: u.risk, level: u.riskLevel ?? "low" });
    }
    return m;
  }, [view]);
  const world = mode === "on" ? onRun : sr.run;
  const { start, end } = sr.horizon;
  const timeline = useMemo(() => buildTimeline(sr, world), [sr, world]);
  const simDate = view!.simDate;
  const labels = useAiLabels();
  // the speech and language models run on the server, which reports each use as an event
  const heard = useMemo(() => {
    const restarted = events.find((e) => e.type === "restart" && e.payload.scenario === scenarioKey)?.created_at ?? "";
    return events
      .filter((e) => e.type === "ai_used" && e.payload.scenario === scenarioKey && e.created_at > restarted)
      .reverse()
      .flatMap((e): AiAction[] => {
        const p = e.payload as { date: string; heard: string | null; by: string; tool: string | null };
        return [
          ...(p.heard ? [{ key: `${e.id}h`, date: p.date, who: `AI speech to text (${p.heard === "sarvam" ? "Sarvam" : "Whisper"})`, text: "heard a spoken request" }] : []),
          ...(p.by === "model" ? [{ key: `${e.id}m`, date: p.date, who: "AI language model", text: `understood a request${p.tool ? `: ${p.tool.replace(/([A-Z])/g, " $1").replaceAll("_", " ").toLowerCase()}` : ""}` }] : []),
        ];
      });
  }, [events, scenarioKey]);
  const allAi = useMemo(() => aiActivity(world, end), [world, end]);
  const aiOff = mode === "off" ? "SafeDebit is off: no AI running" : forecaster === "rules" ? "AI off: rules only" : null;
  const aiNow = useMemo(() => [...allAi, ...heard].filter((a) => a.date <= simDate && a.date.startsWith(demoMonth)).sort((a, b) => a.date.localeCompare(b.date)), [allAi, heard, simDate, demoMonth]);
  const foundOn = useMemo(() => new Set(allAi.filter((a) => a.key.includes("|found|")).map((a) => a.date)), [allAi]);
  const moments = useMemo(() => storyMoments(scenarioId, demoMonth), [scenarioId, demoMonth]);
  const isHero = moments.length > 0;
  const moment = moments.findLast((m) => m.date <= simDate);
  // day 9: the story waits for her question, then for what she decides
  const purchase = askedPurchase(view);
  const toAsk = purchase && !purchase.decision ? purchase : undefined;
  const restartedAt = events.find((e) => e.type === "restart" && e.payload.scenario === scenarioKey)?.created_at ?? "";
  const question = toAsk && (events.find((e) => e.type === "afford_asked" && e.payload.scenario === scenarioKey && e.payload.date === simDate && e.created_at > restartedAt)?.payload as { question: string; answer: string } | undefined);
  const outcome = toAsk && moment ? { ok: true, text: question ? `She asked: “${question.question}” ${question.answer}` : `On the phone, tap the mic and say: “${scriptedQuestion(toAsk)}”` } : moment && storyOutcome(moment, world);
  const nextStop = isHero ? nextStoryDate(scenarioId, demoMonth, simDate) : null;
  const sd = view!.safedebit;
  const waiting = mode === "on" && !!sd?.waitingFor.length;
  const limit = mode === "on" && onRun.haltedAt ? onRun.haltedAt : end;

  const mOff = useMemo(() => metrics(sr.run, start, end), [sr, start, end]);
  const mOn = useMemo(() => metrics(onRun, start, end), [onRun, start, end]);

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

  // after the date moves, ask the server to send any real alerts for that day
  // (the server checks the "Send real alerts" switch and never sends twice)
  const realAlerts = state.real_alerts === true;
  const dispatch = useCallback(() => {
    if (!realAlerts) return;
    fetch("/api/alerts/dispatch", { method: "POST" })
      .then((r) => r.json())
      .then((j) => {
        const sent = (j.results ?? []).filter((x: { status: string }) => x.status === "sent").map((x: { channel: string; alert: string }) => `${x.channel}: ${x.alert.replaceAll("_", " ")}`);
        const failed = (j.results ?? []).filter((x: { status: string }) => x.status !== "sent").map((x: { channel: string; detail?: string }) => `${x.channel}: ${x.detail}`);
        if (sent.length || failed.length) setAlertLog((l) => [{ at: new Date().toLocaleTimeString(), sent, failed }, ...l].slice(0, 6));
      })
      .catch(() => {});
  }, [realAlerts]);

  const goTo = useCallback(
    (d: string) => {
      const clamped = d < start ? start : d > limit ? limit : d;
      return run("date", async () => {
        await setSimDate(clamped);
        dispatch();
      });
    },
    [run, start, limit, dispatch],
  );

  const pickScenario = (id: (typeof SCENARIOS)[number]["id"]) => {
    setPlaying(false);
    const month = currentMonthIST();
    const key = scenarioRef(id, month);
    run("scenario", async () => {
      await clearDecisions(key); // replay from a clean slate
      await clearActions(key);
      await setScenario(key, dateIn(month, 1));
    });
  };

  // Restart story: day 1, no decisions, alerts may be sent again; every switch stays as it is
  const restartStory = () => {
    setPlaying(false);
    setAlertLog([]);
    const month = currentMonthIST();
    const key = scenarioRef(scenarioId, month);
    run("scenario", async () => {
      await clearDecisions(key);
      await clearActions(key);
      await clearAlertLog(key);
      await setScenario(key, dateIn(month, 1));
      await emitEvent("restart", { scenario: key }); // the phone speaks its lines again
    });
  };

  // Play: one day per second; in ask mode it waits at an offer until the phone answers.
  const cursor = useRef(simDate);
  const dispatchRef = useRef(dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);
  const limits = useRef({ limit, end, waiting });
  useEffect(() => {
    cursor.current = simDate;
    limits.current = { limit, end, waiting };
  }, [simDate, limit, end, waiting]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const next = addDays(cursor.current, 1);
      if (next > limits.current.limit) {
        if (!limits.current.waiting) setPlaying(false);
        return; // waiting for the phone: keep the clock running, don't advance
      }
      cursor.current = next;
      setSimDate(next).then(() => dispatchRef.current()).catch((e) => {
        setError(String(e.message ?? e));
        setPlaying(false);
      });
    }, 1000);
    return () => clearInterval(t);
  }, [playing]);

  const ping = () => run("ping", () => emitEvent("ping", { message: "Hello from the control panel 👋", sent_at: Date.now() }));
  const s = STATUS[status];
  const todayTx = view!.transactions.filter((t) => t.date === simDate);
  const failures = view!.failuresToday;
  const persona = sr.run.spec.persona;
  const sdToday = (sd?.eventsToday ?? []).filter((e) => !(toAsk && !question && e.decisionKey === toAsk.key));

  return (
    <div className="min-h-dvh bg-slate-50 text-navy">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-8 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky font-extrabold text-white">SD</div>
          <div>
            <h1 className="text-lg font-bold">SafeDebit Control Panel</h1>
            <p className="text-xs text-slate-500">Prototype for Paytm Build for India</p>
          </div>
        </div>

        {/* Big OFF / ON switch */}
        <div className="flex items-center gap-4">
          <div className="flex rounded-2xl bg-slate-100 p-1 text-lg font-extrabold">
            {(["off", "on"] as const).map((m) => (
              <button
                key={m}
                onClick={() => run("mode", () => setSimFlags({ safedebit_on: m === "on" }))}
                className={`rounded-xl px-6 py-2 transition ${mode === m ? (m === "on" ? "bg-emerald-500 text-white shadow" : "bg-slate-700 text-white shadow") : "text-slate-400 hover:text-navy"}`}
              >
                SafeDebit {m.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="text-xs">
            <p className="mb-1 font-semibold uppercase tracking-wide text-slate-400">User decisions</p>
            <div className="flex rounded-xl bg-slate-100 p-0.5 font-semibold">
              {(["ask", "auto"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => run("dmode", () => setSimFlags({ decision_mode: m }))}
                  className={`rounded-lg px-3 py-1 ${decisionMode === m ? "bg-white text-navy shadow" : "text-slate-400"}`}
                >
                  {m === "ask" ? "Ask on phone" : "Auto-accept"}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xs">
            <p className="mb-1 font-semibold uppercase tracking-wide text-slate-400">Forecaster</p>
            <div className="flex rounded-xl bg-slate-100 p-0.5 font-semibold">
              {(["rules", "ai"] as const).map((m) => (
                <button key={m} onClick={() => run("fc", () => setSimFlags({ forecaster: m }))} className={`rounded-lg px-3 py-1 ${forecaster === m ? "bg-white text-navy shadow" : "text-slate-400"}`}>
                  {m === "ai" ? "AI" : "Rules"}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xs">
            <p className="mb-1 font-semibold uppercase tracking-wide text-slate-400">Send real alerts</p>
            <div className="flex rounded-xl bg-slate-100 p-0.5 font-semibold">
              {([false, true] as const).map((v) => (
                <button key={String(v)} onClick={() => run("real", () => setSimFlags({ real_alerts: v }))} className={`rounded-lg px-3 py-1 ${realAlerts === v ? (v ? "bg-red-500 text-white shadow" : "bg-white text-navy shadow") : "text-slate-400"}`}>
                  {v ? "On" : "Off"}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xs">
            <p className="mb-1 font-semibold uppercase tracking-wide text-slate-400">Show AI labels</p>
            <div className="flex rounded-xl bg-slate-100 p-0.5 font-semibold">
              {([false, true] as const).map((v) => (
                <button
                  key={String(v)}
                  aria-label={`AI labels ${v ? "on" : "off"}`}
                  onClick={() => {
                    setPref(LABELS, v ? null : "off");
                    run("labels", () => emitEvent("ai_labels", { on: v })); // the phone follows
                  }}
                  className={`rounded-lg px-3 py-1 ${labels === v ? "bg-white text-navy shadow" : "text-slate-400"}`}
                >
                  {v ? "On" : "Off"}
                </button>
              ))}
            </div>
          </div>
          <button onClick={ping} disabled={status === "unconfigured" || busy === "ping"} className="rounded-full bg-mist px-4 py-1.5 text-sm font-semibold hover:bg-sky/20 disabled:opacity-40">
            Ping phone
          </button>
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${s.cls}`}>● {s.label}</span>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 p-6">
        {!phase3Ready && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Phase 3 database changes not found: run <code>supabase/phase3.sql</code> in the Supabase SQL editor to enable the OFF/ON switch and phone decisions.
          </p>
        )}
        {phase4Ready && state.real_alerts === undefined && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Run <code>supabase/phase5.sql</code> in the Supabase SQL editor to enable push notifications and the Send real alerts switch.
          </p>
        )}
        {phase3Ready && !phase4Ready && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Using the AI forecaster. Run <code>supabase/phase4.sql</code> in the Supabase SQL editor to enable the Rules / AI switch.
          </p>
        )}
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {labels && <AiActivity actions={aiNow} today={simDate} start={start} off={aiOff} />}

        {/* Scenario picker */}
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Scenarios</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
            {SCENARIOS.map((sc) => {
              const active = sc.id === scenarioId;
              return (
                <button
                  key={sc.id}
                  onClick={() => pickScenario(sc.id)}
                  disabled={busy === "scenario"}
                  className={`rounded-2xl border p-3 text-left transition disabled:opacity-50 ${active ? "border-sky bg-sky text-white shadow-md" : "border-slate-200 bg-white hover:border-sky/60"}`}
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

        {/* OFF vs ON comparison */}
        <section className={`grid grid-cols-2 gap-3 ${isHero ? "md:grid-cols-6" : "md:grid-cols-5"}`}>
          {[
            ["AutoPays failed", mOff.failedFirstAttempts, mOn.failedFirstAttempts, (n: number) => String(n)],
            ["EMI / insurance failed", mOff.failedEmiOrInsurance, mOn.failedEmiOrInsurance, (n: number) => String(n)],
            ...(isHero ? [["Rent transfers failed", mOff.handPaidFailed, mOn.handPaidFailed, (n: number) => String(n)]] : []),
            ["Bounce charges paid", mOff.bounceCharges, mOn.bounceCharges, inr],
            ["Bridges used", mOff.bridgesUsed, mOn.bridgesUsed, (n: number) => String(n)],
            ["Spending held back", mOff.spendHeldBack, mOn.spendHeldBack, inr],
          ].map(([label, off, on, fmt]) => {
            const f = fmt as (n: number) => string;
            return (
              <div key={label as string} className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label as string}</p>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className={`text-xl font-bold ${mode === "off" ? "text-navy" : "text-slate-400"}`}>{f(off as number)}</span>
                  <span className="text-slate-300">→</span>
                  <span className={`text-xl font-bold ${mode === "on" ? "text-emerald-600" : "text-slate-400"}`}>{f(on as number)}</span>
                </div>
                <p className="text-[10px] text-slate-400">OFF → ON ({forecaster === "ai" ? "AI" : "Rules"}){onRun.haltedAt ? " (so far)" : ""}</p>
              </div>
            );
          })}
        </section>

        {/* Timeline + transport */}
        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {sr.scenario.n}. {sr.scenario.title} · {persona.name}, {persona.occupation}, {persona.city} · {LANG[persona.language]}
                {mode === "on" && ` · SafeDebit on from ${shortDate(onRun.optInDate)}`}
              </p>
              <p className="text-3xl font-bold">{new Date(`${simDate}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</p>
            </div>
            <div className="flex items-center gap-2">
              {waiting && <span className="animate-pulse rounded-full bg-amber-100 px-3 py-1.5 text-sm font-semibold text-amber-800">⏸ {toAsk ? `Waiting for ${view!.persona.name.split(" ")[0]}'s ${question ? "answer" : "question"}` : "Waiting for the phone…"}</span>}
              {(
                [
                  ["−1", -1],
                  ["+1", 1],
                  ["+7", 7],
                ] as const
              ).map(([label, n]) => (
                <button key={label} onClick={() => goTo(addDays(simDate, n))} disabled={playing} className="rounded-xl bg-mist px-4 py-2 font-semibold hover:bg-sky/20 disabled:opacity-40">
                  {label}
                </button>
              ))}
              {isHero && (
                <>
                  <button onClick={restartStory} disabled={busy === "scenario"} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold hover:bg-slate-50 disabled:opacity-40">
                    ↺ Restart story
                  </button>
                  <button
                    onClick={() => nextStop && goTo(nextStop)}
                    disabled={playing || !nextStop || busy !== null || (waiting && simDate >= limit)}
                    title={waiting && simDate >= limit ? "Answer the card on the phone first" : undefined}
                    className="rounded-xl bg-navy px-4 py-2 font-bold text-white disabled:opacity-40"
                  >
                    Next moment ⏭
                  </button>
                </>
              )}
              <button
                onClick={() => setPlaying((p) => !p)}
                disabled={simDate >= end && !playing}
                className={`w-28 rounded-xl px-4 py-2 font-bold text-white disabled:opacity-40 ${playing ? "bg-navy" : "bg-sky"}`}
              >
                {playing ? "❚❚ Pause" : "▶ Play"}
              </button>
            </div>
          </div>

          {isHero && simDate === end ? (
            <p className={`mb-3 rounded-2xl p-3 text-sm ${(mode === "on" ? mOn : mOff).failedDebits ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
              <b>End of the month · SafeDebit {mode.toUpperCase()}</b>
              <br />
              {((m) => `${m.failedFirstAttempts} AutoPays failed, ${m.handPaidFailed} rent transfer${m.handPaidFailed === 1 ? "" : "s"} failed, ${inr(m.bounceCharges)} in bounce charges${m.bridgesUsed ? `, ${m.bridgesRepaidOnTime} of ${m.bridgesUsed} bridge repaid on time` : ""}.`)(mode === "on" ? mOn : mOff)}
            </p>
          ) : moment && outcome && (
            <p className={`mb-3 flex items-center gap-3 rounded-2xl p-3 text-sm ${outcome.ok ? "bg-mist" : "bg-red-50 text-red-800"}`}>
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-extrabold text-white ${outcome.ok ? "bg-navy" : "bg-red-600"}`}>{moment.n}</span>
              <span>
                <b>
                  {shortDate(moment.date)} · {moment.title}
                </b>
                <br />
                {outcome.text}
              </span>
            </p>
          )}

          <div className="flex gap-[3px]">
            {timeline.map((d) => {
              const badge = moments.find((m) => m.date === d.date);
              const selected = d.date === simDate;
              const past = d.date <= simDate;
              const failed = d.markers.some((m) => m.kind === "mandate" && !m.ok);
              return (
                <button
                  key={d.date}
                  onClick={() => goTo(d.date)}
                  disabled={d.locked}
                  title={[
                    ...(badge ? [`${badge.n}. ${badge.title}`] : []),
                    shortDate(d.date),
                    d.locked ? "Waiting for a phone decision" : `Bank ${inr(d.close)}${d.reserve !== undefined && mode === "on" ? ` · Reserve ${inr(d.reserve)}` : ""}`,
                    ...d.markers.map((m) => ("amount" in m && m.kind !== "topup" ? `${m.label} ${inr(m.amount)}` : m.label) + (m.kind === "mandate" ? (m.ok ? " ✓" : " ✕ FAILED") : "")),
                  ].join("\n")}
                  className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg pb-1.5 pt-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    selected ? "bg-navy text-white" : failed ? "bg-red-50 hover:bg-red-100" : past ? "bg-mist hover:bg-sky/20" : "bg-slate-50 text-slate-400 hover:bg-slate-100"
                  }`}
                >
                  <span className="font-semibold">{d.date.slice(5, 7) !== sr.demoMonth.slice(5) ? `${d.day}′` : d.day}</span>
                  {isHero && (
                    <span title={badge && `${badge.n}. ${badge.title}`} className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[10px] font-extrabold ${badge ? (selected ? "bg-white text-navy" : "bg-navy text-white") : "invisible"}`}>
                      {badge?.n}
                    </span>
                  )}
                  <span className="flex min-h-[18px] flex-col items-center gap-[2px]">
                    {labels && foundOn.has(d.date) && <Sparkle className={`h-3 w-3 ${selected ? "text-white" : "text-[#7c3aed]"}`} />}
                    {d.markers.slice(0, 5).map((m, k) =>
                      labels && aiRan(world) && (m.kind === "alert" || m.kind === "pace") ? (
                        <Sparkle key={k} className={`h-3 w-3 ${selected ? "text-white" : "text-[#7c3aed]"}`} />
                      ) : (
                        <span key={k} className={`h-[6px] w-[6px] rounded-full ${markerClass(m)} ${selected ? "ring-1 ring-white" : ""}`} />
                      ),
                    )}
                  </span>
                  {mode === "on" && riskByDate.has(d.date) && (
                    <span
                      title={`Failure risk if nothing is done: ${Math.round(riskByDate.get(d.date)!.risk * 100)}%`}
                      className={`rounded px-0.5 text-[9px] font-bold ${riskByDate.get(d.date)!.level === "high" ? "bg-red-600 text-white" : riskByDate.get(d.date)!.level === "medium" ? "bg-amber-200 text-amber-900" : "text-emerald-700"}`}
                    >
                      {Math.round(riskByDate.get(d.date)!.risk * 100)}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            {LEGEND.filter(([, l]) => mode === "on" || !/Reserve|Shortfall|Bridge|Plan|Spending/.test(l)).map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${c}`} />
                {l}
              </span>
            ))}
            {labels && aiRan(world) && (
              <span className="flex items-center gap-1.5">
                <Sparkle className="h-3 w-3 text-[#7c3aed]" /> Found or predicted by AI
              </span>
            )}
            <span className="ml-auto max-w-xl text-right">
              <b>OFF:</b> {sr.scenario.expected.summary} <b>ON:</b> {sr.scenario.expectedOn}
            </span>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <section className="rounded-3xl bg-white p-5 shadow-sm lg:col-span-2">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Balance this month</h2>
              <span className="text-xs text-slate-400">Click to jump to a day</span>
            </div>
            <BalanceChart days={timeline} current={simDate} onPick={goTo} showReserve={mode === "on"} />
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
            <div className="mt-1 flex items-end gap-6">
              <div>
                <p className={`text-4xl font-bold ${view!.balance < 1000 ? "text-red-600" : ""}`}>{inr(view!.balance)}</p>
                <p className="text-xs text-slate-400">Bank balance</p>
              </div>
              {mode === "on" && sd?.active && (
                <div>
                  <p className="text-2xl font-bold text-emerald-700">{inr(sd.reserve)}</p>
                  <p className="text-xs text-slate-400">Reserve (target {inr(sd.target)})</p>
                </div>
              )}
            </div>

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
            {mode === "on" &&
              sdToday
                .filter((e) => e.type !== "reserve_topped_up" || e.payload?.preDebit)
                .map((e, i) => (
                  <div key={i} className={`mt-2 rounded-xl p-2 text-xs ${e.type === "mandate_paid_from_reserve" ? "bg-emerald-50 text-emerald-800" : e.type.startsWith("bridge") ? "bg-indigo-50 text-indigo-800" : e.type === "shortfall_predicted" ? "bg-orange-50 text-orange-800" : e.type === "spending_pace" ? "bg-yellow-50 text-yellow-900" : "bg-slate-50 text-slate-700"}`}>
                    <Chips still marks={eventMarks(e, world)} className="mb-1" />
                    <b>{e.type === "spending_pace" ? "spending heads-up" : e.type.replaceAll("_", " ")}</b>
                    {e.stage ? ` (${e.stage})` : ""}: {e.message}
                  </div>
                ))}

            {view!.actionsToday.map((r) => {
              const line = actionText(r, sd?.goals ?? [], "en", false);
              return (
                line && (
                  <p key={r.action.key} className={`mt-2 rounded-xl p-2 text-xs ${r.ok ? "bg-fuchsia-50 text-fuchsia-900" : "bg-red-50 text-red-800"}`}>
                    {r.action.kind === "payment" && (
                      <span className="mb-1 block">
                        <RuleChip label="payment safety check" />
                      </span>
                    )}
                    <b>user · {r.action.kind.replace("_", " ")}</b>: {line.text}
                  </p>
                )
              );
            })}

            <ul className="mt-4 max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
              {todayTx.length === 0 && <li className="py-2 text-slate-400">No transactions</li>}
              {todayTx.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{t.counterparty}</span>
                    <span className="text-[11px] text-slate-400">
                      {t.category.replace("_", " ")} · {t.account === "wallet" ? "wallet reserve" : t.account === "postpaid" ? "Postpaid bridge" : t.channel.replace("_", " ")}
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

        {isHero && <PastMonths view={view!} demoMonth={demoMonth} />}

        {mode === "on" && (
          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <div className="flex items-baseline justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Detected commitments · {persona.name}</h2>
              <span className="text-xs text-slate-400">
                {forecaster === "ai" ? "Regular UPI payments to people with no mandate, found by the AI" : "The rule forecaster cannot see hand-paid commitments"}
              </span>
            </div>
            {forecaster === "ai" && (sd?.detected.length ?? 0) === 0 && <p className="mt-2 text-sm text-slate-400">None found</p>}
            <ul className="mt-2 grid gap-2 md:grid-cols-2">
              {(forecaster === "ai" ? (sd?.detected ?? []) : []).map((c) => {
                const kept = sd?.commitments.find((k) => k.id === c.id);
                const offer = onRun.offers.find((o) => o.key === `confirm_commitment:${c.id}`);
                const state = kept ? (kept.confirmed ? "Confirmed · kept aside" : "High confidence · kept aside") : offer?.decision === "decline" ? "User said no · ignored" : offer && !offer.decision ? "Waiting for the phone" : "Not used";
                return (
                  <li key={c.id} className="rounded-2xl border border-slate-100 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {c.counterparty} <span className="font-normal text-slate-400">· {c.kind.replace("_", " ")}</span>
                      </span>
                      <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-bold">{Math.round(c.confidence * 100)}%</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{c.reason}</p>
                    <p className={`mt-1 text-[11px] font-semibold ${kept ? "text-emerald-700" : "text-slate-400"}`}>{state}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {alertLog.length > 0 && (
          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Real alerts sent</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {alertLog.map((a, i) => (
                <li key={i}>
                  <span className="text-slate-400">{a.at}</span> {a.sent.length ? <span className="text-emerald-700">✓ {a.sent.join(", ")}</span> : null} {a.failed.length ? <span className="text-red-600">✕ {a.failed.join("; ")}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Realtime · decisions for {scenarioKey}: {Object.keys(decisions).length ? Object.entries(decisions).map(([k, v]) => `${k.split(":")[0]} ${v}`).join(", ") : "none yet"}
          </h2>
          <ul className="mt-2 divide-y divide-slate-100 font-mono text-xs">
            {events.slice(0, 5).map((e) => (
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
