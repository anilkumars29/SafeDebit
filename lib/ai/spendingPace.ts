// Part 5: spending pace. Learns each user's own rhythm of discretionary spending
// across an income cycle and notices when the current cycle runs far ahead of it.
//
// Read-only by design: it looks at transactions that already happened and returns
// facts. It never blocks, delays or declines a spend and never touches the reserve.
// No language model is involved: every number is computed here.

import { addDays, addMonths, diffDays, firstDay, monthOf, type ISODate } from "../sim/dates";
import type { MandateType, Transaction } from "../sim/types";
import { monthlyIncomeOf } from "./detectCommitments";
import { forecastIncome, incomeProfile } from "./forecastIncome";
import { median, quantile } from "./stats";

export const PACE = {
  /** alert only above this quantile of the user's own past cycles ... */
  quantile: 0.75,
  /** ... and at least this many times their median for the same day */
  minRatio: 1.6,
  /** in the same cycle, alert again only if the ratio grows by another 30% */
  repeatGrowth: 1.3,
  /** past cycles used, and the fewest needed before saying anything */
  maxCycles: 6,
  minCycles: 3,
  /** stay quiet for the first week: "usual" is only a few hundred rupees then, so ratios jump around */
  minDay: 8,
  /** the extra over usual must be this share of monthly income, or it is not worth a message.
   *  Picked on train users (ml/pace.ts --train): 10% has under half the false alarms of 5% */
  minExtraShare: 0.1,
} as const;
export type PaceConfig = { [K in keyof typeof PACE]: number };

// Groceries and person-to-person transfers are left out: the first is essential, the
// second may be a commitment. Health, school, repair and phone bills are never "fun".
const DISCRETIONARY = new Set(["shopping", "food", "travel"]);
const ESSENTIAL_PAYEE = /pharmacy|hospital|clinic|medical|school|fees|service centre|recharge/i;

export const isDiscretionary = (t: Transaction) =>
  t.direction === "debit" && t.status === "success" && DISCRETIONARY.has(t.category) && !ESSENTIAL_PAYEE.test(t.counterparty);

/**
 * First day of every income cycle up to `asOf`. Salary starts a cycle. People paid weekly
 * or daily have no monthly pay day and their bills are monthly, so their cycle is the
 * calendar month.
 */
export function cycleStarts(txs: Transaction[], asOf: ISODate): ISODate[] {
  const kind = incomeProfile(txs, asOf).kind;
  if (kind === "none" || !txs.length) return [];
  if (kind !== "salary") {
    const out: ISODate[] = [];
    for (let ym = monthOf(txs[0].date); ym <= monthOf(asOf); ym = addMonths(ym, 1)) out.push(firstDay(ym));
    return out;
  }
  return [...new Set(txs.filter((t) => t.date <= asOf && t.direction === "credit" && t.status === "success" && t.category === "salary").map((t) => t.date))].sort();
}

export type PaceReading = {
  date: ISODate;
  cycleStart: ISODate;
  /** 1 = the day income landed */
  day: number;
  spent: number;
  median: number;
  p75: number;
  ratio: number;
  cycles: number;
};

/** Where the user stands on `asOf` against their own past cycles; null without enough history. */
export function readPace(txs: Transaction[], asOf: ISODate, cfg: PaceConfig = PACE): PaceReading | null {
  const starts = cycleStarts(txs, asOf);
  const cycleStart = starts.at(-1);
  if (!cycleStart) return null;
  const day = diffDays(asOf, cycleStart) + 1;
  const spend = txs.filter((t) => t.date <= asOf && isDiscretionary(t));
  const total = (from: ISODate, to: ISODate) => spend.reduce((s, t) => (t.date >= from && t.date <= to ? s + t.amount : s), 0);
  const past: number[] = [];
  for (let i = Math.max(0, starts.length - 1 - cfg.maxCycles); i < starts.length - 1; i++) {
    const sameDay = addDays(starts[i], day - 1);
    const lastDay = addDays(starts[i + 1], -1);
    past.push(total(starts[i], sameDay < lastDay ? sameDay : lastDay));
  }
  if (past.length < cfg.minCycles) return null;
  const med = median(past);
  const spent = total(cycleStart, asOf);
  return { date: asOf, cycleStart, day, spent, median: med, p75: quantile(past, cfg.quantile), ratio: med > 0 ? spent / med : 0, cycles: past.length };
}

/** Every alert raised in [from, to]. Each day uses only what was known that day. */
export function detectPace(txs: Transaction[], from: ISODate, to: ISODate, cfg: PaceConfig = PACE): PaceReading[] {
  const out: PaceReading[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = readPace(txs, d, cfg);
    if (!r || r.day < cfg.minDay || r.spent <= r.p75 || r.ratio < cfg.minRatio) continue;
    if (r.spent - r.median < cfg.minExtraShare * monthlyIncomeOf(txs, d)) continue;
    const last = out.at(-1);
    if (last?.cycleStart === r.cycleStart && r.ratio < last.ratio * cfg.repeatGrowth) continue;
    out.push(r);
  }
  return out;
}

export type PaceFacts = PaceReading & {
  /** free for everyday spending now: same rule as Ask SafeDebit's safe-to-spend */
  available: number;
  nextIncome: ISODate;
  daysLeft: number;
  /** what would be left on the next income day at this pace */
  projectedLeft: number;
  /** set when the money would run out before the next income */
  runsOutOn?: ISODate;
  /** due types before the next income that the reserve already covers in full ([] = say nothing) */
  safeTypes: MandateType[];
};

/** Adds the forward look. `available` and `safeTypes` come from the money engine's own figures. */
export function paceFacts(r: PaceReading, txs: Transaction[], available: number, safeTypesBefore: (nextIncome: ISODate) => MandateType[]): PaceFacts | null {
  const history = txs.filter((t) => t.date <= r.date);
  const profile = incomeProfile(history, r.date);
  const nextIncome = profile.kind === "daily" ? firstDay(addMonths(monthOf(r.date), 1)) : forecastIncome(profile, history, r.date, addDays(r.date, 45)).map((i) => i.date).sort()[0];
  if (!nextIncome) return null;
  const perDay = r.spent / r.day;
  const daysLeft = diffDays(nextIncome, r.date);
  const projectedLeft = Math.max(0, Math.round(available - perDay * daysLeft));
  const runsOutOn = projectedLeft === 0 ? addDays(r.date, Math.max(1, Math.floor(available / perDay))) : undefined;
  return { ...r, available, nextIncome, daysLeft, projectedLeft, runsOutOn, safeTypes: safeTypesBefore(nextIncome) };
}
