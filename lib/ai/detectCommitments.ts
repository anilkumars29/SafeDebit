// Part 1: find regular UPI-to-person payments that have no mandate (rent, house
// help, money sent home). Groups transfers by counterparty, scores each group on
// amount stability, day-of-month regularity, months repeated and gaps, then a
// trained logistic model turns those features into a confidence.

import { addMonths, monthOf, ordinal, type ISODate } from "../sim/dates";
import type { Mandate, Transaction } from "../sim/types";
import { MODEL, type AIModel } from "./model";
import { cv, median, mode, predictLogReg, std } from "./stats";

export type CommitmentKind = "rent" | "house_help" | "family_support" | "other";

export type DetectedCommitment = {
  id: string; // stable: the counterparty key
  counterparty: string;
  vpa?: string;
  typicalAmount: number;
  maxAmount: number;
  dayFrom: number;
  dayTo: number;
  usualDay: number;
  months: number;
  kind: CommitmentKind;
  confidence: number;
  reason: string;
  features: number[];
};

export const DETECTOR_FEATURES = ["coverage", "monthsPresent", "amountCV", "dayStd", "maxGap", "perMonth", "incomeShare"];

const FAMILY = /\b(amma|appa|papa|maa|mummy|ammi|abba|home)\b/i;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export type Group = { key: string; counterparty: string; vpa?: string; txs: Transaction[] };

/** UPI-to-person debits grouped by counterparty, excluding anything that is (or looks like) a mandate. */
export function groupTransfers(txs: Transaction[], mandates: Mandate[], from: ISODate, to: ISODate): Group[] {
  const mandatePayees = new Set(mandates.map((m) => norm(m.payee)));
  const groups = new Map<string, Group>();
  for (const t of txs) {
    if (t.date < from || t.date > to) continue;
    if (t.channel !== "upi_person" || t.direction !== "debit" || t.mandateId) continue;
    if (mandatePayees.has(norm(t.counterparty))) continue; // never double-count a mandate
    // group by payee NAME, so a payee who changes UPI ID stays one group;
    // the group id stays the first UPI ID seen (stable for decisions already given)
    const name = norm(t.counterparty);
    const g = groups.get(name) ?? { key: t.vpa ?? t.counterparty, counterparty: t.counterparty, vpa: t.vpa, txs: [] };
    if (t.vpa) g.vpa = t.vpa; // show the latest UPI ID
    g.txs.push(t);
    groups.set(name, g);
  }
  return [...groups.values()];
}

/** With 4+ values, drop the single value farthest from the median (one odd month is tolerated). */
function dropOutlier(xs: number[]): number[] {
  if (xs.length < 4) return xs;
  const m = median(xs);
  let worst = 0;
  xs.forEach((x, i) => {
    if (Math.abs(x - m) > Math.abs(xs[worst] - m)) worst = i;
  });
  return xs.filter((_, i) => i !== worst);
}

/** Features for one group over `months` observed months (YYYY-MM list, oldest first). */
export function groupFeatures(g: Group, months: string[], monthlyIncome: number) {
  const perMonth = months.map((m) => g.txs.filter((t) => monthOf(t.date) === m));
  const present = perMonth.map((l, i) => (l.length ? i : -1)).filter((i) => i >= 0);
  const totals = perMonth.filter((l) => l.length).map((l) => l.reduce((s, t) => s + t.amount, 0));
  const days = perMonth.filter((l) => l.length).map((l) => Number(l[0].date.slice(8)));
  // tolerate one missing month and one late / odd month (real payments are messy)
  const gaps: number[] = [];
  for (let i = 1; i < present.length; i++) gaps.push(present[i] - present[i - 1] - 1);
  if (present.length) gaps.push(months.length - 1 - present[present.length - 1]);
  const oneGap = gaps.indexOf(1);
  if (months.length >= 4 && oneGap >= 0) gaps.splice(oneGap, 1);
  const maxGap = Math.max(0, ...gaps);
  const missing = months.length - present.length;
  const coverage = Math.min(1, (present.length + (months.length >= 4 && missing >= 1 ? 1 : 0)) / Math.max(1, months.length));
  const typical = median(totals);
  return {
    x: [
      coverage,
      present.length,
      cv(dropOutlier(totals)),
      std(dropOutlier(days)),
      maxGap,
      g.txs.length / Math.max(1, present.length),
      monthlyIncome > 0 ? typical / monthlyIncome : 0,
    ],
    typical,
    max: Math.max(0, ...totals),
    days,
    present: present.length,
  };
}

export function classify(counterparty: string, amount: number, monthlyIncome: number): CommitmentKind {
  if (FAMILY.test(counterparty)) return "family_support";
  if (amount > 8000 || (monthlyIncome > 0 && amount / monthlyIncome >= 0.15)) return "rent";
  if (amount >= 1000) return "house_help";
  return "other";
}

const KIND_LABEL: Record<CommitmentKind, string> = { rent: "rent", house_help: "house help", family_support: "money sent home", other: "regular payment" };
export const kindLabel = (k: CommitmentKind) => KIND_LABEL[k];

export function monthlyIncomeOf(txs: Transaction[], asOf: ISODate): number {
  const months = [1, 2, 3].map((i) => addMonths(monthOf(asOf), -i));
  const total = txs.filter((t) => t.direction === "credit" && t.status === "success" && (t.category === "salary" || t.category === "payout") && months.includes(monthOf(t.date))).reduce((s, t) => s + t.amount, 0);
  return total / 3;
}

/**
 * Detect hand-paid commitments from history before `asOf`, looking at the last
 * `monthsBack` complete months. Returns groups at or above `minConfidence`.
 */
export function detectCommitments(
  txs: Transaction[],
  mandates: Mandate[],
  asOf: ISODate,
  opts: { monthsBack?: number; minConfidence?: number; model?: AIModel } = {},
): DetectedCommitment[] {
  const model = opts.model ?? MODEL;
  const monthsBack = opts.monthsBack ?? 6;
  const lastFull = addMonths(monthOf(asOf), -1);
  const months = Array.from({ length: monthsBack }, (_, i) => addMonths(lastFull, i - monthsBack + 1));
  const from = `${months[0]}-01`;
  const to = `${lastFull}-31`;
  const firstSeen = txs.find((t) => t.date >= from)?.date;
  const observed = firstSeen ? months.filter((m) => m >= monthOf(firstSeen)) : months;
  if (observed.length < 2) return [];
  // new users: with only 2 months seen, accept a very tight pattern provisionally (always asked, never auto-included)
  const provisional = observed.length < 3;

  const income = monthlyIncomeOf(txs, asOf);
  const out: DetectedCommitment[] = [];
  for (const g of groupTransfers(txs, mandates, from, to)) {
    const f = groupFeatures(g, observed, income);
    if (f.present < Math.min(3, observed.length)) continue; // needs at least 3 months to be "regular"
    const [, , amountCV, dayStd, , , share] = f.x;
    if (provisional && !(amountCV <= 0.05 && dayStd <= 2 && share >= 0.08)) continue;
    let confidence = predictLogReg(model.detector, f.x);
    if (provisional) confidence = Math.min(confidence, model.detector.autoInclude - 0.05);
    if (confidence < (opts.minConfidence ?? model.detector.askThreshold)) continue;
    const dayFrom = Math.min(...f.days);
    const dayTo = Math.max(...f.days);
    const kind = classify(g.counterparty, f.typical, income);
    const who = g.vpa ? `${g.counterparty} (${g.vpa})` : g.counterparty;
    const when = dayFrom === dayTo ? `on the ${ordinal(dayFrom)}` : `between the ${ordinal(dayFrom)} and ${ordinal(dayTo)}`;
    out.push({
      id: g.key,
      counterparty: g.counterparty,
      vpa: g.vpa,
      typicalAmount: Math.round(f.typical),
      maxAmount: Math.round(f.max),
      dayFrom,
      dayTo,
      usualDay: mode(f.days),
      months: f.present,
      kind,
      confidence,
      reason: `Paid ₹${Math.round(f.typical).toLocaleString("en-IN")} to ${who} ${when} for ${f.present} months`,
      features: f.x,
    });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}
