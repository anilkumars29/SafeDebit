// Scenario engine public API.
//
// simulate(scenarioRef, simDate) is a pure function: the phone and the panel
// both call it with the sim_state they receive from Supabase, so they always
// show the same world. Only `scenario_id` and `sim_date` are stored.
//
// A scenario ref is "<scenarioId>@<YYYY-MM>", pinning the demo month so the
// world doesn't shift when the real calendar month changes mid-demo.

import { addDays, currentMonthIST, dateIn, firstDay, type ISODate, type YearMonth } from "./dates";
import { runWorld } from "./engine";
import { isScenarioId, SCENARIO_BY_ID, type ScenarioDef, type ScenarioId } from "./scenarios";
import { MANDATE_PRIORITY, type Mandate, type MandateExecution, type PendingRefund, type Persona, type SimEventRecord, type Transaction, type WorldRun } from "./types";
import { RuleForecaster, type Forecaster } from "../engine/forecast";
import { AIForecaster } from "../ai/AIForecaster";
import { runOn, type DecisionMode, type DecisionValue, type DueStatus, type KeptCommitment, type OnRun as EngineOnRun, type Offer } from "../engine/simulateOn";
import type { DetectedCommitment } from "../ai/detectCommitments";
import type { SdEvent } from "../engine/risk";
import type { Bridge } from "../engine/bridge";
import { safeNow } from "../engine/safe";
import { goalsAt, incomeCycle, savingsCards, type Goal, type SavingsCard } from "../goals/plan";
import type { ActionResult, UserAction } from "../actions/types";
import { detectPace, paceFacts } from "../ai/spendingPace";
import { paceText } from "../voice/templates";

/** The engine's run plus the read-only spending heads-ups added after it finished. */
export type OnRun = EngineOnRun & { paceEvents?: SdEvent[] };

export type { DecisionMode, DecisionValue, DueStatus, Offer, SdEvent, Bridge, KeptCommitment, DetectedCommitment };

export type { ActionResult, UserAction } from "../actions/types";
export * from "./types";
export { SCENARIOS, SCENARIO_IDS, SCENARIO_BY_ID, type ScenarioDef, type ScenarioId } from "./scenarios";
export { BOUNCE_CHARGE, runWorld } from "./engine";
export { currentMonthIST, addDays, dateIn, ordinal, type ISODate, type YearMonth } from "./dates";

export const DEFAULT_SCENARIO: ScenarioId = "hero_demo";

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

/** Only actions the simulator replays; category corrections change labels, not money. */
const moneyActions = (actions?: UserAction[]) => (actions ?? []).filter((a) => a.kind !== "category_fix");
const actionsKey = (actions: UserAction[]) => (actions.length ? `|${JSON.stringify(actions)}` : "");

/** The world without SafeDebit. `actions` = what the user did on the phone. */
export function runScenario(id: ScenarioId, demoMonth: YearMonth, actions?: UserAction[]): ScenarioRun {
  const acts = moneyActions(actions);
  const key = `${id}@${demoMonth}${actionsKey(acts)}`;
  let hit = cache.get(key);
  if (!hit) {
    const scenario = SCENARIO_BY_ID[id];
    const run = runWorld(scenario.build(demoMonth), acts);
    hit = { scenario, demoMonth, run, horizon: { start: firstDay(demoMonth), end: run.spec.end } };
    if (cache.size > 300) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

// ---------------------------------------------------------------------------
// SafeDebit ON
// ---------------------------------------------------------------------------

export type Mode = "off" | "on";
export type SimOptions = {
  decisions?: Record<string, DecisionValue>;
  decisionMode?: DecisionMode;
  /** "ai" (default) or "rules", or any Forecaster instance */
  forecaster?: Forecaster | ForecasterName;
  /** payments, splits, goals and category corrections made on the phone, in replay order */
  actions?: UserAction[];
};

const onCache = new Map<string, OnRun>();
export type ForecasterName = "rules" | "ai";
const FORECASTERS: Record<ForecasterName, Forecaster> = { rules: new RuleForecaster(), ai: new AIForecaster() };
export const DEFAULT_FORECASTER: ForecasterName = "ai";

export function optInDate(id: ScenarioId, demoMonth: YearMonth) {
  return dateIn(demoMonth, SCENARIO_BY_ID[id].optInDay ?? 1);
}

export function runScenarioOn(id: ScenarioId, demoMonth: YearMonth, opts: SimOptions = {}): OnRun {
  const f = opts.forecaster ?? DEFAULT_FORECASTER;
  const forecaster = typeof f === "string" ? FORECASTERS[f] : f;
  const decisions = opts.decisions ?? {};
  const acts = moneyActions(opts.actions);
  const key = `${id}@${demoMonth}|${forecaster.name}|${opts.decisionMode ?? "auto"}|${JSON.stringify(Object.entries(decisions).sort())}${actionsKey(acts)}`;
  let hit = onCache.get(key);
  if (!hit) {
    const optIn = optInDate(id, demoMonth);
    const { run, horizon } = runScenario(id, demoMonth, acts.filter((a) => a.date < optIn));
    hit = runOn(run.spec, run, { actions: acts, optInDate: optIn, forecaster, decisions, decisionMode: opts.decisionMode ?? "auto" });
    // AI only, and only after the engine has finished: a separate list that the engine never sees
    if (forecaster.name === FORECASTERS.ai.name) hit = { ...hit, paceEvents: spendingPaceEvents(hit, horizon.end) };
    if (onCache.size > 200) onCache.clear();
    onCache.set(key, hit);
  }
  return hit;
}

/** Spending heads-ups for a finished ON run. Reads the run, changes nothing. */
export function spendingPaceEvents(run: OnRun, horizonEnd: ISODate): SdEvent[] {
  const last = run.days[run.days.length - 1].date;
  return detectPace(run.transactions, run.optInDate, last).flatMap((r) => {
    const day = run.days.find((x) => x.date === r.date)!;
    const snap = run.daily[r.date];
    if (!snap) return [];
    const ahead = snap.statuses.filter((s) => s.date > r.date && s.status !== "paused");
    // same rule as Ask SafeDebit's safeToSpend (a test keeps the two equal)
    const available = safeNow({ bank: day.close, earmarked: snap.earmarked, statuses: snap.statuses, date: r.date, end: horizonEnd });
    const pace = paceFacts(r, run.transactions, available, (nextIncome) => {
      const due = ahead.filter((s) => s.date < nextIncome);
      const kept = due.reduce((sum, s) => sum + s.amount, 0) <= (day.reserve ?? 0);
      return kept ? [...new Set(due.map((s) => s.type))] : [];
    });
    return pace ? [{ date: r.date, type: "spending_pace" as const, message: paceText(pace, "en", false).text, payload: { pace } }] : [];
  });
}

export type UpcomingDue = {
  mandate: Mandate;
  date: ISODate;
  /** what the user would expect: fixed amount, or the typical amount for variable bills */
  amount: number;
  estimated: boolean;
  retry: boolean;
  /** SafeDebit ON only */
  status?: DueStatus["status"];
  shortfall?: number;
  needsApproval?: boolean;
  /** AI forecaster: probability it fails if nothing is done */
  risk?: number;
  riskLevel?: "low" | "medium" | "high";
};

export type SafeDebitView = {
  optInDate: ISODate;
  active: boolean;
  reserve: number;
  spendable: number;
  target: number;
  promisedThisMonth: number;
  events: SdEvent[]; // up to and including simDate
  /** AI: a spending heads-up raised today or in the last 2 days */
  paceAlert?: SdEvent;
  eventsToday: SdEvent[];
  offersToday: Offer[];
  /** offers the phone must answer (ask mode); the simulation waits on these */
  waitingFor: Offer[];
  haltedAt?: ISODate;
  bridges: Bridge[];
  spendHeldBack: number; // up to simDate
  forecaster: string;
  /** AI: money kept in the bank for detected rent / help before the next income */
  earmarked: number;
  commitments: KeptCommitment[];
  /** AI: every hand-paid pattern found, incl. ones awaiting confirmation */
  detected: DetectedCommitment[];
  goals: Goal[];
  /** AI-free "safe to save" suggestions waiting for Approve or Skip */
  savings: SavingsCard[];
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
  mode: Mode;
  run: WorldRun | OnRun;
  /** what the user did on the phone, up to and including simDate */
  actions: ActionResult[];
  actionsToday: ActionResult[];
  /** counterparty -> category, as corrected by the user */
  categoryFixes: Record<string, string>;
  safedebit?: SafeDebitView;
};

/**
 * Full state for one user on one date, in the world without (off) or with (on) SafeDebit.
 * `scenario` may be an id or an "id@YYYY-MM" ref.
 */
export function simulate(scenario: string, simDate: ISODate, mode: Mode = "off", opts: SimOptions = {}): SimView {
  const { id, demoMonth } = parseScenarioRef(scenario);
  const sr = runScenario(id, demoMonth, mode === "off" ? opts.actions : undefined);
  const { horizon } = sr;
  const onRun: OnRun | null = mode === "on" ? runScenarioOn(id, demoMonth, opts) : null;
  const run: WorldRun | OnRun = onRun ?? sr.run;
  const lastSimulated = run.days[run.days.length - 1].date;
  const date = simDate < run.spec.start ? run.spec.start : simDate > lastSimulated ? lastSimulated : simDate;

  const day = run.days.find((d) => d.date === date)!;
  const transactions = run.transactions.filter((t) => t.date <= date);
  const executions = run.executions.filter((e) => e.date <= date);

  const until = addDays(date, 30);
  const mandates = new Map(run.spec.mandates.map((m) => [m.id, m]));
  // an AutoPay approved during the run is not in the spec: rebuild it from its request so its dues can be listed
  for (const o of onRun?.offers ?? []) {
    if (o.kind !== "autopay" || o.decision !== "accept" || !o.request) continue;
    const { payee, amount, dueDay } = o.request;
    const mid = `${run.spec.persona.id}-new-${dueDay}`;
    mandates.set(mid, { id: mid, type: "EMI", payee, amount: { kind: "fixed", value: amount }, frequency: "monthly", dueDay, priority: MANDATE_PRIORITY.EMI, method: "upi_autopay" });
  }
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

  let safedebit: SafeDebitView | undefined;
  if (onRun) {
    const run = onRun;
    const snap = run.daily[date];
    const active = date >= run.optInDate;
    if (active && snap) {
      // statuses from the engine's own projection for this day
      upcoming.length = 0;
      for (const s of snap.statuses) {
        if (s.date <= date || s.date > until) continue;
        const m = mandates.get(s.mandateId);
        if (!m) continue;
        upcoming.push({ mandate: m, date: s.date, amount: s.amount, estimated: m.amount.kind === "variable", retry: s.retry, status: s.status, shortfall: s.shortfall, needsApproval: s.needsApproval, risk: s.risk, riskLevel: s.riskLevel });
      }
    }
    const pace = (run.paceEvents ?? []).filter((e) => e.date <= date);
    const goals = goalsAt(run.actions ?? [], date, { paceOn: pace.at(-1)?.date, bridgeOn: run.bridges.filter((b) => b.usedOn && b.usedOn <= date).at(-1)?.usedOn });
    const safe = snap ? safeNow({ bank: day.close, earmarked: snap.earmarked, statuses: snap.statuses, date, end: horizon.end }) : 0;
    const sdEvents = [...run.sdEvents, ...pace].sort((a, b) => a.date.localeCompare(b.date));
    safedebit = {
      optInDate: run.optInDate,
      active,
      reserve: day.reserve ?? 0,
      spendable: day.spendable ?? 0,
      target: snap?.target ?? 0,
      promisedThisMonth: snap?.promisedThisMonth ?? 0,
      events: sdEvents.filter((e) => e.date <= date),
      eventsToday: sdEvents.filter((e) => e.date === date),
      paceAlert: pace.filter((e) => e.date > addDays(date, -3)).at(-1),
      offersToday: run.offers.filter((o) => o.date === date),
      // the run stops on the day of an unanswered offer, which may be days ahead: show it only once that day comes
      waitingFor: run.waitingFor.filter((o) => o.date <= date),
      haltedAt: run.haltedAt,
      bridges: run.bridges.filter((b) => (b.usedOn ?? b.offeredOn) <= date),
      spendHeldBack: Object.entries(run.spendHeldBack).filter(([d]) => d <= date).reduce((s, [, v]) => s + v, 0),
      forecaster: run.forecaster,
      earmarked: snap?.earmarked ?? 0,
      commitments: snap?.commitments ?? [],
      detected: run.detectedCommitments,
      goals,
      savings: goals.length ? savingsCards(goals, run.actions ?? [], { date, safe, reserve: day.reserve ?? 0, target: snap?.target ?? 0, cycle: incomeCycle(transactions, date) }) : [],
    };
  }

  return {
    mode,
    run,
    actions: (run.actions ?? []).filter((a) => a.action.date <= date),
    actionsToday: (run.actions ?? []).filter((a) => a.action.date === date),
    categoryFixes: Object.fromEntries((opts.actions ?? []).flatMap((a) => (a.kind === "category_fix" ? [[a.payload.counterparty, a.payload.category]] : []))),
    safedebit,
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
