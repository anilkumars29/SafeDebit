// Part 2: forecast the next amount of each due as a range (P50, P90).
// Fixed EMIs stay fixed. Variable bills use recent history, de-seasonalised with a
// month-of-year index learned from training users (summer electricity is higher).
// Yearly dues take the last amount actually paid.

import type { YearMonth } from "../sim/dates";
import type { Mandate, Transaction } from "../sim/types";
import type { DetectedCommitment } from "./detectCommitments";
import { MODEL, type AIModel } from "./model";
import { median } from "./stats";

export type AmountForecast = { p50: number; p90: number; basis: string };

const isElectric = (payee: string) => /electric|power/i.test(payee);
const seasonOf = (model: AIModel, payee: string, ym: YearMonth) => (isElectric(payee) ? model.dues.electricitySeason[Number(ym.slice(5)) - 1] || 1 : 1);

/** `history` must only contain transactions before the forecast date. */
export function forecastDueAmount(m: Mandate, history: Transaction[], target: YearMonth, model: AIModel = MODEL): AmountForecast {
  if (m.amount.kind === "fixed" && m.frequency !== "yearly") return { p50: m.amount.value, p90: m.amount.value, basis: "fixed" };
  const paid = history.filter((t) => t.mandateId === m.id && t.category === "mandate").slice(-6);
  // one amount per due (ignore retries of the same amount in the same month)
  const byMonth = new Map<string, Transaction>();
  for (const t of paid) byMonth.set(t.date.slice(0, 7), t);
  const recent = [...byMonth.values()].slice(-3);

  if (m.frequency === "yearly") {
    const last = recent[recent.length - 1]?.amount ?? (m.amount.kind === "fixed" ? m.amount.value : m.amount.typical);
    return { p50: last, p90: last, basis: recent.length ? "last yearly payment" : "declared" };
  }
  if (!recent.length) {
    const t = m.amount.kind === "variable" ? m.amount.typical : 0;
    const p50 = Math.round(t * seasonOf(model, m.payee, target));
    return { p50, p90: Math.round(p50 * model.dues.p90Multiplier), basis: "declared typical" };
  }
  const level = median(recent.map((t) => t.amount / seasonOf(model, m.payee, t.date.slice(0, 7))));
  const p50 = Math.round(level * seasonOf(model, m.payee, target));
  return { p50, p90: Math.round(p50 * model.dues.p90Multiplier), basis: isElectric(m.payee) ? "recent bills x season" : "recent bills" };
}

export function forecastCommitmentAmount(c: DetectedCommitment): AmountForecast {
  return { p50: c.typicalAmount, p90: Math.max(c.typicalAmount, c.maxAmount), basis: "detected pattern" };
}
