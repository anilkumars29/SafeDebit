"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatSimDate, useSimulation } from "@/lib/supabase/sim";
import type { PingPayload, SimEvent } from "@/lib/supabase/types";
import { playChime } from "@/lib/audio";
import HomeScreen from "./HomeScreen";
import Toast, { type ToastData } from "./Toast";

/**
 * Phone container: owns realtime, toasts and service-worker registration.
 * Screens (HomeScreen for now) are dumb and get data via props, so the
 * Stitch designs can replace them later without touching this wiring.
 */
export default function PhoneApp() {
  const [toast, setToast] = useState<ToastData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((t: ToastData) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3500);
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

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => console.warn("[sw]", err));
    }
  }, []);

  return (
    <>
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <HomeScreen simDateLabel={formatSimDate(state?.sim_date)} status={status} />
    </>
  );
}
