// Part 3: income forecast.
// Salaried: expected pay day and the chance salary is late, learned from the user's
// own history (with a cohort-learned prior). Gig workers and shop owners: a
// conservative weekly or daily forecast (P25 and P50) from the last 8-12 weeks.

import { addDays, dateIn, diffDays, monthOf, weekday, addMonths, type ISODate } from "../sim/dates";
import type { Transaction } from "../sim/types";
import { MODEL, type AIModel } from "./model";
import { cv, median, mode, quantile } from "./stats";

export type IncomeProfile =
  | { kind: "salary"; payDay: number; amount: number; pLate: number; lateLag: number; lateLagP90: number; cv: number }
  | { kind: "weekly"; weekday: number; p25: number; p50: number; cv: number }
  | { kind: "daily"; weekdays: number[]; p25: number; p50: number; cv: number }
  | { kind: "none"; cv: number };

export type IncomePoint = { date: ISODate; amount: number; p25: number; p50: number; confidence: number; note?: string };

const isIncome = (t: Transaction) => t.direction === "credit" && t.status === "success" && (t.category === "salary" || t.category === "payout");

export function incomeProfile(history: Transaction[], asOf: ISODate, model: AIModel = MODEL): IncomeProfile {
  const inc = history.filter((t) => isIncome(t) && t.date <= asOf && t.date > addDays(asOf, -200));
  const salaries = inc.filter((t) => t.category === "salary");
  if (salaries.length >= 2) {
    const recent = salaries.slice(-6);
    const days = recent.map((t) => (dateIn(monthOf(t.date), 0) === t.date && Number(t.date.slice(8)) >= 28 ? 0 : Number(t.date.slice(8))));
    // usual pay day: the most common day among the earliest-in-cycle credits
    const payDay = mode(days);
    const lags = recent.map((t) => diffDays(t.date, dateIn(monthOf(t.date), payDay))).filter((l) => l >= 0);
    const late = lags.filter((l) => l >= 2).length;
    const { late: a, onTime: b } = model.income.latePrior;
    const pLate = (late + a) / (lags.length + a + b);
    const ownLate = lags.filter((l) => l >= 2);
    return {
      kind: "salary",
      payDay,
      amount: median(recent.map((t) => t.amount)),
      pLate,
      lateLag: ownLate.length ? median(ownLate) : model.income.lateLagMedian,
      lateLagP90: ownLate.length ? Math.max(quantile(ownLate, 0.9), model.income.lateLagMedian) : model.income.lateLagP90,
      cv: cv(recent.map((t) => t.amount)),
    };
  }
  const last12w = inc.filter((t) => t.date > addDays(asOf, -84));
  if (!last12w.length) return { kind: "none", cv: 1 };
  const distinctDays = new Set(last12w.map((t) => t.date)).size;
  if (distinctDays >= 30) {
    const counts = new Map<number, number>();
    for (const t of last12w) counts.set(weekday(t.date), (counts.get(weekday(t.date)) ?? 0) + 1);
    const weekdays = [...counts].filter(([, c]) => c >= 4).map(([w]) => w);
    const amounts = last12w.filter((t) => t.date > addDays(asOf, -56)).map((t) => t.amount);
    return { kind: "daily", weekdays, p25: quantile(amounts, 0.25), p50: median(amounts), cv: cv(amounts) };
  }
  const amounts = last12w.slice(-12).map((t) => t.amount);
  return { kind: "weekly", weekday: mode(last12w.map((t) => weekday(t.date))), p25: quantile(amounts, 0.25), p50: median(amounts), cv: cv(amounts) };
}

/** Expected income credits in (asOf, until]. `amount` is the conservative figure the engine relies on. */
export function forecastIncome(p: IncomeProfile, history: Transaction[], asOf: ISODate, until: ISODate): IncomePoint[] {
  const out: IncomePoint[] = [];
  if (p.kind === "salary") {
    const expected = dateIn(monthOf(asOf), p.payDay);
    const lag = diffDays(asOf, expected);
    const received = history.some((t) => t.category === "salary" && t.status === "success" && t.date >= addDays(expected, -5) && t.date <= asOf);
    if (lag >= 0 && lag <= 15 && !received) {
      // overdue: expect it within the user's usual lateness
      const eta = addDays(expected, Math.max(lag + 1, Math.round(p.lateLag)));
      out.push({ date: eta, amount: p.amount, p25: p.amount, p50: p.amount, confidence: 0.55, note: "salary overdue" });
    }
    for (let ym = monthOf(asOf); ym <= monthOf(until); ym = addMonths(ym, 1)) {
      const d = dateIn(ym, p.payDay);
      if (d > asOf && d <= until) out.push({ date: d, amount: p.amount, p25: p.amount, p50: p.amount, confidence: 1 - p.pLate });
    }
    return out;
  }
  if (p.kind === "weekly") {
    for (let d = addDays(asOf, 1); d <= until; d = addDays(d, 1))
      if (weekday(d) === p.weekday) out.push({ date: d, amount: Math.round(p.p25), p25: Math.round(p.p25), p50: Math.round(p.p50), confidence: 0.75 });
    return out;
  }
  if (p.kind === "daily") {
    for (let d = addDays(asOf, 1); d <= until; d = addDays(d, 1))
      if (p.weekdays.includes(weekday(d))) out.push({ date: d, amount: Math.round(p.p25), p25: Math.round(p.p25), p50: Math.round(p.p50), confidence: 0.75 });
  }
  return out;
}

/** Coefficient of variation of income credits over the last 90 days. */
export function incomeCv(txs: Transaction[], asOf: ISODate): number {
  const from = addDays(asOf, -90);
  const xs: number[] = [];
  for (let i = txs.length - 1; i >= 0; i--) {
    const t = txs[i];
    if (t.date > asOf) continue;
    if (t.date <= from) break;
    if (isIncome(t)) xs.push(t.amount);
  }
  return cv(xs);
}
