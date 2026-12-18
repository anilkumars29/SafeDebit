"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatSimDate, recordDecision, useSimulation } from "@/lib/supabase/sim";
import type { PingPayload, SimEvent } from "@/lib/supabase/types";
import { useWorld } from "@/lib/useWorld";
import { playChime } from "@/lib/audio";
import type { Offer } from "@/lib/sim";
import HomeScreen from "./HomeScreen";
import Toast, { type ToastData } from "./Toast";

/**
 * Phone container: owns realtime, the simulated view, toasts and service-worker
 * registration. Screens get data via props so the Stitch designs can replace
 * them later without touching this wiring.
 */
export default function PhoneApp() {
  const [toast, setToast] = useState<ToastData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((t: ToastData) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const onEvent = useCallback(
    (e: SimEvent) => {
      if (e.type === "ping") {
        const p = e.payload as Partial<PingPayload>;
        const latency = p.sent_at ? Date.now() - p.sent_at : null;
        showToast({
          id: e.id,
          title: "Ping from control panel",
          body: p.message ?? "Hello from the panel",
          meta: latency !== null && latency >= 0 && latency < 60_000 ? `arrived in ${latency} ms` : undefined,
        });
        playChime();
      }
    },
    [showToast],
  );

  const { state, status } = useSimulation(onEvent);
  const { view, scenarioKey } = useWorld(state);

  // Chime once when a new failure appears on the current sim date.
  const failureKey = view?.failuresToday.map((f) => f.id).join(",") ?? "";
  const lastFailure = useRef("");
  useEffect(() => {
    if (failureKey && failureKey !== lastFailure.current) playChime();
    lastFailure.current = failureKey;
  }, [failureKey]);

  // Green toast when a mandate is paid from the reserve on the current sim date.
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
    playChime();
  }, [paidKey, paidMsg, showToast]);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => console.warn("[sw]", err));
    }
  }, []);

  const sd = view?.mode === "on" ? view.safedebit : undefined;
  const waiting = sd?.waitingFor.length ? sd.waitingFor : [];
  const offers: { offer: Offer; waiting: boolean }[] = waiting.length
    ? waiting.map((offer) => ({ offer, waiting: true }))
    : (sd?.offersToday ?? []).map((offer) => ({ offer, waiting: false }));

  const decide = async (offer: Offer, value: "accept" | "decline") => {
    if (!scenarioKey) return;
    await recordDecision(scenarioKey, offer.date, offer.key, value);
  };

  return (
    <>
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <HomeScreen view={view} simDateLabel={formatSimDate(view?.simDate ?? state?.sim_date)} status={status} offers={offers} onDecide={decide} />
    </>
  );
}
