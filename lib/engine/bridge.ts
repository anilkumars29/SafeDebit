// The bridge: a small simulated Paytm Postpaid credit from a lending partner.
// It pays the biller directly; it is NEVER credited to the wallet or the bank.
// Repayment is taken automatically from the next income credit.

import { addDays, diffDays, type ISODate } from "../sim/dates";
import type { MandateExecution, Transaction } from "../sim/types";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";

export type KeyFactStatement = {
  lender: string;
  amount: number;
  /** the bridge may cover the actual gap on the due date, up to this limit */
  upTo: number;
  fee: number;
  totalRepayable: number;
  repaymentDate: ISODate;
  repaymentSource: string;
  paidTo: string;
  disbursal: string;
  feeNote: string;
};

export type Bridge = {
  id: string;
  offeredOn: ISODate;
  dueKey: string;
  payee: string;
  amount: number; // amount actually paid to the biller
  fee: number;
  usedOn?: ISODate;
  outstanding: number;
  expectedRepayment: ISODate;
  repaidOn?: ISODate;
};

export type Eligibility = { eligible: true } | { eligible: false; reason: string; rule: string };

export function typicalMonthlyIncome(txs: Transaction[], asOf: ISODate): number {
  const since = addDays(asOf, -90);
  const total = txs
    .filter((t) => t.date > since && t.date <= asOf && t.direction === "credit" && t.status === "success" && (t.category === "salary" || t.category === "payout"))
    .reduce((s, t) => s + t.amount, 0);
  return Math.round(total / 3);
}

export function checkEligibility(
  amount: number,
  ctx: { asOf: ISODate; bridges: Bridge[]; executions: MandateExecution[]; transactions: Transaction[] },
  cfg: EngineConfig = DEFAULT_CONFIG,
): Eligibility {
  const b = cfg.bridge;
  const since = addDays(ctx.asOf, -b.lookbackDays);
  if (ctx.bridges.some((x) => x.outstanding > 0)) return { eligible: false, rule: "outstanding", reason: "a previous bridge is still being repaid." };
  const recent = ctx.bridges.filter((x) => x.offeredOn > since).length;
  if (recent > b.maxBridgesIn60Days) return { eligible: false, rule: "frequency", reason: `${recent} bridges in the last ${b.lookbackDays} days (limit ${b.maxBridgesIn60Days}).` };
  const failed = ctx.executions.filter((e) => e.status === "failed" && e.date > since && e.date <= ctx.asOf).length;
  if (failed > b.maxFailedDebitsIn60Days)
    return { eligible: false, rule: "failed_debits", reason: `${failed} failed debits in the last ${b.lookbackDays} days (limit ${b.maxFailedDebitsIn60Days}).` };
  if (amount > b.maxAmount) return { eligible: false, rule: "max_amount", reason: `₹${amount.toLocaleString("en-IN")} is above the ₹${b.maxAmount.toLocaleString("en-IN")} bridge limit.` };
  const monthly = typicalMonthlyIncome(ctx.transactions, ctx.asOf);
  const cap = Math.floor(monthly * b.maxShareOfMonthlyIncome);
  if (amount > cap)
    return { eligible: false, rule: "income_share", reason: `₹${amount.toLocaleString("en-IN")} is more than ${b.maxShareOfMonthlyIncome * 100}% of your typical monthly income (₹${monthly.toLocaleString("en-IN")}).` };
  return { eligible: true };
}

export function bridgeAmountFor(shortfall: number, cfg: EngineConfig = DEFAULT_CONFIG) {
  return Math.ceil(shortfall / cfg.bridge.roundTo) * cfg.bridge.roundTo;
}

export function keyFactStatement(amount: number, payee: string, repaymentDate: ISODate, cfg: EngineConfig = DEFAULT_CONFIG, upTo = amount): KeyFactStatement {
  const fee = cfg.bridge.flatFee;
  return {
    lender: cfg.bridge.lender,
    amount,
    upTo: Math.max(amount, upTo),
    fee,
    totalRepayable: amount + fee,
    repaymentDate,
    repaymentSource: "Deducted automatically from your next income credit",
    paidTo: payee,
    disbursal: `Paid directly to ${payee}. Never credited to your wallet or bank.`,
    feeNote: `Flat fee, illustrative for this prototype. If the bill or your balance changes, the bridge covers the actual gap, never more than ₹${Math.max(amount, upTo).toLocaleString("en-IN")}; you repay exactly what was used plus the fee.`,
  };
}

export function repaidOnTime(b: Bridge, cfg: EngineConfig = DEFAULT_CONFIG) {
  return !!b.repaidOn && diffDays(b.repaidOn, b.expectedRepayment) <= cfg.bridge.onTimeGraceDays;
}
