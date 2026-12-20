"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { recordAction, recordDecision, useSimulation } from "@/lib/supabase/sim";
import type { PingPayload, SimEvent } from "@/lib/supabase/types";
import { useWorld } from "@/lib/useWorld";
import { playChime, voiceAlertsEnabled } from "@/lib/audio";
import { prefetch, speak, stopSpeaking } from "@/lib/voice/client";
import { voiceLinesFor, type Lang } from "@/lib/voice/templates";
import type { Offer, SimView } from "@/lib/sim";
import { shortDate } from "@/lib/format";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import type { Intent, PayIntent } from "@/lib/pay/resolve";
import { askedPurchase } from "@/lib/ask/afford";
import Afford, { type AffordQuestion } from "./Afford";
import PayFlow from "./PayFlow";
import type { AskAi } from "@/lib/ai/explain";
import { LABELS, resetGlow, SpeakingChip } from "../ai/chips";
import Toast, { type ToastData } from "./Toast";
import { Icon, setPref, usePref } from "./ui";
import HomeTab from "./tabs/HomeTab";
import SafeDebitTab from "./tabs/SafeDebitTab";
import HistoryTab, { type HistoryFocus } from "./tabs/HistoryTab";
import SettingsTab from "./tabs/SettingsTab";

export type Tab = "home" | "safedebit" | "history" | "settings";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "safedebit", label: "SafeDebit", icon: "shield" },
  { id: "history", label: "History", icon: "clock" },
  { id: "settings", label: "Settings", icon: "gear" },
];

const voiceSub = (cb: () => void) => {
  window.addEventListener("sd-voice", cb);
  return () => window.removeEventListener("sd-voice", cb);
};

/**
 * Phone container: realtime, the simulated world, tabs, toasts and spoken alerts.
 * Tabs are props-only screens.
 */
export default function PhoneApp() {
  const [tab, setTab] = useState<Tab>("home");
  const [focusAsk, setFocusAsk] = useState(0);
  const [focusHistory, setFocusHistory] = useState<HistoryFocus | null>(null);
  const [paceSeen, setPaceSeen] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  // the open pay / split / goal sheet; the number makes every request start fresh
  const [flow, setFlow] = useState<{ n: number; intent: PayIntent | null; ai?: AskAi } | null>(null);
  // the open Afford Check, for one day only; `opened` = the purchase it has opened for by itself
  const [afford, setAfford] = useState<{ n: number; date: string; q?: AffordQuestion } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((t: ToastData) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  // "Restart story" on the panel: speak every line again and go back to Home
  const spoken = useRef(new Set<string>());
  const [replay, setReplay] = useState(0);
  const onEvent = useCallback(
    (e: SimEvent) => {
      if (e.type === "restart") {
        stopSpeaking();
        spoken.current.clear();
        resetGlow();
        setPaceSeen(null);
        setTab("home");
        setFlow(null);
        setAfford(null);
        setOpened(null);
        setReplay((n) => n + 1);
        return;
      }
      if (e.type === "ai_labels") return setPref(LABELS, e.payload.on === false ? "off" : null);
      if (e.type !== "ping") return;
      const p = e.payload as Partial<PingPayload>;
      const latency = p.sent_at ? Date.now() - p.sent_at : null;
      showToast({ id: e.id, title: "Ping from control panel", body: p.message ?? "Hello", meta: latency !== null && latency >= 0 && latency < 60_000 ? `arrived in ${latency} ms` : undefined });
      playChime();
    },
    [showToast],
  );

  const { state, status } = useSimulation(onEvent);
  const { view, scenarioKey, preview } = useWorld(state);
  const openAfford = (q?: AffordQuestion) => {
    setFlow(null);
    if (view) setAfford((a) => ({ n: (a?.n ?? 0) + 1, date: view.simDate, q }));
  };
  const openFlow = (intent: Intent | null, ai?: AskAi, text = "") => {
    if (intent?.kind === "affordability_check") return openAfford({ intent, ai, text });
    setAfford(null);
    setFlow((f) => ({ n: (f?.n ?? 0) + 1, intent, ai }));
  };
  // hero story, day 9: the user asks before anything is shown, so the phone opens the question by itself
  const purchase = askedPurchase(view);
  const toAsk = purchase && !purchase.decision ? purchase : undefined;
  if (view && toAsk && opened !== toAsk.key) {
    setOpened(toAsk.key);
    setTab("home");
    openAfford();
  }
  if (opened && view && !toAsk && view.simDate < opened.slice(-10)) setOpened(null); // replayed from an earlier day
  const realAlerts = state?.real_alerts === true;
  /** The only way this phone changes money: ask the simulator first, then save, then send real alerts if they are on. */
  const act = async (a: UserAction): Promise<ActionResult> => {
    if (!scenarioKey) throw new Error("Not connected yet");
    // a category correction moves no money: nothing to check
    const r = a.kind === "category_fix" ? { action: a, ok: true } : preview(a);
    if (!r) throw new Error("SafeDebit is waiting for your answer on Home. Please answer that card first.");
    if (!r.ok) throw new Error(r.reason === "kept_money" ? "This would use money kept for your dues." : r.reason === "reserve_first" ? "Your dues come first: this isn't safe to save right now." : "There isn't enough money for this.");
    await recordAction(scenarioKey, a);
    if (realAlerts) fetch("/api/alerts/dispatch", { method: "POST" }).catch(() => {});
    return r;
  };

  // language: chosen in Settings for this scenario, else the persona's own language
  const chosen = usePref(scenarioKey ? `sd_lang:${scenarioKey}` : "sd_lang:none") as Lang | null;
  const lang: Lang = chosen ?? (view?.scenario.hero ? "en" : (view?.persona.language as Lang)) ?? "en"; // the live demo runs in English
  const voiceOn = useSyncExternalStore(voiceSub, voiceAlertsEnabled, () => false);

  // failures: chime once
  const failureKey = view?.failuresToday.map((f) => f.id).join(",") ?? "";
  const lastFailure = useRef("");
  useEffect(() => {
    if (failureKey && failureKey !== lastFailure.current) playChime();
    lastFailure.current = failureKey;
  }, [failureKey]);

  // green toast when a due is paid from the reserve
  const paidMsg = (view?.safedebit?.eventsToday ?? [])
    .filter((e) => e.type === "mandate_paid_from_reserve")
    .map((p) => p.message)
    .join(" ");
  const paidKey = paidMsg ? `${view!.simDate}:${paidMsg}` : "";
  const lastPaid = useRef("");
  useEffect(() => {
    if (!paidKey || paidKey === lastPaid.current) return;
    lastPaid.current = paidKey;
    showToast({ id: paidKey, tone: "success", title: "Paid from your SafeDebit reserve", body: paidMsg });
    if (!voiceOn) playChime();
  }, [paidKey, paidMsg, showToast, voiceOn]);

  // hero story: moving to another day cuts off the previous day's lines, so the voice never lags the demo
  const storyDay = view?.scenario.hero ? view.simDate : null;
  useEffect(() => {
    if (storyDay) stopSpeaking();
  }, [storyDay]);

  // spoken alerts, in the chosen language, each line once
  // the answer about the phone is spoken by the Afford Check, after she asks
  const linesFor = useCallback((v: SimView, l: Lang) => voiceLinesFor(v, l).filter((x) => x.event !== "autopay_check_result" || !askedPurchase(v)), []);
  const lines = view && voiceOn ? linesFor(view, lang) : [];
  const linesKey = lines.map((l) => `${lang}:${l.key}`).join("|");
  useEffect(() => {
    if (!linesKey) return;
    const english = new Map(linesFor(view!, "en").map((l) => [l.key, l.text]));
    for (const l of linesFor(view!, lang)) {
      const k = `${scenarioKey}:${lang}:${l.key}`;
      if (spoken.current.has(k)) continue;
      spoken.current.add(k);
      prefetch(l.text, lang);
      speak(l.text, lang, english.get(l.key) ?? l.text);
    }
  }, [linesKey, view, lang, scenarioKey, replay, linesFor]);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => console.warn("[sw]", err));
    }
  }, []);

  const sd = view?.mode === "on" ? view.safedebit : undefined;
  const offers: { offer: Offer; waiting: boolean }[] = (sd?.waitingFor.length
    ? sd.waitingFor.map((offer) => ({ offer, waiting: true }))
    : (sd?.offersToday ?? []).map((offer) => ({ offer, waiting: false }))
  ).filter((o) => o.offer.key !== purchase?.key);
  const decide = async (offer: Offer, value: "accept" | "decline") => {
    if (scenarioKey) await recordDecision(scenarioKey, offer.date, offer.key, value);
  };
  // spending heads-up: "Got it" only hides the card on this phone; nothing is sent to the engine.
  // It comes back if the demo is replayed from before the alert.
  const pace = sd?.paceAlert;
  const paceKey = pace ? `${scenarioKey}:${pace.date}` : null;
  if (paceSeen && view && paceSeen !== paceKey && (!paceSeen.startsWith(`${scenarioKey}:`) || view.simDate < paceSeen.slice(-10))) setPaceSeen(null);
  const go = (t: Tab) => {
    setFocusHistory(null);
    setTab(t);
    window.scrollTo({ top: 0 });
  };
  const name = view?.persona.name ?? "";
  const live = status === "live";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-page">
      <Toast toast={toast} onDismiss={() => setToast(null)} />

      {/* Navy header */}
      <header className="pt-safe sticky top-0 z-40 bg-navy px-4 pb-3 text-white">
        <div className="flex items-center justify-between">
          <button onClick={() => go("settings")} className="flex items-center gap-2.5 text-left" aria-label="Open settings">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-sky text-base font-bold">{name ? name[0] : ""}</span>
            <span className="leading-tight">
              <span className="block text-[11px] text-white/70">Hello</span>
              <span className="block text-base font-semibold">{name || <span className="skeleton inline-block h-4 w-20 opacity-30" />}</span>
            </span>
          </button>
          <div className="flex items-center gap-2 text-[11px] font-semibold">
            {view && <span className={`rounded-full px-2.5 py-1 ${view.mode === "on" ? "bg-ok text-white" : "bg-white/15"}`}>SafeDebit {view.mode === "on" ? "ON" : "OFF"}</span>}
            <span className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-1">
              <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-ok" : "bg-warn"}`} />
              {live ? "Live" : "…"}
            </span>
          </div>
        </div>
        {view && (
          <p className="mt-2.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs text-white/85">
            Simulated date <b className="text-white">{shortDate(view.simDate)} {view.simDate.slice(0, 4)}</b>
            {sd?.waitingFor.length ? <span className="ml-2 rounded bg-warn px-1.5 py-0.5 font-bold text-navy">Waiting for you</span> : null}
          </p>
        )}
      </header>

      <main key={tab} className="animate-fade flex-1 px-4 pb-28 pt-4">
        {tab === "home" && <HomeTab view={view} lang={lang} purchase={purchase} onAfford={() => openAfford()} offers={offers} onDecide={decide} go={go} onAsk={() => { setFocusAsk((n) => n + 1); go("safedebit"); }} voiceOn={voiceOn} pace={pace && paceSeen !== paceKey ? pace : undefined} onPaceSeen={() => setPaceSeen(paceKey)} onShowSpending={(from) => { go("history"); setFocusHistory({ filter: "Debits", from }); }} onPay={() => openFlow(null)} act={act} />}
        {tab === "safedebit" && <SafeDebitTab view={view} lang={lang} voiceOn={voiceOn} focusAsk={focusAsk} act={act} onIntent={openFlow} />}
        {tab === "history" && <HistoryTab view={view} focus={focusHistory} act={act} />}
        {tab === "settings" && <SettingsTab view={view} lang={lang} scenarioKey={scenarioKey} voiceOn={voiceOn} showToast={showToast} />}
        <p className="pt-6 text-center text-[11px] text-muted">Prototype for Paytm Build for India</p>
      </main>

      {flow && view && <PayFlow key={flow.n} view={view} lang={lang} voiceOn={voiceOn} intent={flow.intent} ai={flow.ai} onAfford={(intent, text, ai) => openAfford({ intent, text, ai })} onClose={() => setFlow(null)} act={act} />}
      {afford && view && afford.date === view.simDate && (
        <Afford key={afford.n} view={view} lang={lang} voiceOn={voiceOn} offer={toAsk} first={afford.q} scenarioKey={scenarioKey} onDecide={decide} onIntent={openFlow} onClose={() => setAfford(null)} />
      )}

      <SpeakingChip />

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[480px] border-t border-slate-100 bg-white/95 backdrop-blur">
        <ul className="grid grid-cols-4 pt-1.5">
          {TABS.map((t) => (
            <li key={t.id}>
              <button onClick={() => go(t.id)} className={`flex w-full flex-col items-center gap-0.5 py-1 text-[11px] ${tab === t.id ? "font-bold text-sky" : "text-muted"}`} aria-current={tab === t.id ? "page" : undefined}>
                <Icon name={t.icon} className="h-6 w-6" />
                {t.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
