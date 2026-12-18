// Simulated Paytm Wallet (a full-KYC prepaid wallet issued by PPSL) with two
// parts: spendable balance and the SafeDebit reserve. Every movement is logged.

import { addDays, diffDays, type ISODate } from "../sim/dates";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";
import type { Forecast, Forecaster, ForecastContext } from "./forecast";

export type LedgerEntry = {
  date: ISODate;
  kind: "consent" | "topup" | "mandate_debit" | "bridge_payment" | "release";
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
  readonly ledger: LedgerEntry[] = [];

  constructor(private readonly cfg: EngineConfig = DEFAULT_CONFIG) {}

  get total() {
    return this.spendable + this.reserve;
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
): { target: number; windowEnd: ISODate; nextIncome: ISODate; handPaidBeforeIncome: number } {
  const next = fc.income.find((i) => i.confidence >= cfg.forecast.minIncomeConfidence && i.date > asOf)?.date ?? addDays(asOf, 30);
  const windowEnd = addDays(next, cfg.reserve.lateIncomeCoverDays);
  // Mandates are paid from the reserve. Hand-paid commitments (rent by UPI etc.) stay in the
  // bank, so the top-up must leave room for them instead of reserving them.
  const mandateDues = fc.dues.filter((d) => d.type !== "hand_paid");
  const base = mandateDues.filter((d) => d.date >= asOf && d.date < windowEnd).reduce((s, d) => s + d.amount, 0);
  const handPaidBeforeIncome = fc.dues.filter((d) => d.type === "hand_paid" && d.date >= asOf && d.date < next).reduce((s, d) => s + d.amount, 0);

  let sinking = 0;
  const longRange = forecaster.forecast(ctx, asOf, 365);
  for (const d of longRange.dues) {
    if (d.recurrence !== "yearly" || d.type === "hand_paid" || d.date < windowEnd) continue;
    const monthsAway = diffDays(d.date, asOf) / 30.4;
    const share = Math.min(1, Math.max(0, (cfg.reserve.sinkingFundMonths - monthsAway) / cfg.reserve.sinkingFundMonths));
    sinking += d.amount * share;
  }
  return { target: Math.ceil((base + sinking) * (1 + cfg.reserve.bufferPct)), windowEnd, nextIncome: next, handPaidBeforeIncome };
}
