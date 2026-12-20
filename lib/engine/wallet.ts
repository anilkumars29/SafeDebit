// Simulated Paytm Wallet (a full-KYC prepaid wallet issued by PPSL) with two
// parts: spendable balance and the SafeDebit reserve. Every movement is logged.

import { addDays, diffDays, type ISODate } from "../sim/dates";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";
import type { Forecast, Forecaster, ForecastContext } from "./forecast";

export type LedgerEntry = {
  date: ISODate;
  kind: "consent" | "topup" | "mandate_debit" | "bridge_payment" | "release" | "user_payment" | "goal_topup" | "goal_withdraw";
  amount: number;
  from: string;
  to: string;
  reason: string;
  spendable: number; // balances after the movement
  reserve: number;
};

export class Wallet {
  spendable = 0;
  reserve = 0;
  /** savings goals: their own bucket, never counted as reserve */
  goals = 0;
  readonly ledger: LedgerEntry[] = [];

  constructor(private readonly cfg: EngineConfig = DEFAULT_CONFIG) {}

  get total() {
    return this.spendable + this.reserve + this.goals;
  }

  /** Headroom under the wallet balance cap */
  get headroom() {
    return Math.max(0, this.cfg.regulatory.walletBalanceCap - this.total);
  }

  private log(e: Omit<LedgerEntry, "spendable" | "reserve">) {
    this.ledger.push({ ...e, spendable: this.spendable, reserve: this.reserve });
  }

  consent(date: ISODate, mandateCount: number) {
    this.log({
      date,
      kind: "consent",
      amount: 0,
      from: "User",
      to: "Paytm Wallet",
      reason: `User approved moving ${mandateCount} AutoPay mandate(s) to the wallet (one re-approval per mandate)`,
    });
  }

  topUp(date: ISODate, amount: number, reason: string) {
    if (amount <= 0) return;
    this.reserve += amount;
    this.log({ date, kind: "topup", amount, from: "Bank account", to: "SafeDebit reserve", reason });
  }

  /** Pay a mandate from the reserve (then spendable). Returns the amount actually paid. */
  payMandate(date: ISODate, amount: number, payee: string): number {
    const fromReserve = Math.min(this.reserve, amount);
    const fromSpendable = Math.min(this.spendable, amount - fromReserve);
    this.reserve -= fromReserve;
    this.spendable -= fromSpendable;
    const paid = fromReserve + fromSpendable;
    if (paid > 0) this.log({ date, kind: "mandate_debit", amount: paid, from: "SafeDebit reserve", to: payee, reason: "AutoPay executed from wallet" });
    return paid;
  }

  /** Only after the user's second confirmation: kept money used for a payment they chose. */
  payByUser(date: ISODate, amount: number, payee: string) {
    if (amount <= 0 || amount > this.reserve) throw new Error("not enough in the reserve");
    this.reserve -= amount;
    this.log({ date, kind: "user_payment", amount, from: "SafeDebit reserve", to: payee, reason: "User confirmed twice: pay using kept money" });
  }

  moveGoal(date: ISODate, amount: number, goal: string, into: boolean) {
    this.goals += into ? amount : -amount;
    this.log({ date, kind: into ? "goal_topup" : "goal_withdraw", amount, from: into ? "Bank account" : goal, to: into ? goal : "Bank account", reason: into ? "User approved a savings top-up" : "User took savings back" });
  }

  /** The bridge never touches the wallet; logged for the audit trail only. */
  recordBridgePayment(date: ISODate, amount: number, payee: string) {
    this.log({ date, kind: "bridge_payment", amount, from: "Postpaid (lending partner)", to: payee, reason: "Bridge paid the biller directly (not credited to wallet or bank)" });
  }
}

/**
 * Reserve target = forecast dues until the next expected income, plus dues in
 * the first 7 days after it (late-salary cover), plus a sinking-fund share of
 * yearly dues further out, plus a 5% buffer.
 */
export function reserveTarget(
  forecaster: Forecaster,
  ctx: ForecastContext,
  asOf: ISODate,
  cfg: EngineConfig = DEFAULT_CONFIG,
  fc: Forecast = forecaster.forecast(ctx, asOf),
): { target: number; critical: number; windowEnd: ISODate; nextIncome: ISODate; handPaidBeforeIncome: number } {
  const next = fc.income.find((i) => i.confidence >= cfg.forecast.minIncomeConfidence && i.date > asOf)?.date ?? addDays(asOf, 30);
  const windowEnd = addDays(next, fc.policy?.lateCoverDays ?? cfg.reserve.lateIncomeCoverDays);
  const criticalEnd = addDays(next, fc.policy?.lateCoverDaysCritical ?? fc.policy?.lateCoverDays ?? cfg.reserve.lateIncomeCoverDays);
  const inWindow = (d: { date: string; type: string }) => d.date < (d.type === "EMI" || d.type === "insurance" ? criticalEnd : windowEnd);
  // Mandates are paid from the reserve. Hand-paid commitments (rent by UPI etc.) stay in the
  // bank, so the top-up must leave room for them instead of reserving them.
  const mandateDues = fc.dues.filter((d) => d.type !== "hand_paid");
  // P90 for variable bills (utilities), the exact amount for fixed dues
  const base = mandateDues.filter((d) => d.date >= asOf && inWindow(d)).reduce((s, d) => s + (d.type === "utility" ? (d.p90 ?? d.amount) : d.amount), 0);
  // thin income: the next credit is small and soon, so look 10 days ahead for hand-paid payments
  const look = fc.policy?.handPaidLookaheadDays ? addDays(asOf, fc.policy.handPaidLookaheadDays) : next;
  const handPaidUntil = look > next ? look : next;
  const handPaidBeforeIncome = fc.dues.filter((d) => d.type === "hand_paid" && d.date >= asOf && d.date < handPaidUntil).reduce((s, d) => s + d.amount, 0);

  let sinking = 0;
  const longRange = forecaster.forecast(ctx, asOf, 365);
  for (const d of longRange.dues) {
    if (d.recurrence !== "yearly" || d.type === "hand_paid" || d.date < windowEnd) continue;
    const monthsAway = diffDays(d.date, asOf) / 30.4;
    const share = Math.min(1, Math.max(0, (cfg.reserve.sinkingFundMonths - monthsAway) / cfg.reserve.sinkingFundMonths));
    sinking += d.amount * share;
  }
  const buffer = 1 + (fc.policy?.bufferPct ?? cfg.reserve.bufferPct);
  // EMI + insurance part of the target: funded before anything else when money is short
  const critical = mandateDues.filter((d) => d.date >= asOf && inWindow(d) && (d.type === "EMI" || d.type === "insurance")).reduce((s, d) => s + d.amount, 0);
  return { target: Math.ceil((base + sinking) * buffer), critical: Math.ceil(critical * buffer), windowEnd, nextIncome: next, handPaidBeforeIncome };
}
