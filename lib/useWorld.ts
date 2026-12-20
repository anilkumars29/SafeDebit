"use client";

import { useCallback, useMemo } from "react";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import { parseScenarioRef, simulate, type Mode } from "@/lib/sim";
import { useActions, useDecisions } from "@/lib/supabase/sim";
import type { SimState } from "@/lib/supabase/types";

/**
 * The one place phone and panel turn shared state into a world view:
 * sim_state (scenario, date, SafeDebit on/off, decision mode) + sim_decisions.
 */
export function useWorld(state: SimState | null) {
  const ref = state ? parseScenarioRef(state.scenario_id) : null;
  const scenarioKey = ref ? `${ref.id}@${ref.demoMonth}` : null;
  const decisions = useDecisions(scenarioKey);
  const actions = useActions(scenarioKey);
  const mode: Mode = state?.safedebit_on === false ? "off" : "on";
  // Before phase3.sql is run there is no decision_mode column: auto-accept so nothing waits on a missing table.
  const decisionMode = state?.decision_mode ?? "auto";
  // Phase 4: AI is the default forecaster (also before phase4.sql has been run)
  const forecaster = state?.forecaster ?? "ai";

  const opts = useMemo(() => ({ decisions, decisionMode, forecaster, actions }), [decisions, decisionMode, forecaster, actions]);
  const view = useMemo(() => (state && scenarioKey ? simulate(scenarioKey, state.sim_date, mode, opts) : null), [state, scenarioKey, mode, opts]);
  /** What the simulator would do with an action, before it is saved. Undefined: the day is waiting for an answer. */
  const preview = useCallback(
    (a: UserAction): ActionResult | undefined => (state && scenarioKey ? simulate(scenarioKey, state.sim_date, mode, { ...opts, actions: [...opts.actions, a] }).actions.find((r) => r.action.key === a.key) : undefined),
    [state, scenarioKey, mode, opts],
  );
  return { ref, scenarioKey, mode, decisionMode, forecaster, decisions, actions, view, preview, phase3Ready: state?.decision_mode !== undefined, phase4Ready: state?.forecaster !== undefined };
}
