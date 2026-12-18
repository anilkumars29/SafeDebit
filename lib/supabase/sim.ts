"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "./client";
import type { ConnectionStatus, SimEvent, SimState } from "./types";

const STATE_ID = 1;

/**
 * Live view of the shared simulation: the sim_state row plus a stream of new
 * sim_events. Both the phone and the panel use this hook.
 */
export function useSimulation(onEvent?: (e: SimEvent) => void) {
  const [state, setState] = useState<SimState | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>(
    isSupabaseConfigured ? "connecting" : "unconfigured",
  );
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;

    const load = async () => {
      const { data, error } = await sb.from("sim_state").select("*").eq("id", STATE_ID).maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("[sim] load failed", error);
        setStatus("error");
      } else if (data) {
        setState(data as SimState);
      }
    };

    const channel = sb
      .channel("sim")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sim_state", filter: `id=eq.${STATE_ID}` },
        (msg) => {
          if (msg.new && "id" in msg.new) setState(msg.new as SimState);
        },
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sim_events" }, (msg) => {
        onEventRef.current?.(msg.new as SimEvent);
      })
      .subscribe((s) => {
        if (cancelled) return;
        if (s === "SUBSCRIBED") {
          setStatus("live");
          load(); // re-sync after (re)connect so we never miss a change
        } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
          setStatus("error");
        } else if (s === "CLOSED") {
          setStatus("connecting");
        }
      });

    // iOS suspends sockets in the background; re-sync when the app comes back.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(channel);
    };
  }, []);

  return { state, status };
}

export async function setSimDate(date: string) {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("sim_state").update({ sim_date: date }).eq("id", STATE_ID);
  if (error) throw error;
}

export async function setScenario(scenarioRef: string, date: string) {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("sim_state").update({ scenario_id: scenarioRef, sim_date: date }).eq("id", STATE_ID);
  if (error) throw error;
}

export async function emitEvent(type: string, payload: Record<string, unknown> = {}) {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("sim_events").insert({ type, payload });
  if (error) throw error;
}

export async function fetchRecentEvents(limit = 20): Promise<SimEvent[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from("sim_events")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SimEvent[];
}

/** "2026-12-19" -> "Sat, 19 Dec 2026" (no timezone drift) */
export function formatSimDate(iso: string | undefined | null) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
