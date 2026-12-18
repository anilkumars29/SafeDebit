// Scenario engine public API.
//
// simulate(scenarioRef, simDate) is a pure function: the phone and the panel
// both call it with the sim_state they receive from Supabase, so they always
// show the same world. Only `scenario_id` and `sim_date` are stored.
//
// A scenario ref is "<scenarioId>@<YYYY-MM>", pinning the demo month so the
// world doesn't shift when the real calendar month changes mid-demo.

import { addDays, currentMonthIST, firstDay, type ISODate, type YearMonth } from "./dates";
import { runWorld } from "./engine";
import { isScenarioId, SCENARIO_BY_ID, type ScenarioDef, type ScenarioId } from "./scenarios";
import type { Mandate, MandateExecution, PendingRefund, Persona, SimEventRecord, Transaction, WorldRun } from "./types";

export * from "./types";
export { SCENARIOS, SCENARIO_IDS, SCENARIO_BY_ID, type ScenarioDef, type ScenarioId } from "./scenarios";
export { BOUNCE_CHARGE, runWorld } from "./engine";
export { currentMonthIST, addDays, dateIn, ordinal, type ISODate, type YearMonth } from "./dates";

export const DEFAULT_SCENARIO: ScenarioId = "normal_month";

export function scenarioRef(id: ScenarioId, demoMonth: YearMonth = currentMonthIST()) {
  return `${id}@${demoMonth}`;
}

export function parseScenarioRef(ref: string | null | undefined): { id: ScenarioId; demoMonth: YearMonth } {
  const [rawId, rawMonth] = (ref ?? "").split("@");
  const id = isScenarioId(rawId) ? rawId : DEFAULT_SCENARIO;
  const demoMonth = /^\d{4}-\d{2}$/.test(rawMonth ?? "") ? rawMonth : currentMonthIST();
  return { id, demoMonth };
}

export type ScenarioRun = {
  scenario: ScenarioDef;
  demoMonth: YearMonth;
  run: WorldRun;
  /** the playable window: 1st of the demo month to the end of the run */
  horizon: { start: ISODate; end: ISODate };
};

const cache = new Map<string, ScenarioRun>();

export function runScenario(id: ScenarioId, demoMonth: YearMonth): ScenarioRun {
  const key = `${id}@${demoMonth}`;
  let hit = cache.get(key);
  if (!hit) {
    const scenario = SCENARIO_BY_ID[id];
    const run = runWorld(scenario.build(demoMonth));
    hit = { scenario, demoMonth, run, horizon: { start: firstDay(demoMonth), end: run.spec.end } };
    cache.set(key, hit);
  }
  return hit;
}

export type UpcomingDue = {
  mandate: Mandate;
  date: ISODate;
  /** what the user would expect: fixed amount, or the typical amount for variable bills */
  amount: number;
  estimated: boolean;
  retry: boolean;
};

export type RefundStatus = PendingRefund & { status: "not_started" | "pending" | "landed" };

export type SimView = {
  scenario: ScenarioDef;
  persona: Persona;
  demoMonth: YearMonth;
  simDate: ISODate;
  /** bank balance at the end of simDate */
  balance: number;
  transactions: Transaction[]; // everything up to and including simDate, oldest first
  recent: Transaction[]; // last 10, newest first
  executions: MandateExecution[]; // up to and including simDate
  failuresToday: MandateExecution[];
  upcoming: UpcomingDue[]; // mandates due in the next 30 days
  refunds: RefundStatus[];
  events: SimEventRecord[]; // up to and including simDate
  eventsToday: SimEventRecord[];
  horizon: { start: ISODate; end: ISODate };
};

/** Full state for one user on one date. `scenario` may be an id or an "id@YYYY-MM" ref. */
export function simulate(scenario: string, simDate: ISODate): SimView {
  const { id, demoMonth } = parseScenarioRef(scenario);
  const sr = runScenario(id, demoMonth);
  const { run, horizon } = sr;
  const date = simDate < run.spec.start ? run.spec.start : simDate > run.spec.end ? run.spec.end : simDate;

  const day = run.days.find((d) => d.date === date)!;
  const transactions = run.transactions.filter((t) => t.date <= date);
  const executions = run.executions.filter((e) => e.date <= date);

  const until = addDays(date, 30);
  const mandates = new Map(run.spec.mandates.map((m) => [m.id, m]));
  const upcoming: UpcomingDue[] = [];
  for (const due of run.dues) {
    if (due.date <= date || due.date > until) continue;
    const m = mandates.get(due.mandateId)!;
    const estimated = m.amount.kind === "variable";
    upcoming.push({ mandate: m, date: due.date, amount: estimated ? (m.amount as { typical: number }).typical : due.amount, estimated, retry: false });
  }
  // failed initial attempts whose retry is still ahead
  for (const e of executions) {
    if (e.status !== "failed" || e.attempt !== 1) continue;
    const retryDate = addDays(e.date, 3);
    if (retryDate > date && retryDate <= until) {
      upcoming.push({ mandate: mandates.get(e.mandateId)!, date: retryDate, amount: e.amount, estimated: false, retry: true });
    }
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.mandate.priority - b.mandate.priority);

  return {
    scenario: sr.scenario,
    persona: run.spec.persona,
    demoMonth,
    simDate: date,
    balance: day.close,
    transactions,
    recent: transactions.slice(-10).reverse(),
    executions,
    failuresToday: executions.filter((e) => e.date === date && e.status === "failed"),
    upcoming,
    refunds: run.spec.refunds.map((r) => ({
      ...r,
      status: date < r.initiatedDate ? "not_started" : date < r.actualDate ? "pending" : "landed",
    })),
    events: run.events.filter((e) => e.date <= date),
    eventsToday: run.events.filter((e) => e.date === date),
    horizon,
  };
}
