// The world WITH SafeDebit ("ON").
//
// Same person, same inputs as the OFF world: up to the opt-in date the ON run is
// an exact copy of OFF. From opt-in, the same income lands and the user attempts
// the same hand-paid transfers and spends, but:
//   - AutoPays execute from the wallet reserve, which is topped up from the bank
//     whenever income lands (never below the living floor)
//   - money in the reserve cannot be spent; spends that no longer fit in the
//     bank are held back (tracked, not recorded as transactions)
//   - each day the engine projects reserve + expected income against upcoming
//     dues, raises alerts, proposes a least-damage plan and, if needed, a bridge
//
// Each day: credits (+bridge repayment, reserve top-up) -> hand-paid -> spends
//           -> review (forecast, alerts, plan, offers) -> mandate executions.
// Offers need a user decision. In "auto" mode they are accepted; in "ask" mode
// the run stops at the end of the offer day until a decision is supplied.

import { addDays, addMonths, dateIn, diffDays, eachDay, lastDay, monthOf, type ISODate } from "../sim/dates";
import { BOUNCE_CHARGE, RETRY_AFTER_DAYS } from "../sim/engine";
import { MANDATE_PRIORITY, type DayRecord, type Mandate, type MandateExecution, type Transaction, type WorldRun, type WorldSpec } from "../sim/types";
import { checkAffordability, type AffordabilityResult, type AutopayRequest } from "./affordability";
import { bridgeAmountFor, checkEligibility, keyFactStatement, typicalMonthlyIncome, type Bridge, type KeyFactStatement } from "./bridge";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";
import { recentHistory, type Forecast, type Forecaster, type ForecastContext, type ForecastPolicy } from "./forecast";
import { kindLabel, monthlyIncomeOf, type DetectedCommitment } from "../ai/detectCommitments";
import { incomeCv } from "../ai/forecastIncome";
import { MODEL } from "../ai/model";
import { riskLevel, type RiskLevel } from "../ai/riskModel";
import { allocate, dateMoveFor, leastDamagePlan, type DueItem, type Fund } from "./priority";
import { inr, msg, shortDay, type SdEvent } from "./risk";
import { reserveTarget, Wallet, type LedgerEntry } from "./wallet";
import { safeNow } from "./safe";
import { paymentFlow } from "../sim/engine";
import type { ActionResult, UserAction } from "../actions/types";

export type DecisionValue = "accept" | "decline";
export type DecisionMode = "auto" | "ask";

export type Offer = {
  key: string;
  date: ISODate;
  kind: "bridge" | "sip_pause" | "date_move" | "autopay" | "confirm_commitment";
  message: string;
  dueKey?: string;
  mandateId?: string;
  payee?: string;
  dueType?: string;
  amount?: number;
  dueDate?: ISODate;
  newDate?: ISODate;
  kfs?: KeyFactStatement;
  affordability?: AffordabilityResult;
  request?: AutopayRequest;
  commitment?: DetectedCommitment;
  decision?: DecisionValue;
  /** true when the decision was taken automatically (auto mode) */
  auto?: boolean;
};

export type DueStatus = {
  key: string;
  mandateId: string;
  payee: string;
  type: Mandate["type"];
  date: ISODate;
  amount: number;
  status: "covered" | "at_risk" | "paused" | "bridged";
  shortfall: number;
  retry: boolean;
  /** above the e-mandate no-AFA limit: needs a one-time approval */
  needsApproval: boolean;
  /** AI forecaster: probability this due fails if nothing is done */
  risk?: number;
  riskLevel?: RiskLevel;
};

export type KeptCommitment = { id: string; counterparty: string; kind: DetectedCommitment["kind"]; amount: number; nextDate?: ISODate; confidence: number; reason: string; confirmed: boolean };

export type DaySnapshot = {
  reserve: number;
  spendable: number;
  target: number;
  promisedThisMonth: number;
  statuses: DueStatus[];
  /** AI: money kept in the bank for detected hand-paid commitments before the next income */
  earmarked: number;
  commitments: KeptCommitment[];
};

export type OnRun = WorldRun & {
  mode: "on";
  optInDate: ISODate;
  forecaster: string;
  ledger: LedgerEntry[];
  sdEvents: SdEvent[];
  offers: Offer[];
  bridges: Bridge[];
  /** offers waiting for a phone decision (ask mode); the run stops at haltedAt */
  waitingFor: Offer[];
  haltedAt?: ISODate;
  daily: Record<ISODate, DaySnapshot>;
  spendHeldBack: Record<ISODate, number>;
  spendHeldBackForRent: Record<ISODate, number>;
  detectedCommitments: DetectedCommitment[];
};

export type RunOnOptions = {
  optInDate: ISODate;
  forecaster: Forecaster;
  decisions?: Record<string, DecisionValue>;
  decisionMode?: DecisionMode;
  config?: EngineConfig;
  /** what the user did on the phone, in replay order; applied at the end of each day */
  actions?: UserAction[];
};

type Due = DueItem & { origDate: ISODate; attempt: 1 | 2 };

/**
 * Money still promised to AutoPays from `d` to the end of its month: dues not
 * paused, minus anything already paid successfully on `d` (keys `${mandateId}@${dueDate}`).
 */
export function promisedThisMonth(statuses: DueStatus[], d: ISODate, paidToday: Set<string>): number {
  const monthEnd = lastDay(monthOf(d));
  return statuses
    .filter((s) => s.status !== "paused" && s.date >= d && s.date <= monthEnd && !(s.date === d && paidToday.has(s.key)))
    .reduce((sum, s) => sum + s.amount, 0);
}

const LENDER_CHARGES = "Lender charges: AutoPay return";
const RESERVE_NAME = "Paytm Wallet · SafeDebit reserve";

export function runOn(spec: WorldSpec, off: WorldRun, opts: RunOnOptions): OnRun {
  const cfg = opts.config ?? DEFAULT_CONFIG;
  const decisions = opts.decisions ?? {};
  const mode = opts.decisionMode ?? "auto";
  // Same forecaster, memoised per run: the engine asks the same question several times a day.
  const base = opts.forecaster;
  const fcCache = new Map<string, Forecast>();
  const forecaster: Forecaster = {
    name: base.name,
    riskThreshold: base.riskThreshold,
    forecast: (c, asOf, horizon = 45) => {
      const k = `${asOf}|${horizon}|${c.transactions.length}|${c.mandates.length}|${(c.commitments ?? []).map((x) => x.id).join(",")}`;
      let hit = fcCache.get(k);
      if (!hit) {
        hit = base.forecast(c, asOf, horizon);
        if (fcCache.size > 64) fcCache.clear();
        fcCache.set(k, hit);
      }
      return hit;
    },
    detectCommitments: base.detectCommitments?.bind(base),
    scoreRisk: base.scoreRisk?.bind(base),
  };
  const optIn = opts.optInDate < spec.start ? spec.start : opts.optInDate;
  const persona = spec.persona;
  const handPayees = new Set(spec.handPaid.map((h) => h.payee));
  const isHandPaid = (t: Transaction) => t.channel === "upi_person" && t.direction === "debit" && handPayees.has(t.counterparty);

  // ---- history before opt-in: identical to OFF ----
  const days: DayRecord[] = off.days.filter((d) => d.date < optIn).map((d) => ({ ...d }));
  const txs: Transaction[] = off.transactions.filter((t) => t.date < optIn).map((t) => ({ ...t }));
  const execs: MandateExecution[] = off.executions.filter((e) => e.date < optIn).map((e) => ({ ...e }));
  const prev = days[days.length - 1];
  let bank = prev ? prev.close : persona.openingBalance;
  let pending = prev?.pending ?? 0;

  // ---- what the same person does after opt-in (replayed from OFF) ----
  const offByDate = new Map<ISODate, Transaction[]>();
  for (const t of off.transactions) {
    if (t.date < optIn) continue;
    const l = offByDate.get(t.date);
    if (l) l.push(t);
    else offByDate.set(t.date, [t]);
  }
  const isSpend = (t: Transaction) => t.direction === "debit" && t.category !== "mandate" && t.category !== "bounce_charge" && !isHandPaid(t);

  // ---- mandates and their dues ----
  const mandates: Mandate[] = [...spec.mandates];
  const byId = new Map(mandates.map((m) => [m.id, m]));
  const mkDue = (m: Mandate, date: ISODate, amount: number, attempt: 1 | 2 = 1, origDate = date): Due => ({
    key: `${m.id}@${origDate}`,
    mandateId: m.id,
    payee: m.payee,
    type: m.type,
    priority: m.priority,
    date,
    origDate,
    amount,
    attempt,
  });
  const dues: Due[] = off.dues.filter((x) => x.date >= optIn).map((x) => mkDue(byId.get(x.mandateId)!, x.date, x.amount));
  // failed before opt-in, retry falls after it
  for (const e of off.executions) {
    if (e.attempt !== 1 || e.status !== "failed" || e.date >= optIn) continue;
    const rd = addDays(e.date, RETRY_AFTER_DAYS);
    const retried = off.executions.some((x) => x.mandateId === e.mandateId && x.dueDate === e.dueDate && x.attempt === 2 && x.date < optIn);
    if (rd >= optIn && !retried) dues.push(mkDue(byId.get(e.mandateId)!, rd, e.amount, 2, e.dueDate));
  }

  const paused = new Set<string>();
  /** dues the user already paid by hand */
  const settled = new Set<string>();
  const goals = new Map<string, number>();
  /** regular hand-paid payee -> day the user paid them on the phone instead */
  const paidByPhone = new Map<string, ISODate>();
  const results: ActionResult[] = [...(off.actions ?? []).filter((r) => r.action.date < optIn)];
  const moved = new Map<string, ISODate>();
  const bridgeFor = new Map<string, { amount: number; offer: Offer }>();
  const wallet = new Wallet(cfg);
  const sd: SdEvent[] = [];
  const offers: Offer[] = [];
  const bridges: Bridge[] = [];
  const waiting: Offer[] = [];
  const alerted = new Set<string>();
  const planned = new Set<string>();
  const daily: Record<ISODate, DaySnapshot> = {};
  const heldBack: Record<ISODate, number> = {};
  /** AI: bank money ring-fenced for a specific EMI/insurance due */
  const holdInBank = new Map<string, { date: ISODate; amount: number }>();
  /** hand-paid payee -> date the user agreed to pay on instead */
  const handPaidDefer = new Map<string, ISODate>();
  const deferred = new Map<ISODate, Transaction[]>();
  /** part of heldBack that only protected a detected hand-paid commitment (rent etc.) */
  const heldBackForRent: Record<ISODate, number> = {};
  let seq = 0;
  let haltedAt: ISODate | undefined;
  /** while an EMI/insurance due is at risk, spends may not take the bank below the living floor */
  const protect: { until: ISODate | null } = { until: null };
  // AI: hand-paid commitments found in history; only confirmed or high-confidence ones are used
  const cm = { detected: [] as DetectedCommitment[], confirmed: new Set<string>(), rejected: new Set<string>(), offered: new Set<string>() };
  const included = () => cm.detected.filter((c) => !cm.rejected.has(c.id) && (cm.confirmed.has(c.id) || c.confidence >= MODEL.detector.autoInclude));
  const state: { policy?: ForecastPolicy } = {};
  const floorNow = () => state.policy?.livingFloor ?? cfg.reserve.livingFloor;

  const ctx = (): ForecastContext => ({ persona, mandates, transactions: txs, commitments: included() });
  const newId = (d: ISODate) => `${persona.id}-${d.replaceAll("-", "")}-S${String(++seq).padStart(4, "0")}`;
  const ev = (e: SdEvent) => sd.push(e);
  const effDate = (d: Due) => (d.attempt === 1 ? (moved.get(d.key) ?? d.date) : d.date);

  const resolve = (o: Offer, autoValue: DecisionValue = "accept"): DecisionValue | undefined => {
    const v = decisions[o.key] ?? (mode === "auto" ? autoValue : undefined);
    o.decision = v;
    o.auto = decisions[o.key] === undefined && v !== undefined;
    offers.push(o);
    if (v === undefined) waiting.push(o);
    return v;
  };

  /** Confident future income, net of what must first refill the bank up to the living floor. */
  const confidentInflows = (fc: Forecast, after: ISODate): Fund[] => {
    let gap = Math.max(0, (fc.policy?.livingFloor ?? cfg.reserve.livingFloor) - bank);
    const out: Fund[] = [];
    for (const i of fc.income) {
      if (i.confidence < cfg.forecast.minIncomeConfidence || i.date <= after) continue;
      const usable = Math.max(0, i.amount - gap);
      gap = Math.max(0, gap - i.amount);
      if (usable > 0) out.push({ from: i.date, amount: usable, source: "income" });
    }
    return out;
  };

  /** Due items the engine knows about (forecast view), with plan adjustments applied. */
  const projectedDues = (fc: Forecast, d: ISODate): Due[] => {
    const out: Due[] = [];
    for (const f of fc.dues) {
      if (!f.mandateId) continue; // hand-paid dues are paid from the bank, not the reserve
      const m = byId.get(f.mandateId);
      if (!m) continue;
      const due = mkDue(m, f.date, f.amount);
      due.date = effDate(due);
      if (due.date < d) continue;
      out.push(due);
    }
    // moved dues whose original date has passed but new date is ahead
    for (const [key, nd] of moved) {
      if (nd < d || out.some((x) => x.key === key)) continue;
      const orig = dues.find((x) => x.key === key && x.attempt === 1);
      if (orig) out.push({ ...orig, date: nd });
    }
    for (const r of dues) if (r.attempt === 2 && r.date >= d) out.push({ ...r });
    for (const due of out) {
      const b = bridgeFor.get(due.key);
      if (b) due.bridge = b.amount;
    }
    return out.filter((x) => !settled.has(x.key)).sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority);
  };

  const topUp = (d: ISODate, reason: string, incomeToday: number) => {
    const fc = forecaster.forecast(ctx(), d);
    state.policy = fc.policy;
    const { target, handPaidBeforeIncome } = reserveTarget(forecaster, ctx(), d, cfg, fc);
    // known dues the forecaster can't see: retries and dues moved past their original date
    const extraAhead = dues
      .filter((x) => (x.attempt === 2 && x.date >= d) || (x.attempt === 1 && !paused.has(x.key) && x.origDate < d && effDate(x) >= d))
      .reduce((s, x) => s + x.amount, 0);
    const paidAhead = dues.filter((x) => settled.has(x.key) && x.date > d).reduce((s, x) => s + x.amount, 0); // paid by hand: no need to keep it
    const goal = Math.max(0, target + extraAhead - paidAhead);
    const need = Math.max(0, goal - wallet.reserve);
    const avail = Math.max(0, bank - floorNow() - handPaidBeforeIncome);
    // thin income: build the reserve gradually from each credit instead of one large hold
    const share = fc.policy?.topUpShareOfCredit ?? 1;
    const initial = incomeToday === 0 ? (fc.policy?.initialHoldShare ?? 1) : 1;
    const gradual = Math.min(share < 1 ? Math.floor((incomeToday > 0 ? incomeToday : avail) * share) : Infinity, initial < 1 ? Math.floor(avail * initial) : Infinity);
    const amt = Math.min(need, avail, wallet.headroom, gradual);
    if (amt <= 0) return;
    bank -= amt;
    txs.push({ id: newId(d), date: d, amount: amt, direction: "debit", category: "wallet_topup", counterparty: RESERVE_NAME, channel: "bank_transfer", status: "success", account: "bank", note: reason });
    wallet.topUp(d, amt, reason);
    ev({ date: d, type: "reserve_topped_up", message: msg.toppedUp(amt, wallet.reserve, goal), payload: { amount: amt, reserve: wallet.reserve, target: goal, partial: wallet.reserve < goal } });
  };

  const addApprovedMandate = (req: AutopayRequest, d: ISODate) => {
    const startMonth = addMonths(monthOf(d), 1);
    const m: Mandate = {
      id: `${persona.id}-new-${req.dueDay}`,
      type: "EMI",
      payee: req.payee,
      amount: { kind: "fixed", value: req.amount },
      frequency: "monthly",
      dueDay: req.dueDay,
      priority: MANDATE_PRIORITY.EMI,
      method: "upi_autopay",
      startMonth,
    };
    mandates.push(m);
    byId.set(m.id, m);
    for (let ym = startMonth; ym <= monthOf(lastDay(addMonths(monthOf(spec.end), 1))); ym = addMonths(ym, 1)) dues.push(mkDue(m, dateIn(ym, m.dueDay), req.amount));
  };

  /** AI: probability the due fails if nothing is done (undefined for the rule forecaster). */
  const riskOf = (due: Due, fc: Forecast, d: ISODate, items: Due[]): number | undefined => {
    if (!forecaster.scoreRisk) return undefined;
    const expectedInflow = fc.income.filter((i) => i.date > d && i.date <= due.date).reduce((s, i) => s + i.amount, 0);
    const otherDues =
      items.filter((x) => x.key !== due.key && (x.date < due.date || (x.date === due.date && x.priority < due.priority))).reduce((s, x) => s + x.amount, 0) +
      fc.dues.filter((x) => x.type === "hand_paid" && x.date <= due.date).reduce((s, x) => s + x.amount, 0);
    const next = fc.income.find((i) => i.date > d);
    return forecaster.scoreRisk({
      asOf: d,
      dueDate: due.date,
      amount: due.amount,
      type: due.type,
      funds: wallet.reserve + wallet.spendable + Math.max(0, bank - floorNow()),
      expectedInflow,
      otherDues,
      daysToIncome: next ? diffDays(next.date, d) : 45,
      incomeCV: incomeCv(txs, d),
      monthlyIncome: monthlyIncomeOf(txs, d),
      history: recentHistory(txs, d, 95),
    });
  };

  /** AI: look for hand-paid commitments at opt-in and on the 1st of each month; ask the user to confirm. */
  const detectStep = (d: ISODate) => {
    if (!forecaster.detectCommitments || !(d === optIn || d.endsWith("-01"))) return;
    cm.detected = forecaster.detectCommitments({ persona, mandates, transactions: txs }, d);
    for (const c of cm.detected) {
      if (cm.offered.has(c.id)) continue;
      cm.offered.add(c.id);
      const label = kindLabel(c.kind);
      const o: Offer = { key: `confirm_commitment:${c.id}`, date: d, kind: "confirm_commitment", message: `We found a regular payment: ${c.reason}. Is this your ${label}?`, payee: c.counterparty, amount: c.typicalAmount, commitment: c };
      ev({ date: d, type: "commitment_detected", message: o.message, decisionKey: o.key, payload: { commitment: c } });
      // auto mode = the simulated user answers honestly
      const truth = spec.handPaid.some((h) => h.payee === c.counterparty);
      const v = resolve(o, truth ? "accept" : "decline");
      if (v === "accept") {
        cm.confirmed.add(c.id);
        ev({ date: d, type: "plan_accepted", message: `Got it. We'll keep about ₹${c.typicalAmount.toLocaleString("en-IN")} aside for your ${label} each month.`, decisionKey: o.key });
      } else if (v === "decline") {
        cm.rejected.add(c.id);
        ev({ date: d, type: "plan_declined", message: `Okay, we'll ignore payments to ${c.counterparty}.`, decisionKey: o.key });
      }
    }
  };

  // ---------------------------------------------------------------------------
  const review = (d: ISODate) => {
    // new AutoPay requests -> safe EMI check
    for (const e of off.events) {
      if (e.date !== d || e.type !== "new_mandate_requested") continue;
      const req = e.payload as unknown as AutopayRequest;
      const result = checkAffordability(req, { asOf: d, persona, mandates, transactions: txs }, cfg);
      const o: Offer = { key: `autopay:${req.payee}@${d}`, date: d, kind: "autopay", message: result.reasons[0], payee: req.payee, amount: req.amount, affordability: result, request: req };
      const verdictWord = { safe: "looks safe", stretch: "is a stretch", unsafe: "is not safe" }[result.verdict];
      ev({
        date: d,
        type: "autopay_check_result",
        message: `New AutoPay of ₹${req.amount.toLocaleString("en-IN")}/month to ${req.payee} ${verdictWord}. A safe EMI for you is up to ₹${result.safeEmi.toLocaleString("en-IN")}.`,
        decisionKey: o.key,
        payload: { result },
      });
      const v = resolve(o);
      if (v === "accept") {
        addApprovedMandate(req, d);
        ev({ date: d, type: "plan_accepted", message: msg.planAccepted(`AutoPay of ₹${req.amount.toLocaleString("en-IN")}/month to ${req.payee} approved`), decisionKey: o.key });
      } else if (v === "decline") {
        ev({ date: d, type: "plan_declined", message: `AutoPay to ${req.payee} cancelled. Nothing will be debited.`, decisionKey: o.key });
      }
    }

    const fc = forecaster.forecast(ctx(), d);
    state.policy = fc.policy;
    const inflows = confidentInflows(fc, d);
    const allInflowDates = fc.income.filter((i) => i.date > d).map((i) => i.date);
    const items = projectedDues(fc, d).filter((x) => !paused.has(x.key));
    const funds: Fund[] = [{ from: d, amount: wallet.reserve + wallet.spendable, source: "reserve" }, ...inflows];
    const cover = allocate(funds, items);
    const risk = new Map(items.map((x) => [x.key + x.date, riskOf(x, fc, d, items)]));
    const threshold = forecaster.riskThreshold ?? 0;
    // the risk score quiets low-priority alerts; an EMI or insurance shortfall is always acted on
    const bankAboveFloor = Math.max(0, bank - floorNow());
    const risky = (x: Due) => {
      if (!forecaster.scoreRisk) return true; // rules: act on every projected gap
      const r = risk.get(x.key + x.date) ?? 1;
      if (x.type === "EMI" || x.type === "insurance") return r >= threshold || (cover.get(x.key)?.shortfall ?? 0) > bankAboveFloor;
      return r >= threshold;
    };

    // spend protection: an EMI or insurance due in the next 7 days is short
    const critical = items.filter((x) => (x.type === "EMI" || x.type === "insurance") && (cover.get(x.key)?.shortfall ?? 0) > 0 && risky(x) && diffDays(x.date, d) <= cfg.plan.protectSpendDays);
    protect.until = critical.length ? critical.reduce((m, x) => (x.date > m ? x.date : m), critical[0].date) : null;

    // AI foresight for hand-paid commitments: if the bank won't hold the rent on its usual
    // date but income lands a few days later, suggest paying it after the income
    if (state.policy?.earmarkHandPaid) {
      for (const hp of fc.dues.filter((x) => x.type === "hand_paid")) {
        const daysTo = diffDays(hp.date, d);
        const key = `date_move:hp:${hp.payee}@${monthOf(hp.date)}`;
        if (daysTo < 1 || daysTo > cfg.plan.actionWindowDays || planned.has(key) || handPaidDefer.has(hp.payee)) continue;
        const before = fc.income.filter((i) => i.date > d && i.date <= hp.date).reduce((s, i) => s + i.amount, 0); // credits land before hand-paid payments
        if (bank + before >= hp.amount) continue;
        planned.add(key);
        const next = fc.income.find((i) => i.date > hp.date && i.confidence >= cfg.forecast.minIncomeConfidence);
        if (!next || diffDays(next.date, hp.date) > cfg.plan.maxDateMoveDays || bank + before + next.amount < hp.amount) {
          ev({ date: d, type: "shortfall_predicted", stage: `T-${daysTo}`, message: `Heads up: your usual ${inr(hp.amount)} payment to ${hp.payee} around ${shortDay(hp.date)} may not go through: you'll have about ${inr(bank + before)}.`, payload: { handPaid: hp.payee } });
          continue;
        }
        const o: Offer = {
          key,
          date: d,
          kind: "date_move",
          dueType: "rent",
          payee: hp.payee,
          amount: hp.amount,
          dueDate: hp.date,
          newDate: next.date,
          message: `You usually pay ${hp.payee} ${inr(hp.amount)} around ${shortDay(hp.date)}, but you'll have only about ${inr(bank + before)} until your income on ${shortDay(next.date)}. Pay on ${shortDay(next.date)} instead?`,
        };
        ev({ date: d, type: "date_move_suggested", message: o.message, decisionKey: key, payload: { handPaid: hp.payee, newDate: next.date } });
        const v = resolve(o);
        if (v === "accept") {
          handPaidDefer.set(hp.payee, next.date);
          ev({ date: d, type: "plan_accepted", message: msg.planAccepted(`we'll remind you to pay ${hp.payee} on ${shortDay(next.date)}, and keep that money safe until then`), decisionKey: key });
        } else if (v === "decline") ev({ date: d, type: "plan_declined", message: msg.planDeclined(`change when you pay ${hp.payee}`), decisionKey: key });
      }
    }

    // alerts + least-damage plan for dues inside the action window
    const atRisk = items
      .map((due) => ({ due, shortfall: cover.get(due.key)?.shortfall ?? 0 }))
      .filter(({ due, shortfall }) => shortfall > 0 && risky(due) && diffDays(due.date, d) >= 1 && diffDays(due.date, d) <= cfg.plan.actionWindowDays);

    if (forecaster.scoreRisk) {
      for (const due of items) {
        const daysTo = diffDays(due.date, d);
        const r = risk.get(due.key + due.date) ?? 0;
        const short = cover.get(due.key)?.shortfall ?? 0;
        const k = `${due.key}:early-warning`;
        if (daysTo >= 4 && daysTo <= 7 && short > 0 && r >= threshold && !alerted.has(k)) {
          alerted.add(k);
          ev({ date: d, type: "shortfall_predicted", stage: `T-${daysTo}`, message: `Early warning (${Math.round(r * 100)}% risk): your ${inr(due.amount)} ${due.type} to ${due.payee} on ${shortDay(due.date)} may fall short by ${inr(short)}.`, payload: { dueKey: due.key, shortfall: short, risk: r, early: true } });
        }
      }
    }

    for (const { due, shortfall } of atRisk) {
      const daysTo = diffDays(due.date, d);
      const stages = daysTo === 1 ? ["T-1", "pre_debit_notice"] : [`T-${daysTo}`];
      for (const stage of stages) {
        const k = `${due.key}:${daysTo === 1 ? stage : "early"}`;
        if (alerted.has(k)) continue;
        alerted.add(k);
        ev({ date: d, type: "shortfall_predicted", stage, message: msg.shortfall(stage, due.type, due.payee, due.amount, shortfall, due.date), payload: { dueKey: due.key, shortfall, amount: due.amount, dueDate: due.date } });
      }
    }

    for (const action of leastDamagePlan(atRisk.filter((x) => !planned.has(x.due.key)), inflows, cfg.plan.maxDateMoveDays, needFor)) {
      const due = action.due;
      planned.add(due.key);
      if (action.kind === "sip_pause") {
        const o: Offer = { key: `sip_pause:${due.key}`, date: d, kind: "sip_pause", message: msg.sipPause(due.type, due.amount, due.payee), dueKey: due.key, mandateId: due.mandateId, payee: due.payee, dueType: due.type, amount: due.amount, dueDate: due.date };
        ev({ date: d, type: "sip_pause_suggested", message: o.message, decisionKey: o.key, payload: { dueKey: due.key } });
        const v = resolve(o);
        if (v === "accept") {
          paused.add(due.key);
          ev({ date: d, type: "plan_accepted", message: msg.planAccepted(`your ${due.payee} payment is paused for this month`), decisionKey: o.key });
        } else if (v === "decline") ev({ date: d, type: "plan_declined", message: msg.planDeclined(`pause ${due.payee}`), decisionKey: o.key });
      } else if (action.kind === "date_move") {
        offerDateMove(d, due, action.newDate, action.reason);
      } else if (action.kind === "no_fix") {
        ev({ date: d, type: "shortfall_predicted", stage: "no_fix", message: `${action.reason} Your ${due.payee} payment may bounce.`, payload: { dueKey: due.key } });
      } else if (forecaster.scoreRisk && action.shortfall <= bankAboveFloor) {
        // AI: the money is in the bank now but spending would drain it; ring-fence it
        // in the bank (moved to the reserve just before the debit) instead of lending
        holdInBank.set(due.key, { date: due.date, amount: action.shortfall });
        ev({ date: d, type: "shortfall_predicted", stage: "held_in_bank", message: `We'll keep ${inr(action.shortfall)} of your bank balance aside so your ${inr(due.amount)} ${due.type === "EMI" ? "EMI" : "premium"} to ${due.payee} goes through on ${shortDay(due.date)}.`, payload: { dueKey: due.key, shortfall: action.shortfall } });
      } else {
        // EMI / insurance: bridge, or fall back to the least-damage plan
        const amount = bridgeAmountFor(action.shortfall, cfg);
        const elig = checkEligibility(amount, { asOf: d, bridges, executions: execs, transactions: txs }, cfg);
        if (elig.eligible) {
          const repay = allInflowDates[0] ?? addDays(d, 30);
          const upTo = Math.max(amount, Math.min(cfg.bridge.maxAmount, Math.floor(typicalMonthlyIncome(txs, d) * cfg.bridge.maxShareOfMonthlyIncome / cfg.bridge.roundTo) * cfg.bridge.roundTo));
          const kfs = keyFactStatement(amount, due.payee, repay, cfg, upTo);
          const o: Offer = { key: `bridge:${due.key}`, date: d, kind: "bridge", message: msg.bridgeOffered(amount, kfs.fee, due.payee, due.type), dueKey: due.key, mandateId: due.mandateId, payee: due.payee, dueType: due.type, amount, dueDate: due.date, kfs };
          ev({ date: d, type: "bridge_offered", message: o.message, decisionKey: o.key, payload: { kfs, dueKey: due.key } });
          const v = resolve(o);
          if (v === "accept") {
            bridgeFor.set(due.key, { amount, offer: o });
            ev({ date: d, type: "bridge_accepted", message: msg.bridgeAccepted(amount, due.payee), decisionKey: o.key, payload: { kfs } });
          } else if (v === "decline") {
            ev({ date: d, type: "bridge_declined", message: msg.bridgeDeclined(due.payee), decisionKey: o.key });
            fallbackDateMove(d, due, action.shortfall, inflows, "You declined the bridge.");
          }
        } else {
          ev({ date: d, type: "bridge_not_eligible", message: msg.bridgeNotEligible(elig.reason), payload: { rule: elig.rule, reason: elig.reason, dueKey: due.key, amount } });
          fallbackDateMove(d, due, action.shortfall, inflows, `No bridge: ${elig.reason}`);
        }
      }
    }

    snapshot(d, fc, projectedDues(fc, d), inflows, risk);
  };

  /** What the phone shows for a day: every due's status, the reserve target and the money promised. */
  const snapshot = (d: ISODate, fc: Forecast, after: Due[], inflows: Fund[], risk: Map<string, number | undefined>) => {
    const threshold = forecaster.riskThreshold ?? 0;
    const funds: Fund[] = [{ from: d, amount: wallet.reserve + wallet.spendable, source: "reserve" }, ...inflows];
    const cover2 = allocate(funds, after.filter((x) => !paused.has(x.key)));
    const statuses: DueStatus[] = after.map((x) => {
      const c = cover2.get(x.key);
      const shortfall = paused.has(x.key) ? 0 : (c?.shortfall ?? 0);
      return {
        key: x.key,
        mandateId: x.mandateId,
        payee: x.payee,
        type: x.type,
        date: x.date,
        amount: x.amount,
        status: paused.has(x.key) ? "paused" : shortfall > 0 ? "at_risk" : x.bridge ? "bridged" : "covered",
        shortfall,
        retry: x.attempt === 2,
        needsApproval: x.amount > cfg.regulatory.recurringNoAfaLimit,
        ...(forecaster.scoreRisk ? (() => {
          const r = paused.has(x.key) ? 0 : (risk.get(x.key + x.date) ?? riskOf(x, fc, d, after) ?? 0);
          return { risk: r, riskLevel: riskLevel(r, threshold) };
        })() : {}),
      };
    });
    const { target, handPaidBeforeIncome } = reserveTarget(forecaster, ctx(), d, cfg, fc);
    const confirmedIds = cm.confirmed;
    daily[d] = {
      reserve: wallet.reserve,
      spendable: wallet.spendable,
      target,
      promisedThisMonth: promisedThisMonth(statuses, d, new Set()),
      statuses,
      earmarked: fc.policy?.earmarkHandPaid ? handPaidBeforeIncome : 0,
      commitments: included().map((c) => ({
        id: c.id,
        counterparty: c.counterparty,
        kind: c.kind,
        amount: c.typicalAmount,
        nextDate: fc.dues.find((x) => x.type === "hand_paid" && x.payee === c.counterparty)?.date,
        confidence: c.confidence,
        reason: c.reason,
        confirmed: confirmedIds.has(c.id),
      })),
    };
  };

  /**
   * Payments and goal moves the user made today, after the day's own events. The phone showed
   * them this end-of-day state, so the check here repeats exactly what they saw:
   * kept-aside money moves only up to the amount they agreed to in the second confirmation,
   * and goals can only ever take money that is safe to spend.
   */
  const applyActions = (d: ISODate): number => {
    let net = 0;
    for (const a of opts.actions ?? []) {
      if (a.date !== d) continue;
      const snap = daily[d];
      const safe = safeNow({ bank, earmarked: snap.earmarked, statuses: snap.statuses, date: d, end: spec.end });
      const done = (r: Omit<ActionResult, "action">) => results.push({ action: a, ...r });
      if (a.kind === "payment") {
        const p = a.payload;
        const kept = Math.max(0, p.amount - safe);
        const fromReserve = Math.max(0, p.amount - bank);
        const reason = fromReserve > wallet.reserve ? "not_enough" : kept > p.allowKept ? "kept_money" : undefined;
        const flow = paymentFlow(p);
        if (reason) {
          txs.push({ id: newId(d), date: d, ...flow, status: "failed", account: "bank" });
          done({ ok: false, reason });
          continue;
        }
        const fromBank = p.amount - fromReserve;
        if (fromBank > 0) txs.push({ id: newId(d), date: d, ...flow, amount: fromBank, status: "success", account: "bank" });
        if (fromReserve > 0) {
          wallet.payByUser(d, fromReserve, p.to);
          txs.push({ id: newId(d), date: d, ...flow, amount: fromReserve, status: "success", account: "wallet" });
        }
        bank -= fromBank;
        net += fromBank;
        const due = p.bill && dues.find((x) => x.attempt === 1 && x.mandateId === p.bill!.mandateId && x.date === p.bill!.dueDate && x.date > d);
        if (due && p.amount >= due.amount) settled.add(due.key);
        if (spec.handPaid.some((h) => h.payee === p.to && p.amount >= h.amount)) paidByPhone.set(p.to, d);
        done({ ok: true, kept, fromReserve });
      } else if (a.kind === "goal_create") {
        if (!goals.has(a.payload.goalId)) goals.set(a.payload.goalId, 0);
        done({ ok: true });
        continue;
      } else if (a.kind === "goal_topup" || a.kind === "goal_withdraw") {
        const { goalId, amount } = a.payload;
        const into = a.kind === "goal_topup";
        const saved = goals.get(goalId);
        const reason = saved === undefined ? "no_goal" : into ? (wallet.reserve < snap.target ? "reserve_first" : amount > safe || amount > wallet.headroom ? "kept_money" : undefined) : amount > saved ? "not_enough" : undefined;
        if (reason) {
          done({ ok: false, reason });
          continue;
        }
        const sign = into ? 1 : -1;
        goals.set(goalId, saved! + sign * amount);
        bank -= sign * amount;
        net += sign * amount;
        const name = goalName(goalId);
        wallet.moveGoal(d, amount, name, into);
        txs.push({ id: newId(d), date: d, amount, direction: into ? "debit" : "credit", category: a.kind, counterparty: `Goal: ${name}`, channel: "bank_transfer", status: "success", account: "bank", note: into ? "Moved to your savings goal" : "Taken back from your savings goal" });
        done({ ok: true });
      } else {
        done({ ok: true }); // split requests and skips move no money
        continue;
      }
      // money moved: recompute what is covered, at risk and promised
      const fc = forecaster.forecast(ctx(), d);
      snapshot(d, fc, projectedDues(fc, d).filter((x) => x.date > d), confidentInflows(fc, d), new Map());
    }
    return net;
  };
  const goalName = (id: string) => (opts.actions ?? []).flatMap((a) => (a.kind === "goal_create" && a.payload.goalId === id ? [a.payload.name] : []))[0] ?? id;

  const offerDateMove = (d: ISODate, due: DueItem, newDate: ISODate, why: string) => {
    const o: Offer = { key: `date_move:${due.key}`, date: d, kind: "date_move", message: msg.dateMove(due.type, due.amount, due.date, newDate, why), dueKey: due.key, mandateId: due.mandateId, payee: due.payee, dueType: due.type, amount: due.amount, dueDate: due.date, newDate };
    ev({ date: d, type: "date_move_suggested", message: o.message, decisionKey: o.key, payload: { dueKey: due.key, newDate } });
    const v = resolve(o);
    if (v === "accept") {
      moved.set(due.key, newDate);
      ev({ date: d, type: "plan_accepted", message: msg.planAccepted(`${due.payee} will now be debited on ${newDate.slice(8)}/${newDate.slice(5, 7)}`), decisionKey: o.key });
    } else if (v === "decline") ev({ date: d, type: "plan_declined", message: msg.planDeclined(`move ${due.payee}`), decisionKey: o.key });
  };

  /** Income must refill the bank to the living floor first, and we want a safety margin. */
  const needFor = (shortfall: number) => Math.ceil((shortfall + Math.max(0, cfg.reserve.livingFloor - bank)) * cfg.plan.dateMoveMargin);

  const fallbackDateMove = (d: ISODate, due: DueItem, shortfall: number, inflows: Fund[], why: string) => {
    const nd = dateMoveFor(due, needFor(shortfall), inflows, cfg.plan.maxDateMoveDays);
    if (nd) offerDateMove(d, due, nd, why);
    else ev({ date: d, type: "shortfall_predicted", stage: "no_fix", message: `${why} No income is expected soon enough to move the date, so your ${due.payee} payment may bounce.`, payload: { dueKey: due.key } });
  };

  // ---------------------------------------------------------------------------
  for (const d of eachDay(optIn, spec.end)) {
    const open = bank;
    let cr = 0;
    let db = 0;
    let fails = 0;
    const todays = offByDate.get(d) ?? [];

    if (d === optIn) {
      wallet.consent(d, mandates.length);
      ev({ date: d, type: "autopays_moved", message: msg.moved(mandates.length), payload: { mandates: mandates.map((m) => m.id) } });
    }
    detectStep(d);

    // 1. credits; on income: repay bridges, recover charges, top up the reserve
    let income = false;
    let incomeToday = 0;
    for (const c of todays.filter((t) => t.direction === "credit")) {
      txs.push({ ...c });
      bank += c.amount;
      cr += c.amount;
      if (c.category === "salary" || c.category === "payout") {
        income = true;
        incomeToday += c.amount;
      }
    }
    if (income) {
      for (const b of bridges) {
        if (b.outstanding <= 0) continue;
        const pay = Math.min(b.outstanding, bank);
        if (pay <= 0) continue;
        bank -= pay;
        db += pay;
        b.outstanding -= pay;
        txs.push({ id: newId(d), date: d, amount: pay, direction: "debit", category: "bridge_repayment", counterparty: cfg.bridge.lender, channel: "bank_transfer", status: "success", account: "bank", note: `Bridge ${b.id} repayment` });
        if (b.outstanding === 0) {
          b.repaidOn = d;
          ev({ date: d, type: "bridge_repaid", message: msg.bridgeRepaid(b.amount + b.fee), payload: { bridgeId: b.id, amount: b.amount, fee: b.fee } });
        }
      }
      if (pending > 0 && bank > 0) {
        const r = Math.min(pending, bank);
        bank -= r;
        db += r;
        pending -= r;
        txs.push({ id: newId(d), date: d, amount: r, direction: "debit", category: "bounce_charge", counterparty: LENDER_CHARGES, channel: "bank_transfer", status: "success", account: "bank", note: "Recovery of earlier return charges" });
      }
    }
    if (income || d === optIn) {
      const before = bank;
      topUp(d, income ? "Income landed: topping up for upcoming dues" : "SafeDebit switched on: initial reserve", incomeToday);
      db += before - bank;
    }

    // 2. hand-paid commitments (from the bank, as before)
    const handPaidToday: Transaction[] = [...(deferred.get(d) ?? [])];
    for (const h of todays.filter(isHandPaid)) {
      if (monthOf(paidByPhone.get(h.counterparty) ?? "") === monthOf(d)) continue; // already paid this month
      const until = handPaidDefer.get(h.counterparty);
      if (until && until > d) {
        deferred.set(until, [...(deferred.get(until) ?? []), { ...h, date: until, note: `Paid on ${until} as agreed (usually ${d})` }]);
        continue;
      }
      handPaidToday.push(h);
    }
    for (const h of handPaidToday) {
      if (handPaidDefer.get(h.counterparty) === d) handPaidDefer.delete(h.counterparty);
      const ok = bank >= h.amount;
      txs.push({ ...h, status: ok ? "success" : "failed" });
      if (ok) {
        bank -= h.amount;
        db += h.amount;
      }
    }

    // 3. everyday spends: same wants as OFF, but reserve money can't be spent
    for (const [k, h] of holdInBank) if (h.date < d) holdInBank.delete(k);
    const ringFenced = [...holdInBank.values()].reduce((sum, h) => sum + h.amount, 0);
    const autopayFloor = (protect.until && d <= protect.until ? floorNow() : 0) + (ringFenced ? floorNow() + ringFenced : 0);
    // money for detected rent / help stays in the bank, safe from everyday spending
    const earmark = state.policy?.earmarkHandPaid && included().length ? reserveTarget(forecaster, ctx(), d, cfg).handPaidBeforeIncome : 0;
    for (const s of todays.filter(isSpend)) {
      if (bank - s.amount >= autopayFloor + earmark) {
        txs.push({ ...s, status: "success" });
        bank -= s.amount;
        db += s.amount;
      } else {
        heldBack[d] = (heldBack[d] ?? 0) + s.amount;
        if (bank - s.amount >= autopayFloor) heldBackForRent[d] = (heldBackForRent[d] ?? 0) + s.amount;
      }
    }

    // 4. review
    review(d);

    // 5. mandate executions (retries + dues, by priority)
    const jobs = dues.filter((x) => effDate(x) === d && !(x.attempt === 1 && paused.has(x.key)) && !settled.has(x.key)).sort((a, b) => a.priority - b.priority || b.attempt - a.attempt);
    for (const job of jobs) {
      // pre-debit top-up: if the reserve is short (e.g. a bill came in higher than
      // forecast), move the gap from the bank, still never below the living floor
      const gap = job.amount - (wallet.reserve + wallet.spendable);
      let sweep = Math.min(Math.max(0, gap), Math.max(0, bank - floorNow()), wallet.headroom);
      // An accepted bridge covers the real gap on the day, up to its limit (shown in the KFS).
      const bridgeCap = bridgeFor.has(job.key) ? (bridgeFor.get(job.key)!.offer.kfs?.upTo ?? bridgeFor.get(job.key)!.amount) : 0;
      // AI policy, last resort: if bank-above-floor + bridge still can't cover it, pay from the bank
      // below the floor (exactly what would have happened without SafeDebit), so we never cause a failure.
      const stillShort = gap - sweep - bridgeCap;
      if (state.policy?.lastResortSweep && stillShort > 0 && bank - sweep >= stillShort) sweep = Math.min(sweep + stillShort, wallet.headroom);
      if (sweep > 0) {
        bank -= sweep;
        db += sweep;
        txs.push({ id: newId(d), date: d, amount: sweep, direction: "debit", category: "wallet_topup", counterparty: RESERVE_NAME, channel: "bank_transfer", status: "success", account: "bank", note: "Pre-debit top-up" });
        wallet.topUp(d, sweep, `Pre-debit top-up for ${job.payee}`);
        ev({ date: d, type: "reserve_topped_up", message: `₹${sweep.toLocaleString("en-IN")} moved to your reserve just before the ${job.payee} debit so it goes through.`, payload: { amount: sweep, preDebit: true } });
      }
      const avail = wallet.reserve + wallet.spendable;
      const bridge = bridgeCap;
      const base = { mandateId: job.mandateId, type: job.type, payee: job.payee, dueDate: job.origDate, date: d, attempt: job.attempt, amount: job.amount, balanceBefore: avail };
      const tx = (amount: number, status: Transaction["status"], account: Transaction["account"], note: string): Transaction => ({
        id: newId(d),
        date: d,
        amount,
        direction: "debit",
        category: "mandate",
        counterparty: job.payee,
        channel: "mandate",
        mandateId: job.mandateId,
        status,
        account,
        note,
      });

      if (avail >= job.amount) {
        wallet.payMandate(d, job.amount, job.payee);
        execs.push({ ...base, id: `${job.mandateId}-${d}-${job.attempt}`, status: "success", funding: { reserve: job.amount, bridge: 0 } });
        txs.push(tx(job.amount, "success", "wallet", "AutoPay from SafeDebit reserve"));
        ev({ date: d, type: "mandate_paid_from_reserve", message: msg.paidFromReserve(job.type, job.amount, job.payee, 0), payload: { mandateId: job.mandateId, amount: job.amount, bridge: 0 } });
      } else if (bridge > 0 && avail + bridge >= job.amount) {
        const use = job.amount - avail;
        if (avail > 0) {
          wallet.payMandate(d, avail, job.payee);
          txs.push(tx(avail, "success", "wallet", "AutoPay from SafeDebit reserve (part)"));
        }
        wallet.recordBridgePayment(d, use, job.payee);
        txs.push(tx(use, "success", "postpaid", "Paid by Postpaid bridge directly to biller"));
        const offer = bridgeFor.get(job.key)!.offer;
        bridges.push({
          id: `BR-${persona.id}-${d.replaceAll("-", "")}`,
          offeredOn: offer.date,
          dueKey: job.key,
          payee: job.payee,
          amount: use,
          fee: cfg.bridge.flatFee,
          usedOn: d,
          outstanding: use + cfg.bridge.flatFee,
          expectedRepayment: offer.kfs!.repaymentDate,
        });
        bridgeFor.delete(job.key);
        execs.push({ ...base, id: `${job.mandateId}-${d}-${job.attempt}`, status: "success", funding: { reserve: avail, bridge: use } });
        ev({ date: d, type: "mandate_paid_from_reserve", message: msg.paidFromReserve(job.type, job.amount, job.payee, use), payload: { mandateId: job.mandateId, amount: job.amount, bridge: use } });
      } else {
        fails++;
        execs.push({ ...base, id: `${job.mandateId}-${d}-${job.attempt}`, status: "failed" });
        txs.push(tx(job.amount, "failed", "wallet", `AutoPay failed${job.attempt === 2 ? " (retry)" : ""}`));
        ev({ date: d, type: "mandate_failed", message: msg.failed(job.type, job.amount, job.payee), payload: { mandateId: job.mandateId, amount: job.amount } });
        if (bank >= BOUNCE_CHARGE) {
          bank -= BOUNCE_CHARGE;
          db += BOUNCE_CHARGE;
          txs.push({ id: newId(d), date: d, amount: BOUNCE_CHARGE, direction: "debit", category: "bounce_charge", counterparty: LENDER_CHARGES, channel: "bank_transfer", mandateId: job.mandateId, status: "success", account: "bank", note: `Return charge: ${job.payee}` });
        } else pending += BOUNCE_CHARGE;
        if (job.attempt === 1) dues.push({ ...job, date: addDays(d, RETRY_AFTER_DAYS), attempt: 2 });
      }
    }

    // 6. what the user did on the phone today
    db += applyActions(d);

    days.push({ date: d, open, close: bank, credits: cr, debits: db, failures: fails, pending, reserve: wallet.reserve, spendable: wallet.spendable });
    if (daily[d]) {
      daily[d].reserve = wallet.reserve;
      daily[d].spendable = wallet.spendable;
      // The snapshot was taken before today's AutoPays ran: payments that went
      // through today are no longer "promised". Failed ones stay (they will retry).
      const paidToday = new Set(execs.filter((e) => e.date === d && e.status === "success").map((e) => `${e.mandateId}@${e.dueDate}`));
      daily[d].promisedThisMonth = promisedThisMonth(daily[d].statuses, d, paidToday);
    }
    if (waiting.length) {
      haltedAt = d;
      break;
    }
  }

  const end = haltedAt ?? spec.end;
  const allDues = dues.filter((x) => x.attempt === 1 && !settled.has(x.key)).map((x) => ({ mandateId: x.mandateId, date: effDate(x), amount: x.amount })).sort((a, b) => a.date.localeCompare(b.date));
  return {
    spec,
    days,
    transactions: txs,
    executions: execs,
    events: off.events.filter((e) => e.date <= end),
    dues: allDues,
    mode: "on",
    optInDate: optIn,
    forecaster: base.name,
    ledger: wallet.ledger,
    sdEvents: sd,
    offers,
    bridges,
    waitingFor: waiting,
    haltedAt,
    daily,
    spendHeldBack: heldBack,
    spendHeldBackForRent: heldBackForRent,
    detectedCommitments: cm.detected,
    ...(results.length ? { actions: results } : {}),
  };
}
