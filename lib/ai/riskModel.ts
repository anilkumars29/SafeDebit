// Part 4: probability that an upcoming mandate execution fails if nothing is done,
// scored 7, 3 or 1 day(s) before the due date. Logistic models trained on the OFF
// world (ml/train.ts); the same feature function is used in training and live.

import { addDays, diffDays, type ISODate } from "../sim/dates";
import type { MandateType, Transaction } from "../sim/types";
import { MODEL, type AIModel } from "./model";
import { clip, predictLogReg } from "./stats";

export const RISK_FEATURES = ["gap", "daysToIncome", "spendSpeed", "incomeCV", "failures90", "highPriority", "sizeRatio", "balanceRatio"];
export const HORIZONS = [7, 3, 1] as const;

export type RiskContext = {
  asOf: ISODate;
  dueDate: ISODate;
  amount: number;
  type: MandateType;
  /** money that can pay this due today (OFF: bank balance; ON: reserve + bank above the floor) */
  funds: number;
  /** conservative income expected after today, up to the due date */
  expectedInflow: number;
  /** other commitments expected before this due */
  otherDues: number;
  daysToIncome: number;
  incomeCV: number;
  monthlyIncome: number;
  /** history up to and including asOf (only the last ~90 days are read) */
  history: Transaction[];
};

const DISCRETIONARY = new Set(["groceries", "food", "travel", "shopping", "transfer"]);

export function spendStats(history: Transaction[], asOf: ISODate) {
  const from60 = addDays(asOf, -60);
  const from7 = addDays(asOf, -7);
  let s60 = 0;
  let s7 = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const t = history[i];
    if (t.date > asOf) continue;
    if (t.date <= from60) break;
    if (t.direction !== "debit" || t.status !== "success" || !DISCRETIONARY.has(t.category)) continue;
    s60 += t.amount;
    if (t.date > from7) s7 += t.amount;
  }
  return { daily: s60 / 60, last7: s7 };
}

export function failuresIn90(history: Transaction[], asOf: ISODate) {
  const from = addDays(asOf, -90);
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const t = history[i];
    if (t.date > asOf) continue;
    if (t.date <= from) break;
    if (t.category === "mandate" && t.status === "failed") n++;
  }
  return n;
}

export function riskFeatures(c: RiskContext): number[] {
  const days = Math.max(0, diffDays(c.dueDate, c.asOf));
  const spend = spendStats(c.history, c.asOf);
  const projected = c.funds + c.expectedInflow - c.otherDues - spend.daily * days;
  return [
    clip((projected - c.amount) / Math.max(1, c.amount), -5, 5),
    clip(c.daysToIncome, 0, 45),
    clip(spend.last7 / Math.max(1, spend.daily * 7), 0, 5),
    clip(c.incomeCV, 0, 3),
    failuresIn90(c.history, c.asOf),
    c.type === "EMI" || c.type === "insurance" ? 1 : 0,
    clip(c.amount / Math.max(1, c.monthlyIncome), 0, 3),
    clip(c.funds / Math.max(1, c.amount), 0, 10),
  ];
}

export function horizonKey(daysBefore: number): "7" | "3" | "1" {
  return daysBefore >= 5 ? "7" : daysBefore >= 2 ? "3" : "1";
}

export function riskScore(x: number[], daysBefore: number, model: AIModel = MODEL): number {
  return predictLogReg(model.risk.horizons[horizonKey(daysBefore)], x);
}

export type RiskLevel = "low" | "medium" | "high";
/**
 * Plain-language band for people (phone, panel). The engine's action threshold
 * (MODEL.risk.threshold) is deliberately lower, tuned for recall, and is applied separately.
 */
export function riskLevel(p: number, _threshold = MODEL.risk.threshold): RiskLevel {
  void _threshold;
  return p >= 0.5 ? "high" : p >= 0.25 ? "medium" : "low";
}
