// Shared training/evaluation code. Reads the cohort from data/cohort (JSONL).
//
// Splits (fixed, never tuned on test):
//   by user : hash(userId) -> 70% train, 30% test
//   by time : months 1-6 are training time, months 7-9 are evaluation time
// Models are fitted on TRAIN users, MONTHS 1-6 only. Metrics are reported on
// TEST users in MONTHS 7-9 (both splits at once, the strictest check).

import { readFileSync } from "node:fs";
import path from "node:path";
import { addDays, addMonths, dateIn, diffDays, monthOf, type ISODate } from "../lib/sim/dates";
import type { HandPaidCommitment, Mandate, MandateExecution, Persona, Transaction } from "../lib/sim/types";
import { recentHistory } from "../lib/engine/forecast";
import { detectCommitments, groupFeatures, groupTransfers, monthlyIncomeOf, type DetectedCommitment } from "../lib/ai/detectCommitments";
import { forecastIncome, incomeProfile } from "../lib/ai/forecastIncome";
import type { AIModel } from "../lib/ai/model";
import { riskFeatures } from "../lib/ai/riskModel";
import { hashUnit, sigmoid, type LogReg } from "../lib/ai/stats";

export const SPLIT_SEED = "safedebit-split-v1";
export const TRAIN_MONTHS = 6;

export type User = {
  userId: string;
  archetype: string;
  persona: Persona;
  mandates: Mandate[];
  labels: HandPaidCommitment[];
  start: ISODate;
  end: ISODate;
  months: string[]; // 9 months, oldest first
  txs: Transaction[];
  execs: MandateExecution[];
  close: Map<ISODate, number>; // end-of-day bank balance
  split: "train" | "test";
};

const readJsonl = <T>(file: string): T[] =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);

export function loadCohort(dir = path.join(process.cwd(), "data", "cohort")): User[] {
  type U = { userId: string; archetype: string; persona: Persona; mandates: Mandate[]; labels: { handPaidCommitments: HandPaidCommitment[] }; period: { start: string; end: string } };
  const users = readJsonl<U>(path.join(dir, "users.jsonl"));
  const txByUser = new Map<string, Transaction[]>();
  for (const t of readJsonl<Transaction & { userId: string }>(path.join(dir, "transactions.jsonl"))) {
    const { userId, ...tx } = t;
    (txByUser.get(userId) ?? txByUser.set(userId, []).get(userId)!).push(tx);
  }
  const exByUser = new Map<string, MandateExecution[]>();
  for (const e of readJsonl<MandateExecution & { userId: string }>(path.join(dir, "mandate_executions.jsonl"))) {
    const { userId, ...ex } = e;
    (exByUser.get(userId) ?? exByUser.set(userId, []).get(userId)!).push(ex);
  }
  return users.map((u) => {
    const txs = txByUser.get(u.userId) ?? [];
    const close = new Map<ISODate, number>();
    let bal = u.persona.openingBalance;
    for (let d = u.period.start, i = 0; d <= u.period.end; d = addDays(d, 1)) {
      while (i < txs.length && txs[i].date === d) {
        const t = txs[i++];
        if (t.status === "success") bal += t.direction === "credit" ? t.amount : -t.amount;
      }
      close.set(d, bal);
    }
    const first = monthOf(u.period.start);
    return {
      userId: u.userId,
      archetype: u.archetype,
      persona: u.persona,
      mandates: u.mandates,
      labels: u.labels.handPaidCommitments,
      start: u.period.start,
      end: u.period.end,
      months: Array.from({ length: 9 }, (_, i) => addMonths(first, i)),
      txs,
      execs: exByUser.get(u.userId) ?? [],
      close,
      split: hashUnit(`${u.userId}|${SPLIT_SEED}`) < 0.7 ? "train" : "test",
    };
  });
}

export const monthIdx = (u: User, date: ISODate) => u.months.indexOf(monthOf(date)) + 1; // 1..9
export const startOfMonth = (u: User, idx: number) => `${u.months[idx - 1]}-01`;

// ---------------------------------------------------------------------------
// logistic regression (batch gradient descent, standardised, L2)
// ---------------------------------------------------------------------------
export function fitLogReg(features: string[], X: number[][], y: number[], opts: { iters?: number; lr?: number; l2?: number } = {}): LogReg {
  const n = X.length;
  const k = features.length;
  const mean = Array.from({ length: k }, (_, j) => X.reduce((s, x) => s + x[j], 0) / n);
  const std = Array.from({ length: k }, (_, j) => Math.sqrt(X.reduce((s, x) => s + (x[j] - mean[j]) ** 2, 0) / n) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / std[j]));
  const w = new Array(k).fill(0);
  let b = Math.log((y.reduce((s, v) => s + v, 0) + 1) / (n - y.reduce((s, v) => s + v, 0) + 1));
  const iters = opts.iters ?? 3000;
  const lr = opts.lr ?? 0.2;
  const l2 = opts.l2 ?? 1e-3;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < k; j++) z += w[j] * Z[i][j];
      const err = sigmoid(z) - y[i];
      gb += err;
      for (let j = 0; j < k; j++) gw[j] += err * Z[i][j];
    }
    b -= (lr * gb) / n;
    for (let j = 0; j < k; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
  }
  const r = (x: number) => Math.round(x * 1e6) / 1e6;
  return { features, mean: mean.map(r), std: std.map(r), w: w.map(r), b: r(b) };
}

export type Confusion = { tp: number; fp: number; tn: number; fn: number };
export function confusion(pred: boolean[], y: number[]): Confusion {
  const c = { tp: 0, fp: 0, tn: 0, fn: 0 };
  pred.forEach((p, i) => {
    if (p && y[i]) c.tp++;
    else if (p) c.fp++;
    else if (y[i]) c.fn++;
    else c.tn++;
  });
  return c;
}
export function scores(c: Confusion) {
  const precision = c.tp / Math.max(1, c.tp + c.fp);
  const recall = c.tp / Math.max(1, c.tp + c.fn);
  const f1 = (2 * precision * recall) / Math.max(1e-9, precision + recall);
  const falseAlarmRate = c.fp / Math.max(1, c.fp + c.tn);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return { precision: r3(precision), recall: r3(recall), f1: r3(f1), falseAlarmRate: r3(falseAlarmRate), ...c };
}

// ---------------------------------------------------------------------------
// detector samples: every candidate group of UPI-to-person transfers
// ---------------------------------------------------------------------------
export function detectorSamples(u: User, asOf: ISODate) {
  const lastFull = addMonths(monthOf(asOf), -1);
  const months = u.months.filter((m) => m <= lastFull).slice(-6);
  const from = `${months[0]}-01`;
  const to = `${lastFull}-31`;
  const income = monthlyIncomeOf(u.txs, asOf);
  const truth = new Set(u.labels.map((l) => l.payee));
  return groupTransfers(u.txs, u.mandates, from, to)
    .map((g) => ({ g, f: groupFeatures(g, months, income) }))
    .filter((s) => s.f.present >= 3)
    .map((s) => ({ x: s.f.x, y: truth.has(s.g.counterparty) ? 1 : 0, counterparty: s.g.counterparty }));
}

// ---------------------------------------------------------------------------
// risk samples: each first-attempt execution, scored 7, 3 and 1 day(s) before
// ---------------------------------------------------------------------------
export type RiskSample = { userId: string; dueKey: string; h: number; x: number[]; y: number; baselineFlag: boolean };

export function riskSamples(u: User, monthFilter: (idx: number) => boolean, model: AIModel): RiskSample[] {
  const out: RiskSample[] = [];
  const priority = new Map(u.mandates.map((m) => [m.id, m.priority]));
  const detectCache = new Map<string, DetectedCommitment[]>();
  const first = u.execs.filter((e) => e.attempt === 1);
  for (const e of first) {
    const mi = monthIdx(u, e.dueDate);
    if (!monthFilter(mi) || diffDays(e.dueDate, u.start) < 45) continue;
    for (const h of [7, 3, 1]) {
      const t = addDays(e.dueDate, -h);
      const history = recentHistory(u.txs, t, 200);
      const profile = incomeProfile(history, t, model);
      const income = forecastIncome(profile, history, t, addDays(t, 45)); // same 45-day view as the live engine
      const key = monthOf(t);
      if (!detectCache.has(key)) detectCache.set(key, detectCommitments(u.txs.filter((x) => x.date < `${key}-01`), u.mandates, `${key}-01`, { model }));
      const commitments = detectCache.get(key)!.filter((c) => c.confidence >= model.detector.autoInclude);
      const handPaidDue = commitments.reduce((s, c) => {
        // expected payment dates between t and the due date
        let sum = 0;
        for (const ym of [monthOf(t), monthOf(e.dueDate)]) {
          const dd = dateIn(ym, c.dayFrom);
          const paid = history.some((x) => monthOf(x.date) === ym && x.counterparty === c.counterparty && x.status === "success");
          if (!paid && dd > t && dd <= e.dueDate) sum += c.typicalAmount;
        }
        return s + sum;
      }, 0);
      const otherDues =
        first
          .filter((o) => o !== e && o.dueDate > t && (o.dueDate < e.dueDate || (o.dueDate === e.dueDate && (priority.get(o.mandateId) ?? 9) < (priority.get(e.mandateId) ?? 9))))
          .reduce((s, o) => s + o.amount, 0) + handPaidDue;
      const funds = u.close.get(t) ?? 0;
      const next = income.find((i) => i.date > t);
      const x = riskFeatures({
        asOf: t,
        dueDate: e.dueDate,
        amount: e.amount,
        type: e.type,
        funds,
        expectedInflow: income.filter((i) => i.date <= e.dueDate).reduce((s, i) => s + i.amount, 0),
        otherDues,
        daysToIncome: next ? diffDays(next.date, t) : 45,
        incomeCV: profile.cv,
        monthlyIncome: monthlyIncomeOf(u.txs, t),
        history: recentHistory(u.txs, t, 95),
      });
      out.push({ userId: u.userId, dueKey: `${e.mandateId}@${e.dueDate}`, h, x, y: e.status === "failed" ? 1 : 0, baselineFlag: funds < e.amount });
    }
  }
  return out;
}
