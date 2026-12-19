// Forecaster interface + the rule-based implementation.
// Phase 4 plugs an AI forecaster in behind the same interface.

import { addDays, addMonths, dateIn, diffDays, monthOf, weekday, type ISODate } from "../sim/dates";
import type { Mandate, MandateType, Persona, Transaction } from "../sim/types";
import { FORECAST } from "./config";
import type { DetectedCommitment } from "../ai/detectCommitments";
import type { RiskContext } from "../ai/riskModel";

export type ForecastDue = {
  date: ISODate;
  /** P50 */
  amount: number;
  /** P90, when the forecaster gives a range */
  p90?: number;
  payee: string;
  type: MandateType | "hand_paid";
  priority: number;
  confidence: number;
  recurrence: "monthly" | "yearly" | "once";
  /** set for declared mandates */
  mandateId?: string;
  source: "declared" | "detected";
};

export type ForecastIncome = { date: ISODate; amount: number; confidence: number; note?: string; p25?: number; p50?: number };

/** How the engine should size and fund the reserve for this user (AI forecaster only). */
export type ForecastPolicy = {
  /** cover dues this many days past the next expected income (late-income cover) */
  lateCoverDays: number;
  /** late-income cover for EMI and insurance (the dues that must never bounce) */
  lateCoverDaysCritical?: number;
  bufferPct: number;
  livingFloor: number;
  /** thin or irregular income: build the reserve gradually */
  thinIncome: boolean;
  /** max share of each income credit moved to the reserve (1 = no limit) */
  topUpShareOfCredit: number;
  /** thin income: at opt-in take only this share of what's available (build up from later credits) */
  initialHoldShare?: number;
  /** keep money for detected hand-paid commitments in the bank, safe from spending */
  earmarkHandPaid: boolean;
  /** keep aside hand-paid payments due within this many days even if income comes first (0 = until next income) */
  handPaidLookaheadDays?: number;
  /** on the due date, pay from the bank below the floor if the only alternative is a bounce */
  lastResortSweep: boolean;
};

export type Forecast = { asOf: ISODate; dues: ForecastDue[]; income: ForecastIncome[]; policy?: ForecastPolicy };

export type ForecastContext = {
  persona: Persona;
  /** mandates the user has declared / moved to the wallet */
  mandates: Mandate[];
  /** full transaction history; a forecaster must only look at dates <= asOf */
  transactions: Transaction[];
  /** hand-paid commitments the user confirmed (or that are high-confidence) */
  commitments?: DetectedCommitment[];
};

export interface Forecaster {
  readonly name: string;
  forecast(ctx: ForecastContext, asOf: ISODate, horizonDays?: number): Forecast;
  /** optional: find hand-paid commitments in the history */
  detectCommitments?(ctx: ForecastContext, asOf: ISODate): DetectedCommitment[];
  /** optional: probability that a due fails if nothing is done */
  scoreRisk?(ctx: RiskContext): number;
  readonly riskThreshold?: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

const mode = (xs: number[]) => {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let best = xs[xs.length - 1];
  let n = 0;
  for (const [k, c] of counts) if (c > n || (c === n && k === xs[xs.length - 1])) [best, n] = [k, c];
  return best;
};

/** Transactions in (asOf - days, asOf], assuming `txs` is sorted by date (binary search, no full scan). */
export function recentHistory(txs: Transaction[], asOf: ISODate, days: number): Transaction[] {
  const since = addDays(asOf, -days);
  let lo = 0;
  let hi = txs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (txs[mid].date <= asOf) lo = mid + 1;
    else hi = mid;
  }
  let start = lo;
  while (start > 0 && txs[start - 1].date > since) start--;
  return txs.slice(start, lo);
}

/**
 * Knows only what the user declared: their mandates (fixed amounts; last amount
 * paid for variable bills; yearly ones included) and their usual pay day.
 * It cannot see hand-paid rent or any other undeclared commitment.
 */
export class RuleForecaster implements Forecaster {
  readonly name = "rule";

  forecast(ctx: ForecastContext, asOf: ISODate, horizonDays: number = FORECAST.horizonDays): Forecast {
    const until = addDays(asOf, horizonDays);
    const history = recentHistory(ctx.transactions, asOf, 100);
    return { asOf, dues: this.dues(ctx, history, asOf, until), income: this.income(ctx, history, asOf, until) };
  }

  private dues(ctx: ForecastContext, history: Transaction[], asOf: ISODate, until: ISODate): ForecastDue[] {
    const out: ForecastDue[] = [];
    for (const m of ctx.mandates) {
      let amount: number;
      if (m.amount.kind === "fixed") amount = m.amount.value;
      else {
        const last = [...history].reverse().find((t) => t.mandateId === m.id && t.status === "success" && t.category === "mandate");
        amount = last?.amount ?? m.amount.typical;
      }
      for (let ym = monthOf(asOf); ym <= monthOf(until); ym = addMonths(ym, 1)) {
        if (m.startMonth && ym < m.startMonth) continue;
        if (m.frequency === "yearly" && Number(ym.slice(5)) !== m.dueMonth) continue;
        const date = dateIn(ym, m.dueDay);
        if (date < asOf || date > until) continue;
        out.push({
          date,
          amount,
          payee: m.payee,
          type: m.type,
          priority: m.priority,
          confidence: m.amount.kind === "fixed" ? 0.95 : 0.8,
          recurrence: m.frequency,
          mandateId: m.id,
          source: "declared",
        });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority);
  }

  private income(ctx: ForecastContext, history: Transaction[], asOf: ISODate, until: ISODate): ForecastIncome[] {
    const since = addDays(asOf, -100);
    const credits = history.filter((t) => t.direction === "credit" && t.status === "success" && t.date > since && (t.category === "salary" || t.category === "payout"));
    const salaries = credits.filter((t) => t.category === "salary");
    const out: ForecastIncome[] = [];

    if (salaries.length || (credits.length === 0 && ctx.persona.income.kind === "salary")) {
      const recent = salaries.slice(-3);
      const declared = ctx.persona.income.kind === "salary" ? ctx.persona.income : null;
      const days = recent.map((t) => {
        const d = Number(t.date.slice(8));
        return d >= 28 && dateIn(monthOf(t.date), 0) === t.date ? 0 : d; // last-day payers
      });
      const payDay = days.length ? mode(days) : (declared?.payDay ?? 1);
      const amount = recent.length ? median(recent.map((t) => t.amount)) : (declared?.amount ?? 0);

      // this cycle's pay date has passed without a salary -> overdue, low confidence
      const expected = dateIn(monthOf(asOf), payDay);
      const lag = diffDays(asOf, expected);
      if (lag >= 0 && lag <= 10 && !salaries.some((t) => t.date >= addDays(expected, -5))) {
        out.push({ date: addDays(asOf, 2), amount, confidence: 0.4, note: "salary overdue" });
      }
      for (let ym = monthOf(asOf); ym <= monthOf(until); ym = addMonths(ym, 1)) {
        const date = dateIn(ym, payDay);
        if (date > asOf && date <= until) out.push({ date, amount, confidence: 0.9 });
      }
      return out;
    }

    // payouts: daily (shop QR) or weekly (gig)
    const last28 = credits.filter((t) => t.date > addDays(asOf, -28));
    const distinctDays = new Set(last28.map((t) => t.date)).size;
    if (distinctDays >= 12) {
      const amount = median(last28.map((t) => t.amount));
      const active = new Set<number>();
      const perWd = new Map<number, number>();
      for (const t of last28) perWd.set(weekday(t.date), (perWd.get(weekday(t.date)) ?? 0) + 1);
      for (const [wd, c] of perWd) if (c >= 2) active.add(wd);
      for (let d = addDays(asOf, 1); d <= until; d = addDays(d, 1)) if (active.has(weekday(d))) out.push({ date: d, amount, confidence: 0.7 });
    } else if (credits.length) {
      const recent = credits.slice(-8);
      const wd = mode(recent.map((t) => weekday(t.date)));
      const amount = median(recent.map((t) => t.amount));
      for (let d = addDays(asOf, 1); d <= until; d = addDays(d, 1)) if (weekday(d) === wd) out.push({ date: d, amount, confidence: 0.7 });
    }
    return out;
  }
}
