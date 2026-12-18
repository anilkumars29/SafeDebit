"use client";

import { useMemo } from "react";
import { parseScenarioRef, simulate, type Mode } from "@/lib/sim";
import { useDecisions } from "@/lib/supabase/sim";
import type { SimState } from "@/lib/supabase/types";

/**
 * The one place phone and panel turn shared state into a world view:
 * sim_state (scenario, date, SafeDebit on/off, decision mode) + sim_decisions.
 */
export function useWorld(state: SimState | null) {
  const ref = state ? parseScenarioRef(state.scenario_id) : null;
  const scenarioKey = ref ? `${ref.id}@${ref.demoMonth}` : null;
  const decisions = useDecisions(scenarioKey);
  const mode: Mode = state?.safedebit_on === false ? "off" : "on";
  // Before phase3.sql is run there is no decision_mode column: auto-accept so nothing waits on a missing table.
  const decisionMode = state?.decision_mode ?? "auto";

  const view = useMemo(
    () => (state && scenarioKey ? simulate(scenarioKey, state.sim_date, mode, { decisions, decisionMode }) : null),
    [state, scenarioKey, mode, decisions, decisionMode],
  );
  return { ref, scenarioKey, mode, decisionMode, decisions, view, phase3Ready: state?.decision_mode !== undefined };
}
