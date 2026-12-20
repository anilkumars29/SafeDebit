"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "./client";
import { toActions, type UserAction } from "../actions/types";
import type { ConnectionStatus, SimDecision, SimEvent, SimState } from "./types";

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

    load(); // don't depend on the socket: show state even if Realtime is slow or blocked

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

export async function setSimFlags(flags: { safedebit_on?: boolean; decision_mode?: "ask" | "auto"; forecaster?: "rules" | "ai"; real_alerts?: boolean }) {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("sim_state").update(flags).eq("id", STATE_ID);
  if (error) throw new Error(/column/i.test(error.message) ? `Run supabase/${flags.real_alerts !== undefined ? "phase5" : flags.forecaster ? "phase4" : "phase3"}.sql in the Supabase SQL editor first.` : error.message);
}

export async function recordDecision(scenarioKey: string, simDate: string, decisionType: string, value: "accept" | "decline") {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("sim_decisions").insert({ scenario_key: scenarioKey, sim_date: simDate, decision_type: decisionType, value });
  if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Run supabase/phase3.sql in the Supabase SQL editor first." : error.message);
}

export async function clearDecisions(scenarioKey: string) {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from("sim_decisions").delete().eq("scenario_key", scenarioKey); // best effort (table may not exist yet)
}

/** Forget which real alerts were sent for a scenario, so a replay can send them again. */
export async function clearAlertLog(scenarioKey: string) {
  const sb = getSupabase();
  if (!sb) return;
  const { error } = await sb.from("alert_log").delete().like("alert_key", `${scenarioKey}|%`);
  if (error && !/relation|does not exist|schema cache/i.test(error.message)) throw error;
}

/** Latest decision per offer key for a scenario, kept live via Realtime. */
export function useDecisions(scenarioKey: string | null) {
  const [rows, setRows] = useState<SimDecision[]>([]);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !scenarioKey) return;
    let cancelled = false;
    const load = async () => {
      const { data } = await sb.from("sim_decisions").select("*").eq("scenario_key", scenarioKey).order("created_at", { ascending: true });
      if (!cancelled) setRows((data ?? []) as SimDecision[]);
    };
    load();
    const channel = sb
      .channel(`decisions:${scenarioKey}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sim_decisions" }, () => load())
      .subscribe();
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(channel);
    };
  }, [scenarioKey]);

  return useMemo(() => {
    const out: Record<string, "accept" | "decline"> = {};
    for (const r of rows) if (r.scenario_key === scenarioKey) out[r.decision_type] = r.value;
    return out;
  }, [rows, scenarioKey]);
}

type ActionRow = Parameters<typeof toActions>[0][number] & { scenario_key: string };
const ACTIONS_CHANGED = "sd-actions";

/** Save something the user did. The key is made once per confirmation, so a double tap saves it once. */
export async function recordAction(scenarioKey: string, a: UserAction) {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase is not configured");
  const { error } = await sb.from("user_actions").insert({ action_key: a.key, scenario_key: scenarioKey, sim_date: a.date, kind: a.kind, payload: a.payload });
  if (error && error.code !== "23505") throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Run supabase/phase7.sql in the Supabase SQL editor first." : error.message);
  window.dispatchEvent(new Event(ACTIONS_CHANGED)); // don't wait for Realtime on this device
}

/** Forget payments, splits and goals for a replay. Category corrections stay: they are the user's own preferences. */
export async function clearActions(scenarioKey: string) {
  const sb = getSupabase();
  if (!sb) return;
  const { error } = await sb.from("user_actions").delete().eq("scenario_key", scenarioKey).neq("kind", "category_fix");
  if (error && !/relation|does not exist|schema cache/i.test(error.message)) throw error;
}

/** Everything the user did in a scenario, in replay order, kept live via Realtime. */
export function useActions(scenarioKey: string | null): UserAction[] {
  const [rows, setRows] = useState<ActionRow[]>([]);
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !scenarioKey) return;
    let cancelled = false;
    const load = async () => {
      const { data } = await sb.from("user_actions").select("*").eq("scenario_key", scenarioKey);
      if (!cancelled && data) setRows(data as ActionRow[]);
    };
    load();
    const channel = sb
      .channel(`actions:${scenarioKey}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "user_actions" }, () => load())
      .subscribe();
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ACTIONS_CHANGED, load);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ACTIONS_CHANGED, load);
      sb.removeChannel(channel);
    };
  }, [scenarioKey]);
  return useMemo(() => toActions(rows.filter((r) => r.scenario_key === scenarioKey)), [rows, scenarioKey]);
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
