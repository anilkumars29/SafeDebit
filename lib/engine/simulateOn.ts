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
import { bridgeAmountFor, checkEligibility, keyFactStatement, type Bridge, type KeyFactStatement } from "./bridge";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";
import type { Forecast, Forecaster, ForecastContext } from "./forecast";
import { allocate, dateMoveFor, leastDamagePlan, type DueItem, type Fund } from "./priority";
import { msg, type SdEvent } from "./risk";
import { reserveTarget, Wallet, type LedgerEntry } from "./wallet";

export type DecisionValue = "accept" | "decline";
export type DecisionMode = "auto" | "ask";

export type Offer = {
  key: string;
  date: ISODate;
  kind: "bridge" | "sip_pause" | "date_move" | "autopay";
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
};

export type DaySnapshot = { reserve: number; spendable: number; target: number; promisedThisMonth: number; statuses: DueStatus[] };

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
};

export type RunOnOptions = {
  optInDate: ISODate;
  forecaster: Forecaster;
  decisions?: Record<string, DecisionValue>;
  decisionMode?: DecisionMode;
  config?: EngineConfig;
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
  const forecaster = opts.forecaster;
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
  let seq = 0;
  let haltedAt: ISODate | undefined;
  /** while an EMI/insurance due is at risk, spends may not take the bank below the living floor */
  const protect: { until: ISODate | null } = { until: null };

  const ctx = (): ForecastContext => ({ persona, mandates, transactions: txs });
  const newId = (d: ISODate) => `${persona.id}-${d.replaceAll("-", "")}-S${String(++seq).padStart(4, "0")}`;
  const ev = (e: SdEvent) => sd.push(e);
  const effDate = (d: Due) => (d.attempt === 1 ? (moved.get(d.key) ?? d.date) : d.date);

  const resolve = (o: Offer): DecisionValue | undefined => {
    const v = decisions[o.key] ?? (mode === "auto" ? "accept" : undefined);
    o.decision = v;
    o.auto = decisions[o.key] === undefined && v !== undefined;
    offers.push(o);
    if (v === undefined) waiting.push(o);
    return v;
  };

  /** Confident future income, net of what must first refill the bank up to the living floor. */
  const confidentInflows = (fc: Forecast, after: ISODate): Fund[] => {
    let gap = Math.max(0, cfg.reserve.livingFloor - bank);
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
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority);
  };

  const topUp = (d: ISODate, reason: string) => {
    const fc = forecaster.forecast(ctx(), d);
    const { target, handPaidBeforeIncome } = reserveTarget(forecaster, ctx(), d, cfg, fc);
    // known dues the forecaster can't see: retries and dues moved past their original date
    const extraAhead = dues
      .filter((x) => (x.attempt === 2 && x.date >= d) || (x.attempt === 1 && !paused.has(x.key) && x.origDate < d && effDate(x) >= d))
      .reduce((s, x) => s + x.amount, 0);
    const goal = target + extraAhead;
    const need = Math.max(0, goal - wallet.reserve);
    const avail = Math.max(0, bank - cfg.reserve.livingFloor - handPaidBeforeIncome);
    const amt = Math.min(need, avail, wallet.headroom);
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
    const inflows = confidentInflows(fc, d);
    const allInflowDates = fc.income.filter((i) => i.date > d).map((i) => i.date);
    const items = projectedDues(fc, d).filter((x) => !paused.has(x.key));
    const funds: Fund[] = [{ from: d, amount: wallet.reserve + wallet.spendable, source: "reserve" }, ...inflows];
    const cover = allocate(funds, items);

    // spend protection: an EMI or insurance due in the next 7 days is short
    const critical = items.filter((x) => (x.type === "EMI" || x.type === "insurance") && (cover.get(x.key)?.shortfall ?? 0) > 0 && diffDays(x.date, d) <= cfg.plan.protectSpendDays);
    protect.until = critical.length ? critical.reduce((m, x) => (x.date > m ? x.date : m), critical[0].date) : null;

    // alerts + least-damage plan for dues inside the action window
    const atRisk = items
      .map((due) => ({ due, shortfall: cover.get(due.key)?.shortfall ?? 0 }))
      .filter(({ due, shortfall }) => shortfall > 0 && diffDays(due.date, d) >= 1 && diffDays(due.date, d) <= cfg.plan.actionWindowDays);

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
      } else {
        // EMI / insurance: bridge, or fall back to the least-damage plan
        const amount = bridgeAmountFor(action.shortfall, cfg);
        const elig = checkEligibility(amount, { asOf: d, bridges, executions: execs, transactions: txs }, cfg);
        if (elig.eligible) {
          const repay = allInflowDates[0] ?? addDays(d, 30);
          const kfs = keyFactStatement(amount, due.payee, repay, cfg);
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

    // snapshot for the phone: statuses + money promised this month
    const after = projectedDues(fc, d);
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
      };
    });
    const { target } = reserveTarget(forecaster, ctx(), d, cfg, fc);
    daily[d] = {
      reserve: wallet.reserve,
      spendable: wallet.spendable,
      target,
      promisedThisMonth: promisedThisMonth(statuses, d, new Set()),
      statuses,
    };
  };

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

    // 1. credits; on income: repay bridges, recover charges, top up the reserve
    let income = false;
    for (const c of todays.filter((t) => t.direction === "credit")) {
      txs.push({ ...c });
      bank += c.amount;
      cr += c.amount;
      if (c.category === "salary" || c.category === "payout") income = true;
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
      topUp(d, income ? "Income landed: topping up for upcoming dues" : "SafeDebit switched on: initial reserve");
      db += before - bank;
    }

    // 2. hand-paid commitments (from the bank, as before)
    for (const h of todays.filter(isHandPaid)) {
      const ok = bank >= h.amount;
      txs.push({ ...h, status: ok ? "success" : "failed" });
      if (ok) {
        bank -= h.amount;
        db += h.amount;
      }
    }

    // 3. everyday spends: same wants as OFF, but reserve money can't be spent
    const floor = protect.until && d <= protect.until ? cfg.reserve.livingFloor : 0;
    for (const s of todays.filter(isSpend)) {
      if (bank - s.amount >= floor) {
        txs.push({ ...s, status: "success" });
        bank -= s.amount;
        db += s.amount;
      } else {
        heldBack[d] = (heldBack[d] ?? 0) + s.amount;
      }
    }

    // 4. review
    review(d);

    // 5. mandate executions (retries + dues, by priority)
    const jobs = dues.filter((x) => effDate(x) === d && !(x.attempt === 1 && paused.has(x.key))).sort((a, b) => a.priority - b.priority || b.attempt - a.attempt);
    for (const job of jobs) {
      // pre-debit top-up: if the reserve is short (e.g. a bill came in higher than
      // forecast), move the gap from the bank, still never below the living floor
      const gap = job.amount - (wallet.reserve + wallet.spendable);
      const sweep = Math.min(Math.max(0, gap), Math.max(0, bank - cfg.reserve.livingFloor), wallet.headroom);
      if (sweep > 0) {
        bank -= sweep;
        db += sweep;
        txs.push({ id: newId(d), date: d, amount: sweep, direction: "debit", category: "wallet_topup", counterparty: RESERVE_NAME, channel: "bank_transfer", status: "success", account: "bank", note: "Pre-debit top-up" });
        wallet.topUp(d, sweep, `Pre-debit top-up for ${job.payee}`);
        ev({ date: d, type: "reserve_topped_up", message: `₹${sweep.toLocaleString("en-IN")} moved to your reserve just before the ${job.payee} debit so it goes through.`, payload: { amount: sweep, preDebit: true } });
      }
      const avail = wallet.reserve + wallet.spendable;
      const bridge = bridgeFor.get(job.key)?.amount ?? 0;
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
  const allDues = dues.filter((x) => x.attempt === 1).map((x) => ({ mandateId: x.mandateId, date: effDate(x), amount: x.amount })).sort((a, b) => a.date.localeCompare(b.date));
  return {
    spec,
    days,
    transactions: txs,
    executions: execs,
    events: off.events.filter((e) => e.date <= end),
    dues: allDues,
    mode: "on",
    optInDate: optIn,
    forecaster: forecaster.name,
    ledger: wallet.ledger,
    sdEvents: sd,
    offers,
    bridges,
    waitingFor: waiting,
    haltedAt,
    daily,
    spendHeldBack: heldBack,
  };
}
