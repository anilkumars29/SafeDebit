// Server-side: load the shared demo state from Supabase and compute the same
// SimView the phone shows (pure function, same inputs => same world).
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { parseScenarioRef, simulate, type SimView } from "../sim";
import { toActions } from "../actions/types";
import type { SimState } from "../supabase/types";

export function serverSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function loadWorld(): Promise<{ state: SimState; scenarioKey: string; view: SimView }> {
  const sb = serverSupabase();
  const { data: state, error } = await sb.from("sim_state").select("*").eq("id", 1).single();
  if (error || !state) throw new Error(`could not load sim_state: ${error?.message}`);
  const s = state as SimState;
  const { id, demoMonth } = parseScenarioRef(s.scenario_id);
  const scenarioKey = `${id}@${demoMonth}`;
  const { data: rows } = await sb.from("sim_decisions").select("*").eq("scenario_key", scenarioKey).order("created_at", { ascending: true });
  const decisions: Record<string, "accept" | "decline"> = {};
  for (const r of rows ?? []) decisions[r.decision_type] = r.value;
  // no table yet (phase7.sql not run) means no actions
  const { data: acts } = await sb.from("user_actions").select("id,action_key,sim_date,kind,payload").eq("scenario_key", scenarioKey);
  const view = simulate(scenarioKey, s.sim_date, s.safedebit_on === false ? "off" : "on", {
    decisions,
    actions: toActions(acts ?? []),
    decisionMode: s.decision_mode ?? "auto",
    forecaster: s.forecaster ?? "ai",
  });
  return { state: s, scenarioKey, view };
}
